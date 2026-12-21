import {
  applyEvent,
  type MatchEvent,
  type MatchState,
  type NameOf,
  type PlayerId,
  replay,
  ScoringError,
  type Side,
  type TeamNames,
} from "@crease/engine";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api } from "./api.ts";
import type { Match, MatchDetail, Player, Team } from "./types.ts";

export type Connection = "connecting" | "live" | "reconnecting";
export type SyncStatus =
  | { kind: "synced" }
  | { kind: "saving"; count: number }
  | { kind: "offline"; count: number }
  | { kind: "error"; message: string };

export interface FeedView {
  match: Match;
  teams: Record<Side, Team>;
  state: MatchState;
  /** Events the server has confirmed, followed by any still being saved. */
  events: MatchEvent[];
  connection: Connection;
  sync: SyncStatus;
  nameOf: NameOf;
  teamNames: TeamNames;
  playerTeam: (id: PlayerId) => Side | null;
}

type Snapshot = { version: number; events: MatchEvent[]; teams: Record<Side, Team> };

const OUTBOX_PREFIX = "crease:outbox:";

/**
 * One match, kept live. Spectators get a replayed state that updates as SSE
 * events arrive. Scorers additionally get `submit`/`undo`: balls are applied
 * locally at once and queued in an outbox that is posted strictly in order,
 * each naming the version it was based on.
 */
export class MatchFeed {
  private detail: MatchDetail | null = null;
  private confirmed: MatchEvent[] = [];
  private outbox: MatchEvent[] = [];
  private state: MatchState | null = null;
  private inFlight: { expected: number } | null = null;
  private source: EventSource | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 1500;
  private connection: Connection = "connecting";
  private sync: SyncStatus = { kind: "synced" };
  private view: FeedView | null = null;
  private listeners = new Set<() => void>();
  private closed = false;
  private error: ApiError | null = null;
  private current: { view: FeedView | null; error: ApiError | null } = { view: null, error: null };

  constructor(readonly matchId: string) {}

  // --- Lifecycle -------------------------------------------------------------

  async start() {
    try {
      this.detail = await api.match(this.matchId);
      this.confirmed = this.detail.events;
      this.restoreOutbox();
      this.rebuild();
      this.connect();
      this.kick();
    } catch (error) {
      this.error = error instanceof ApiError ? error : new ApiError(0, "error", String(error));
      this.emit();
    }
  }

  close() {
    this.closed = true;
    this.source?.close();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.listeners.clear();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.current;

  // --- Scoring ---------------------------------------------------------------

  /** Apply an event locally and queue it for the server. Throws ScoringError if illegal. */
  submit(event: MatchEvent) {
    if (!this.state) throw new ScoringError("The match has not loaded yet.");
    this.state = applyEvent(this.state, event);
    this.outbox.push(event);
    this.persistOutbox();
    this.vibrate();
    this.refreshView();
    this.kick();
  }

  get canUndo(): boolean {
    if (this.outbox.length > (this.inFlight ? 1 : 0)) return true;
    return this.outbox.length === 0 && this.confirmed.length > 0;
  }

  async undo() {
    // Unsent balls are simply dropped.
    if (this.outbox.length > (this.inFlight ? 1 : 0)) {
      this.outbox.pop();
      this.persistOutbox();
      this.rebuild();
      return;
    }
    if (this.outbox.length > 0) return; // wait for the in-flight ball first
    const version = this.confirmed.length;
    try {
      this.setSync({ kind: "saving", count: 1 });
      const res = await api.undo(this.matchId, version);
      if (this.confirmed.length === version) this.confirmed = this.confirmed.slice(0, res.version);
      this.setSync({ kind: "synced" });
      this.rebuild();
    } catch (error) {
      this.fail(error);
    }
  }

  async addPlayer(side: Side, name: string): Promise<Player> {
    const { player } = await api.addMatchPlayer(this.matchId, side, name);
    this.addToRoster(side, player);
    return player;
  }

  // --- Outbox ----------------------------------------------------------------

  private kick() {
    if (this.inFlight || this.outbox.length === 0 || this.closed || !this.detail) return;
    const event = this.outbox[0]!;
    const expected = this.confirmed.length;
    this.inFlight = { expected };
    this.setSync({ kind: "saving", count: this.outbox.length });

    api
      .appendEvent(this.matchId, expected, event)
      .then(() => {
        // The SSE echo may already have confirmed it.
        if (this.confirmed.length === expected) {
          this.confirmed = [...this.confirmed, event];
          this.outbox.shift();
        }
        this.inFlight = null;
        this.retryDelay = 1500;
        this.persistOutbox();
        this.setSync(
          this.outbox.length ? { kind: "saving", count: this.outbox.length } : { kind: "synced" },
        );
        this.kick();
      })
      .catch((error: unknown) => {
        this.inFlight = null;
        if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
          this.setSync({ kind: "offline", count: this.outbox.length });
          this.retryTimer = setTimeout(() => this.kick(), this.retryDelay);
          this.retryDelay = Math.min(this.retryDelay * 2, 15_000);
          return;
        }
        this.fail(error);
      });
  }

