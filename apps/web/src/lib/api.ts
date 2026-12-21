import type { MatchEvent, MatchRules, Side } from "@crease/engine";
import { adminPin, scorerKeys } from "./storage.ts";
import type {
  Match,
  MatchDetail,
  MatchSummary,
  Player,
  Team,
  Toss,
  Tournament,
  TournamentDetail,
  TournamentListItem,
} from "./types.ts";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Set by the app shell: asks the user for the organiser PIN, or resolves null. */
let requestPin: (() => Promise<string | null>) | null = null;
export function onPinRequired(handler: () => Promise<string | null>) {
  requestPin = handler;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  options: { matchId?: string; retried?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const pin = adminPin.get();
  if (pin) headers["x-admin-pin"] = pin;
  if (options.matchId) {
    const key = scorerKeys.get(options.matchId);
    if (key) headers.authorization = `Bearer ${key}`;
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline", "Can't reach the server. Check your connection.");
  }

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data as T;

  const { code = "error", message = "Something went wrong.", ...details } = data.error ?? {};
  if (code === "admin_required" && !options.retried && requestPin) {
    const entered = await requestPin();
    if (entered) {
      adminPin.set(entered);
      return request<T>(method, path, body, { ...options, retried: true });
    }
  }
  throw new ApiError(res.status, code, message, details);
}

export const api = {
  health: () => request<{ ok: boolean; adminPin: boolean }>("GET", "/health"),

  tournaments: () => request<{ tournaments: TournamentListItem[] }>("GET", "/tournaments"),
  createTournament: (input: { name: string; season?: string; venue?: string }) =>
    request<{ tournament: Tournament }>("POST", "/tournaments", input),
  tournament: (slug: string) => request<TournamentDetail>("GET", `/tournaments/${slug}`),

  createTeam: (
    slug: string,
    input: { name: string; shortName?: string; color?: string; players?: string[] },
  ) => request<{ team: Team }>("POST", `/tournaments/${slug}/teams`, input),
  addPlayer: (teamId: string, name: string) =>
    request<{ player: Player }>("POST", `/teams/${teamId}/players`, { name }),

  createMatch: (
    slug: string,
    input: {
      homeTeamId: string;
      awayTeamId: string;
      title?: string;
      rules: MatchRules;
      toss: Toss;
    },
  ) => request<{ match: Match; scorerKey: string }>("POST", `/tournaments/${slug}/matches`, input),

  live: () => request<{ matches: MatchSummary[] }>("GET", "/live"),
  match: (id: string) => request<MatchDetail>("GET", `/matches/${id}`),

  checkScorer: (id: string) =>
    request<void>("GET", `/matches/${id}/scorer`, undefined, { matchId: id }),
  appendEvent: (id: string, expectedVersion: number, event: MatchEvent) =>
    request<{ version: number }>(
      "POST",
      `/matches/${id}/events`,
      { expectedVersion, event },
      { matchId: id },
    ),
  undo: (id: string, expectedVersion: number) =>
    request<{ version: number }>(
      "POST",
      `/matches/${id}/undo`,
      { expectedVersion },
      { matchId: id },
    ),
  addMatchPlayer: (id: string, side: Side, name: string) =>
    request<{ player: Player }>("POST", `/matches/${id}/players`, { side, name }, { matchId: id }),
};
