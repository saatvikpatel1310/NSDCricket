import {
  chaseEquation,
  currentInnings,
  type ExtraKind,
  type InningsState,
  type MatchEvent,
  oversLabel,
  type PlayerId,
  resultText,
  type Side,
  type Wicket,
} from "@crease/engine";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Numeral, OverStrip, TeamPlate } from "../components/board.tsx";
import { StumpsMark } from "../components/brand.tsx";
import { type PickOption, PlayerPicker, WicketSheet } from "../components/scorer-parts.tsx";
import { Button, Dialog, Notice, PageLoader } from "../components/ui.tsx";
import { ApiError, api } from "../lib/api.ts";
import { cx } from "../lib/cx.ts";
import { type FeedView, type MatchFeed, useMatchFeed } from "../lib/feed.ts";
import { copyText, usePageTitle } from "../lib/hooks.ts";
import { claimKeyFromHash, scorerKeys } from "../lib/storage.ts";
import type { Player } from "../lib/types.ts";

type KeyState = "checking" | "ok" | "missing" | "invalid";

export default function ScorerPage() {
  const { id = "" } = useParams();
  const [keyState, setKeyState] = useState<KeyState>("checking");

  useEffect(() => {
    claimKeyFromHash(id);
    if (!scorerKeys.get(id)) {
      setKeyState("missing");
      return;
    }
    api
      .checkScorer(id)
      .then(() => setKeyState("ok"))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 403) {
          scorerKeys.remove(id);
          setKeyState("invalid");
        } else setKeyState("ok"); // offline: trust the stored key, the outbox will retry
      });
  }, [id]);

  if (keyState === "checking") return <PageLoader label="Checking scorer access" />;
  if (keyState !== "ok") {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
        <StumpsMark className="size-12" />
        <h1 className="font-display text-4xl font-black uppercase">You're watching, not scoring</h1>
        <p className="text-ink-2">
          {keyState === "invalid"
            ? "The scorer link on this device is no longer valid."
            : "Only the device that set up this match, or someone with its scorer link, can record balls."}{" "}
          Ask the current scorer to send you the hand-over link from the match's Info tab.
        </p>
        <Link to={`/m/${id}`} className="font-semibold text-board underline underline-offset-4">
          Follow the match live instead
        </Link>
      </div>
    );
  }
  return <Scorer id={id} />;
}

function Scorer({ id }: { id: string }) {
  const { feed, view, error } = useMatchFeed(id);
  usePageTitle(
    view ? `Scoring ${view.teams.home.shortName} v ${view.teams.away.shortName}` : "Scorer",
  );

  if (error) {
    return (
      <div className="mx-auto max-w-md px-6 py-16">
        <Notice tone="error">{error.message}</Notice>
      </div>
    );
  }
  if (!view || !feed) return <PageLoader label="Loading the scorebook" />;
  return <Console feed={feed} view={view} />;
}

// ---------------------------------------------------------------------------