  /** Something the server rejected: drop local changes and show the truth. */
  private fail(error: unknown) {
    const message =
      error instanceof ApiError && error.code === "version_conflict"
        ? "Another device scored this match. Your screen has been refreshed."
        : error instanceof Error
          ? error.message
          : "Could not save.";
    this.outbox = [];
    this.persistOutbox();
    this.setSync({ kind: "error", message });
    void this.resync();
  }

  private async resync() {
    try {
      const detail = await api.match(this.matchId);
      this.detail = detail;
      this.confirmed = detail.events;
      this.rebuild();
    } catch {
      // The stream will deliver a fresh snapshot when it reconnects.
    }
  }

  private storageKey() {
    return `${OUTBOX_PREFIX}${this.matchId}`;
  }

  private persistOutbox() {
    try {
      if (this.outbox.length === 0) localStorage.removeItem(this.storageKey());
      else {
        localStorage.setItem(
          this.storageKey(),
          JSON.stringify({ base: this.confirmed.length, events: this.outbox }),
        );
      }
    } catch {
      // Best effort only.
    }
  }

  /** Balls recorded offline before a refresh are kept if nobody else has scored since. */
  private restoreOutbox() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey()) ?? "null") as {
        base: number;
        events: MatchEvent[];
      } | null;
      if (saved && saved.base === this.confirmed.length) this.outbox = saved.events;
      else localStorage.removeItem(this.storageKey());
    } catch {
      this.outbox = [];
    }
  }

  // --- Live stream -----------------------------------------------------------

  private connect() {
    const source = new EventSource(`/api/matches/${this.matchId}/stream`);
    this.source = source;
    source.addEventListener("open", () => this.setConnection("live"));
    source.addEventListener("error", () => this.setConnection("reconnecting"));
    source.addEventListener("snapshot", (e) => this.onSnapshot(JSON.parse(e.data) as Snapshot));
    source.addEventListener("event", (e) => {
      const msg = JSON.parse(e.data) as { version: number; event: MatchEvent };
      this.onRemoteEvent(msg.version, msg.event);
    });
    source.addEventListener("undo", (e) => {
      const { version } = JSON.parse(e.data) as { version: number };
      if (version === this.confirmed.length) return;
      if (version === this.confirmed.length - 1 && this.outbox.length === 0) {
        this.confirmed = this.confirmed.slice(0, version);
        this.rebuild();
      } else void this.resync();
    });
    source.addEventListener("player", (e) => {
      const { side, player } = JSON.parse(e.data) as { side: Side; player: Player };
      this.addToRoster(side, player);
    });
  }

  private onSnapshot(snapshot: Snapshot) {
    if (!this.detail) return;
    this.setConnection("live");
    this.detail = { ...this.detail, teams: snapshot.teams };
    if (snapshot.version !== this.confirmed.length) {
      this.confirmed = snapshot.events;
      if (this.outbox.length > 0 && !this.inFlight) {
        this.outbox = [];
        this.persistOutbox();
        this.setSync({
          kind: "error",
          message: "Another device scored this match. Your screen has been refreshed.",
        });
      }
    }
    this.rebuild();
    this.kick();
  }

  private onRemoteEvent(version: number, event: MatchEvent) {
    if (version <= this.confirmed.length) return; // already have it
    if (version !== this.confirmed.length + 1) {
      void this.resync();
      return;
    }
    if (this.inFlight && this.inFlight.expected + 1 === version && this.outbox.length > 0) {
      // Our own ball, echoed back before the POST resolved.
      this.confirmed = [...this.confirmed, this.outbox.shift()!];
      this.persistOutbox();
      this.refreshView();
      return;
    }
    this.confirmed = [...this.confirmed, event];
    if (this.outbox.length > 0) {
      this.outbox = [];
      this.persistOutbox();
      this.setSync({
        kind: "error",
        message: "Another device scored this match. Your screen has been refreshed.",
      });
    }
    this.rebuild();
  }

  private addToRoster(side: Side, player: Player) {
    if (!this.detail) return;
    const team = this.detail.teams[side];
    if (team.players.some((p) => p.id === player.id)) return;
    this.detail = {
      ...this.detail,
      teams: { ...this.detail.teams, [side]: { ...team, players: [...team.players, player] } },
    };
    this.refreshView();
  }

  // --- View ------------------------------------------------------------------

  private rebuild() {
    if (!this.detail) return;
    const { match } = this.detail;
    const setup = { rules: match.rules, battingFirst: match.battingFirst };
    try {
      this.state = replay(setup, [...this.confirmed, ...this.outbox]);
    } catch {
      this.outbox = [];
      this.persistOutbox();
      this.state = replay(setup, this.confirmed);
    }
    this.refreshView();
  }

  private refreshView() {
    if (!this.detail || !this.state) return;
    const { teams, match } = this.detail;
    const names = new Map<string, string>();
    const sides = new Map<string, Side>();
    for (const side of ["home", "away"] as const) {
      for (const p of teams[side].players) {
        names.set(p.id, p.name);
        sides.set(p.id, side);
      }
    }
    this.view = {
      match: { ...match, version: this.confirmed.length, status: this.state.status },
      teams,
      state: this.state,
      events: [...this.confirmed, ...this.outbox],
      connection: this.connection,
      sync: this.sync,
      nameOf: (id) => (id ? (names.get(id) ?? "Unknown") : ""),
      teamNames: { home: teams.home.name, away: teams.away.name },
      playerTeam: (id) => sides.get(id) ?? null,
    };
    this.emit();
  }

  private setConnection(connection: Connection) {
    if (this.connection === connection) return;
    this.connection = connection;
    this.refreshView();
  }

  private setSync(sync: SyncStatus) {
    this.sync = sync;
    this.refreshView();
  }

  private vibrate() {
    try {
      navigator.vibrate?.(12);
    } catch {
      // Not supported: fine.
    }
  }

  private emit() {
    this.current = { view: this.view, error: this.error };
    for (const listener of this.listeners) listener();
  }
}

/** Subscribe a component to a live match. */
export function useMatchFeed(matchId: string) {
  const [feed, setFeed] = useState<MatchFeed | null>(null);
  useEffect(() => {
    const next = new MatchFeed(matchId);
    setFeed(next);
    void next.start();
    return () => next.close();
  }, [matchId]);

  const { view, error } = useSyncExternalStore(
    feed?.subscribe ?? noopSubscribe,
    feed?.getSnapshot ?? emptySnapshot,
  );
  return { feed, view, error };
}

const noopSubscribe = () => () => {};
const EMPTY = { view: null, error: null } as const;
const emptySnapshot = () => EMPTY;