function Console({ feed, view }: { feed: MatchFeed; view: FeedView }) {
  const { state, teams, match } = view;
  const inn = currentInnings(state);
  const [extra, setExtra] = useState<ExtraKind | null>(null);
  const [wicketOpen, setWicketOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (view.sync.kind === "error") setToast(view.sync.message);
  }, [view.sync]);

  const record = useCallback(
    (event: MatchEvent) => {
      try {
        feed.submit(event);
        setExtra(null);
        return true;
      } catch (err) {
        setToast(err instanceof Error ? err.message : "That can't be recorded.");
        return false;
      }
    },
    [feed],
  );

  const deliver = useCallback(
    (runs: number, boundary?: boolean) =>
      record({
        type: "delivery",
        runs,
        ...(extra ? { extra } : {}),
        ...(boundary !== undefined ? { boundary } : {}),
      }),
    [extra, record],
  );

  const canBowl = state.pending === null;

  // Desktop shortcuts: 0-6 runs, W/N/B/L extras, X out, U undo, S swap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void feed.undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (canBowl && /^[0-7]$/.test(key))
        deliver(Number(key), key === "4" || key === "6" ? true : undefined);
      else if (canBowl && key === "w") setExtra((x) => (x === "wide" ? null : "wide"));
      else if (canBowl && key === "n") setExtra((x) => (x === "noball" ? null : "noball"));
      else if (canBowl && key === "b") setExtra((x) => (x === "bye" ? null : "bye"));
      else if (canBowl && key === "l") setExtra((x) => (x === "legbye" ? null : "legbye"));
      else if (canBowl && key === "x") setWicketOpen(true);
      else if (key === "u") void feed.undo();
      else if (canBowl && key === "s") record({ type: "strike.swap" });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canBowl, deliver, feed, record]);

  const addPlayer = (side: Side) => (name: string) => feed.addPlayer(side, name);

  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <TopBar view={view} onMenu={() => setMenuOpen(true)} />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-3 pb-28 pt-3 sm:px-5">
        <MiniBoard view={view} />

        {state.pending === null && inn ? (
          <>
            <CreasePanel view={view} inn={inn} onSwap={() => record({ type: "strike.swap" })} />
            <Keypad
              extra={extra}
              setExtra={setExtra}
              freeHit={inn.freeHitNext}
              onRuns={deliver}
              onOut={() => setWicketOpen(true)}
              onMore={() => setMoreOpen(true)}
            />
          </>
        ) : (
          <PendingPanel view={view} record={record} addPlayer={addPlayer} />
        )}
      </main>

      <BottomBar feed={feed} view={view} />

      {inn ? (
        <WicketSheet
          open={wicketOpen}
          onClose={() => setWicketOpen(false)}
          inn={inn}
          extra={extra}
          fielders={teams[inn.bowlingSide].players}
          nameOf={view.nameOf}
          onConfirm={(wicket: Wicket, runs: number) => {
            if (record({ type: "delivery", runs, ...(extra ? { extra } : {}), wicket }))
              setWicketOpen(false);
          }}
        />
      ) : null}

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More runs">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "5", runs: 5 },
            { label: "7", runs: 7 },
            { label: "4 run", runs: 4, boundary: false },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              onClick={() => {
                if (deliver(o.runs, o.boundary)) setMoreOpen(false);
              }}
              className="num h-16 rounded-md border border-line-strong/60 bg-card font-display text-2xl font-extrabold hover:border-board"
            >
              {o.label}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-ink-2">
          "4 run" is four runs completed without reaching the boundary.
        </p>
      </Dialog>

      <ScorerMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        view={view}
        record={record}
        matchId={match.id}
      />

      <div
        aria-live="assertive"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center px-4"
      >
        {toast ? (
          <p className="pointer-events-auto max-w-md animate-rise rounded-md bg-ink px-4 py-3 text-sm font-semibold text-chalk shadow-xl">
            {toast}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chrome
// ---------------------------------------------------------------------------

function TopBar({ view, onMenu }: { view: FeedView; onMenu: () => void }) {
  const { sync } = view;
  const pill =
    sync.kind === "synced"
      ? { text: "Saved", cls: "bg-[#dfe9df] text-board" }
      : sync.kind === "saving"
        ? { text: `Saving ${sync.count}`, cls: "bg-gold-soft text-ink" }
        : sync.kind === "offline"
          ? { text: `Offline · ${sync.count} waiting`, cls: "bg-leather-soft text-leather-2" }
          : { text: "Refreshed", cls: "bg-leather-soft text-leather-2" };
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-3 sm:px-5">
        <Link
          to={`/m/${view.match.id}`}
          className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink"
          aria-label="Back to match centre"
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
        <p className="min-w-0 flex-1 truncate font-display text-xl font-extrabold uppercase">
          {view.teams.home.shortName} <span className="text-ink-2">v</span>{" "}
          {view.teams.away.shortName}
          <span className="ml-2 font-sans text-xs font-semibold normal-case text-leather">
            Scoring
          </span>
        </p>
        <span
          role="status"
          className={cx("rounded-full px-2.5 py-1 text-xs font-semibold", pill.cls)}
        >
          {pill.text}
        </span>
        <button
          type="button"
          onClick={onMenu}
          className="grid size-10 place-items-center rounded-md hover:bg-paper-2"
          aria-label="Match actions"
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <circle cx="5" cy="12" r="2" fill="currentColor" />
            <circle cx="12" cy="12" r="2" fill="currentColor" />
            <circle cx="19" cy="12" r="2" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
}

function BottomBar({ feed, view }: { feed: MatchFeed; view: FeedView }) {
  const [busy, setBusy] = useState(false);
  const last = view.state.innings.at(-1)?.balls.at(-1);
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex h-20 max-w-3xl items-center gap-3 px-3 sm:px-5">
        <Button
          variant="outline"
          size="lg"
          className="h-14 flex-1"
          disabled={!feed.canUndo || busy}
          onClick={async () => {
            setBusy(true);
            await feed.undo();
            setBusy(false);
          }}
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <path
              d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Undo
        </Button>
        <p className="hidden min-w-0 flex-1 truncate text-sm text-ink-2 sm:block">
          {last
            ? `Last: ${last.over}.${last.ballInOver} · ${last.total} run${last.total === 1 ? "" : "s"}${last.wicket ? " · wicket" : ""}`
            : "No balls yet"}
          <span className="ml-3 hidden lg:inline">Keys: 0-6 · W N B L · X out · U undo</span>
        </p>
        <Link
          to={`/m/${view.match.id}`}
          className="inline-flex h-14 flex-1 items-center justify-center rounded-md px-4 font-semibold text-board hover:bg-paper-2"
        >
          Match centre
        </Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Board, crease and keypad
// ---------------------------------------------------------------------------

function MiniBoard({ view }: { view: FeedView }) {
  const { state, teams, match } = view;
  const inn = state.innings.at(-1);
  const chase = chaseEquation(state);
  const over = inn?.overs.at(-1);
  const side: Side = inn?.battingSide ?? match.battingFirst;
  return (
    <section aria-label="Score" className="board flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <TeamPlate team={teams[side]} />
        <div className="min-w-0 flex-1">
          <p className="flex items-end gap-2 leading-none" aria-live="polite">
            <span className="text-5xl text-chalk sm:text-6xl">
              <Numeral value={inn?.runs ?? 0} />
              <span className="board-numeral text-chalk-2">/</span>
              <Numeral value={inn?.wickets ?? 0} />
            </span>
            <span className="pb-1 font-display text-xl font-bold text-chalk-2">
              {oversLabel(inn?.legalBalls ?? 0, match.rules.ballsPerOver)}
              <span className="text-base"> / {match.rules.oversPerInnings}</span>
            </span>
          </p>
        </div>
        {chase && inn?.index === 1 && !inn.complete ? (
          <p className="text-right">
            <span className="board-numeral block text-3xl text-gold">{chase.runsNeeded}</span>
            <span className="text-xs text-chalk-2">off {chase.ballsLeft}</span>
          </p>
        ) : null}
      </div>
      {inn && !inn.complete ? (
        <OverStrip
          balls={over && !over.complete ? over.balls : []}
          ballsPerOver={match.rules.ballsPerOver}
          onBoard
          size="sm"
        />
      ) : null}
    </section>
  );
}

function CreasePanel({
  view,
  inn,
  onSwap,
}: {
  view: FeedView;
  inn: InningsState;
  onSwap: () => void;
}) {
  const card = (id: PlayerId | null) => inn.batters.find((b) => b.player === id);
  const bowler = inn.bowlers.find((b) => b.player === inn.bowler);
  const { ballsPerOver } = view.match.rules;
  return (
    <section aria-label="At the crease" className="card flex items-stretch">
      <div className="flex min-w-0 flex-1 flex-col divide-y divide-line">
        {[inn.striker, inn.nonStriker].map((id, i) => {
          const c = card(id);
          return (
            <div key={id ?? i} className="flex items-center gap-2 px-4 py-2.5">
              <span
                aria-hidden="true"
                className={cx(
                  "size-2 shrink-0 rounded-full",
                  i === 0 ? "bg-leather" : "bg-transparent",
                )}
              />
              <span className={cx("min-w-0 flex-1 truncate", i === 0 ? "font-bold" : "text-ink-2")}>
                {view.nameOf(id)}
                {i === 0 ? <span className="sr-only"> (on strike)</span> : null}
              </span>
              <span className="num shrink-0">
                <span className="font-display text-xl font-extrabold">{c?.runs ?? 0}</span>
                <span className="text-sm text-ink-2"> ({c?.balls ?? 0})</span>
              </span>
            </div>
          );
        })}
        <div className="flex items-center gap-2 bg-paper-2/60 px-4 py-2.5">
          <span aria-hidden="true" className="eyebrow w-2 text-ink-2" />
          <span className="min-w-0 flex-1 truncate text-sm">
            <span className="text-ink-2">Bowling </span>
            <span className="font-semibold">{view.nameOf(inn.bowler)}</span>
          </span>
          {bowler ? (
            <span className="num shrink-0 text-sm">
              <span className="font-display text-lg font-extrabold">
                {bowler.wickets}-{bowler.runs}
              </span>{" "}
              <span className="text-ink-2">({oversLabel(bowler.legalBalls, ballsPerOver)})</span>
            </span>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={onSwap}
        className="flex w-16 shrink-0 flex-col items-center justify-center gap-1 border-l border-line text-xs font-semibold text-ink-2 hover:bg-paper-2 hover:text-ink"
        aria-label="Swap strike"
      >
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
          <path
            d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Swap
      </button>
    </section>
  );
}

const EXTRAS: { kind: ExtraKind; label: string; short: string }[] = [
  { kind: "wide", label: "Wide", short: "WD" },
  { kind: "noball", label: "No ball", short: "NB" },
  { kind: "bye", label: "Bye", short: "B" },
  { kind: "legbye", label: "Leg bye", short: "LB" },
];

function Keypad({
  extra,
  setExtra,
  freeHit,
  onRuns,
  onOut,
  onMore,
}: {
  extra: ExtraKind | null;
  setExtra: (e: ExtraKind | null) => void;
  freeHit: boolean;
  onRuns: (runs: number, boundary?: boolean) => void;
  onOut: () => void;
  onMore: () => void;
}) {
  const hint = useMemo(() => {
    switch (extra) {
      case "wide":
        return "Wide: tap any runs they ran as well (0 for just the wide).";
      case "noball":
        return "No-ball: tap the runs off the bat. The next ball is a free hit.";
      case "bye":
        return "Byes: tap how many they ran.";
      case "legbye":
        return "Leg byes: tap how many they ran.";
      default:
        return null;
    }
  }, [extra]);

  const runKey = (runs: number, label: string, tone: "plain" | "four" | "six" = "plain") => (
    <button
      type="button"
      onClick={() => onRuns(runs, runs === 4 || runs === 6 ? true : undefined)}
      className={cx(
        "num flex h-20 flex-col items-center justify-center rounded-lg font-display text-4xl font-black shadow-[inset_0_-3px_0_rgb(0_0_0/0.08)] transition-transform active:scale-[0.97] sm:h-24",
        tone === "plain" && "border border-line-strong/50 bg-card text-ink",
        tone === "four" && "bg-gold-soft text-ink ring-2 ring-inset ring-gold",
        tone === "six" && "bg-gold text-ink",
      )}
      aria-label={
        extra
          ? `${EXTRAS.find((x) => x.kind === extra)?.label} plus ${runs}`
          : `${runs} ${runs === 1 ? "run" : "runs"}`
      }
    >
      {label}
      {extra ? (
        <span className="font-sans text-xs font-semibold text-ink-2">
          +{EXTRAS.find((x) => x.kind === extra)?.short}
        </span>
      ) : null}
    </button>
  );

  return (
    <section aria-label="Record a ball" className="flex flex-col gap-3">
      {freeHit ? (
        <p className="rounded-md bg-gold px-3 py-2 text-center font-display text-lg font-extrabold uppercase text-ink">
          Free hit: only a run out counts
        </p>
      ) : null}
      <fieldset className="grid grid-cols-4 gap-2">
        <legend className="sr-only">Extras</legend>
        {EXTRAS.map((x) => (
          <button
            key={x.kind}
            type="button"
            aria-pressed={extra === x.kind}
            onClick={() => setExtra(extra === x.kind ? null : x.kind)}
            className={cx(
              "h-12 rounded-md border text-sm font-bold transition-colors",
              extra === x.kind
                ? "border-board bg-board text-chalk"
                : "border-dashed border-line-strong bg-transparent text-ink hover:bg-paper-2",
            )}
          >
            {x.label}
          </button>
        ))}
      </fieldset>
      <p className="min-h-5 text-sm text-ink-2" aria-live="polite">
        {hint}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {runKey(0, "0")}
        {runKey(1, "1")}
        {runKey(2, "2")}
        {runKey(3, "3")}
        {runKey(4, "4", "four")}
        {runKey(6, "6", "six")}
        <button
          type="button"
          onClick={onMore}
          className="h-20 rounded-lg border border-line-strong/50 bg-card font-semibold text-ink-2 sm:h-24"
        >
          5, 7…
        </button>
        <button
          type="button"
          onClick={onOut}
          className="h-20 rounded-lg bg-leather font-display text-3xl font-black uppercase text-white shadow-[inset_0_-3px_0_rgb(0_0_0/0.2)] transition-transform active:scale-[0.97] sm:h-24"
        >
          Out
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pending decisions: openers, new batter, next bowler, breaks
// ---------------------------------------------------------------------------

function PendingPanel({
  view,
  record,
  addPlayer,
}: {
  view: FeedView;
  record: (e: MatchEvent) => boolean;
  addPlayer: (side: Side) => (name: string) => Promise<Player>;
}) {
  const { state } = view;
  const pending = state.pending;
  if (!pending) return null;
  if (pending.kind === "complete") return <Complete view={view} />;
  if (pending.kind === "openers") {
    return (
      <OpenersPicker view={view} side={pending.battingSide} record={record} addPlayer={addPlayer} />
    );
  }
  const inn = currentInnings(state)!;
  if (pending.kind === "batter")
    return <NewBatter view={view} inn={inn} record={record} addPlayer={addPlayer} />;
  return (
    <NextBowler
      view={view}
      inn={inn}
      exclude={pending.exclude}
      record={record}
      addPlayer={addPlayer}
    />
  );
}

function Panel({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card flex animate-rise flex-col gap-4 p-4 sm:p-5">
      <div>
        <h2 className="font-display text-3xl font-extrabold uppercase">{title}</h2>
        {intro ? <p className="text-ink-2">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

function OpenersPicker({
  view,
  side,
  record,
  addPlayer,
}: {
  view: FeedView;
  side: Side;
  record: (e: MatchEvent) => boolean;
  addPlayer: (side: Side) => (name: string) => Promise<Player>;
}) {
  const bowlingSide: Side = side === "home" ? "away" : "home";
  const [striker, setStriker] = useState<PlayerId | null>(null);
  const [nonStriker, setNonStriker] = useState<PlayerId | null>(null);
  const [bowler, setBowler] = useState<PlayerId | null>(null);
  const second = view.state.innings.length === 1;
  const first = view.state.innings[0];

  // One list at a time keeps the phone screen short: striker, then partner, then bowler.
  const stage = !striker ? "striker" : !nonStriker ? "nonStriker" : !bowler ? "bowler" : "ready";
  const slots: { key: typeof stage; label: string; id: PlayerId | null; clear: () => void }[] = [
    { key: "striker", label: "On strike", id: striker, clear: () => setStriker(null) },
    { key: "nonStriker", label: "Non-striker", id: nonStriker, clear: () => setNonStriker(null) },
    { key: "bowler", label: "Bowler", id: bowler, clear: () => setBowler(null) },
  ];

  /** Add a player by name, then select them for the current slot. */
  const addAndPick = (team: Side, pick: (id: PlayerId) => void) => async (name: string) => {
    pick((await addPlayer(team)(name)).id);
  };

  const batOptions = (other: PlayerId | null): PickOption[] =>
    view.teams[side].players.map((p) => ({
      player: p,
      ...(p.id === other ? { blocked: "Already picked" } : {}),
    }));

  return (
    <Panel
      title={second ? "Second innings" : "Openers"}
      intro={
        second && first
          ? `${view.teamNames[side]} need ${first.runs + 1} to win. Who's opening?`
          : `${view.teamNames[side]} bat first. Pick the openers and the bowler.`
      }
    >
      <ol className="grid grid-cols-3 gap-2">
        {slots.map((slot) => (
          <li key={slot.key}>
            <button
              type="button"
              onClick={slot.clear}
              disabled={!slot.id}
              aria-label={
                slot.id ? `${slot.label}: ${view.nameOf(slot.id)}. Tap to change.` : slot.label
              }
              className={cx(
                "flex h-full min-h-14 w-full flex-col items-start justify-center rounded-md border px-2.5 py-1.5 text-left",
                stage === slot.key
                  ? "border-board border-dashed bg-paper-2"
                  : slot.id
                    ? "border-board bg-board text-chalk"
                    : "border-line text-ink-2",
              )}
            >
              <span
                className={cx("eyebrow text-[0.7rem]", slot.id ? "text-chalk-2" : "text-ink-2")}
              >
                {slot.label}
              </span>
              <span className="w-full truncate text-sm font-semibold">
                {slot.id ? view.nameOf(slot.id) : stage === slot.key ? "Choosing…" : "-"}
              </span>
            </button>
          </li>
        ))}
      </ol>

      {stage === "striker" ? (
        <PlayerPicker
          label={`On strike · ${view.teamNames[side]}`}
          options={batOptions(nonStriker)}
          selected={striker}
          onSelect={setStriker}
          onAdd={addAndPick(side, setStriker)}
        />
      ) : null}
      {stage === "nonStriker" ? (
        <PlayerPicker
          label={`Non-striker · ${view.teamNames[side]}`}
          options={batOptions(striker)}
          selected={nonStriker}
          onSelect={setNonStriker}
          onAdd={addAndPick(side, setNonStriker)}
        />
      ) : null}
      {stage === "bowler" ? (
        <PlayerPicker
          label={`Opening bowler · ${view.teamNames[bowlingSide]}`}
          options={view.teams[bowlingSide].players.map((p) => ({ player: p }))}
          selected={bowler}
          onSelect={setBowler}
          onAdd={addAndPick(bowlingSide, setBowler)}
        />
      ) : null}
      {stage === "ready" ? (
        <Button
          size="lg"
          variant="danger"
          className="h-16 font-display text-2xl uppercase"
          onClick={() => {
            if (striker && nonStriker && bowler) {
              record({ type: "innings.start", striker, nonStriker, bowler });
            }
          }}
        >
          Play!
        </Button>
      ) : null}
    </Panel>
  );
}

function NewBatter({
  view,
  inn,
  record,
  addPlayer,
}: {
  view: FeedView;
  inn: InningsState;
  record: (e: MatchEvent) => boolean;
  addPlayer: (side: Side) => (name: string) => Promise<Player>;
}) {
  const options: PickOption[] = view.teams[inn.battingSide].players.flatMap((p) => {
    const card = inn.batters.find((b) => b.player === p.id);
    if (!card) return [{ player: p }];
    if (card.status === "retired") return [{ player: p, detail: `Retired hurt on ${card.runs}` }];
    return [];
  });
  const last = inn.fallOfWickets.at(-1);
  return (
    <Panel
      title="New batter"
      intro={
        last
          ? `${view.nameOf(last.player)} is out. ${inn.runs}/${inn.wickets}. Who's in next?`
          : "A batter has left the crease. Who's in next?"
      }
    >
      <PlayerPicker
        label={view.teamNames[inn.battingSide]}
        options={options}
        selected={null}
        onSelect={(player) => record({ type: "batter.in", player })}
        onAdd={async (name) => {
          await addPlayer(inn.battingSide)(name);
        }}
      />
      {options.length === 0 ? (
        <Notice>Nobody is left to bat. Use the menu to end the innings.</Notice>
      ) : null}
    </Panel>
  );
}

function NextBowler({
  view,
  inn,
  exclude,
  record,
  addPlayer,
}: {
  view: FeedView;
  inn: InningsState;
  exclude: PlayerId | null;
  record: (e: MatchEvent) => boolean;
  addPlayer: (side: Side) => (name: string) => Promise<Player>;
}) {
  const { rules } = view.match;
  const options: PickOption[] = view.teams[inn.bowlingSide].players
    .map((p) => {
      const card = inn.bowlers.find((b) => b.player === p.id);
      const overs = card ? Math.floor(card.legalBalls / rules.ballsPerOver) : 0;
      const capped = rules.maxOversPerBowler !== null && overs >= rules.maxOversPerBowler;
      const blocked =
        p.id === exclude ? "Bowled the last over" : capped ? "No overs left" : undefined;
      return {
        player: p,
        detail: card
          ? `${card.wickets}-${card.runs} (${oversLabel(card.legalBalls, rules.ballsPerOver)})`
          : "Yet to bowl",
        ...(blocked ? { blocked } : {}),
        order: blocked ? 2 : card ? 0 : 1,
      };
    })
    .sort((a, b) => a.order - b.order);
  const over = inn.overs.at(-1);
  return (
    <Panel
      title={`Over ${Math.floor(inn.legalBalls / rules.ballsPerOver) + 1}`}
      intro={
        over?.complete ? `End of the over: ${over.runs} off it. Who bowls next?` : "Who's bowling?"
      }
    >
      <PlayerPicker
        label={view.teamNames[inn.bowlingSide]}
        options={options}
        selected={null}
        onSelect={(player) => record({ type: "bowler.set", player })}
        onAdd={async (name) => {
          await addPlayer(inn.bowlingSide)(name);
        }}
      />
    </Panel>
  );
}

function Complete({ view }: { view: FeedView }) {
  return (
    <Panel title="Match complete" intro={resultText(view.state.result, view.teamNames) ?? ""}>
      <p className="text-ink-2">
        The scorecard is final and the points table has been updated. Undo is still available if the
        last ball was a mistake.
      </p>
      <Link
        to={`/t/${view.match.tournament.slug}?tab=table`}
        className="inline-flex h-12 items-center justify-center rounded-md bg-board px-5 font-semibold text-chalk"
      >
        See the points table
      </Link>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Menu: rare actions live here, away from the keypad
// ---------------------------------------------------------------------------

function ScorerMenu({
  open,
  onClose,
  view,
  record,
  matchId,
}: {
  open: boolean;
  onClose: () => void;
  view: FeedView;
  record: (e: MatchEvent) => boolean;
  matchId: string;
}) {
  const [confirm, setConfirm] = useState<null | "end" | "abandon" | "retire" | "bowler">(null);
  const [reason, setReason] = useState("Rain");
  const [copied, setCopied] = useState(false);
  const inn = currentInnings(view.state);
  const live = inn !== null && !inn.complete && view.state.status !== "complete";

  const close = () => {
    setConfirm(null);
    onClose();
  };
  const run = (event: MatchEvent) => {
    if (record(event)) close();
  };

  const item = (
    label: string,
    detail: string,
    onClick: () => void,
    danger = false,
    disabled = false,
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full flex-col items-start rounded-md px-3 py-3 text-left hover:bg-paper-2 disabled:opacity-40"
    >
      <span className={cx("font-semibold", danger && "text-leather")}>{label}</span>
      <span className="text-sm text-ink-2">{detail}</span>
    </button>
  );

  return (
    <Dialog open={open} onClose={close} title={confirm ? "Are you sure?" : "Match actions"}>
      {confirm === null ? (
        <div className="-mx-2 flex flex-col">
          {item(
            "Swap strike",
            "The batters crossed without a ball being recorded.",
            () => run({ type: "strike.swap" }),
            false,
            !live || !inn?.striker || !inn?.nonStriker,
          )}
          {item(
            "Change bowler mid-over",
            "Injury or suspension. The over carries on.",
            () => setConfirm("bowler"),
            false,
            !live || view.state.pending !== null,
          )}
          {item(
            "Retire a batter",
            "Retired hurt (can come back) or retired out.",
            () => setConfirm("retire"),
            false,
            !live,
          )}
          {item(
            copied ? "Scorer link copied" : "Hand over scoring",
            "Copy a link that lets another phone carry on scoring.",
            async () => {
              const key = scorerKeys.get(matchId);
              if (
                key &&
                (await copyText(`${window.location.origin}/m/${matchId}/score#key=${key}`))
              )
                setCopied(true);
            },
          )}
          {item(
            "End innings",
            "Declared, out of time, or short of players.",
            () => setConfirm("end"),
            true,
            !live,
          )}
          {item(
            "Abandon match",
            "Records a no result.",
            () => setConfirm("abandon"),
            true,
            view.state.status === "complete",
          )}
        </div>
      ) : null}

      {confirm === "end" ? (
        <div className="flex flex-col gap-4">
          <p>
            End {inn ? view.teamNames[inn.battingSide] : ""}'s innings at {inn?.runs}/{inn?.wickets}
            ? You can undo this.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setConfirm(null)}>
              Back
            </Button>
            <Button variant="danger" onClick={() => run({ type: "innings.end" })}>
              End innings
            </Button>
          </div>
        </div>
      ) : null}

      {confirm === "abandon" ? (
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Reason</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={80}
              className="h-11 rounded-md border border-line-strong bg-card px-3"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setConfirm(null)}>
              Back
            </Button>
            <Button variant="danger" onClick={() => run({ type: "match.abandon", reason })}>
              Abandon match
            </Button>
          </div>
        </div>
      ) : null}

      {confirm === "retire" && inn ? (
        <div className="flex flex-col gap-3">
          {[inn.striker, inn.nonStriker].filter(Boolean).map((id) => (
            <div
              key={id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-line p-3"
            >
              <span className="min-w-0 flex-1 font-semibold">{view.nameOf(id)}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => run({ type: "batter.retire", batter: id!, out: false })}
              >
                Retired hurt
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => run({ type: "batter.retire", batter: id!, out: true })}
              >
                Retired out
              </Button>
            </div>
          ))}
          <Button variant="quiet" className="self-end" onClick={() => setConfirm(null)}>
            Back
          </Button>
        </div>
      ) : null}

      {confirm === "bowler" && inn ? (
        <PlayerPicker
          label="Replacement bowler"
          options={view.teams[inn.bowlingSide].players.map((p) => ({
            player: p,
            ...(p.id === inn.bowler
              ? { blocked: "Bowling now" }
              : p.id === inn.lastOverBowler
                ? { blocked: "Bowled the last over" }
                : {}),
          }))}
          selected={null}
          onSelect={(player) => run({ type: "bowler.set", player })}
        />
      ) : null}
    </Dialog>
  );
}
