import { pluralize } from "./format.ts";
import { allowedDismissals, BOWLER_DISMISSALS, wicketsToFall } from "./rules.ts";
import type {
  BallRecord,
  BatterCard,
  BowlerCard,
  DeliveryEvent,
  InningsEndReason,
  InningsState,
  MatchEvent,
  MatchResult,
  MatchSetup,
  MatchState,
  Partnership,
  Pending,
  PlayerId,
  Side,
} from "./types.ts";

/** Thrown when an event is not legal in the current match state. */
export class ScoringError extends Error {
  override name = "ScoringError";
}

const MAX_RUNS_PER_BALL = 12;

export function otherSide(side: Side): Side {
  return side === "home" ? "away" : "home";
}

/** A fresh match with no events applied. */
export function createMatch(setup: MatchSetup): MatchState {
  return {
    setup,
    status: "upcoming",
    innings: [],
    pending: { kind: "openers", battingSide: setup.battingFirst },
    result: null,
    version: 0,
  };
}

/** Rebuild the full match state from its event log. */
export function replay(setup: MatchSetup, events: readonly MatchEvent[]): MatchState {
  const state = createMatch(setup);
  for (const event of events) mutate(state, event);
  return state;
}

/** Apply one event and return the next state. The input is never modified. */
export function applyEvent(state: MatchState, event: MatchEvent): MatchState {
  const next = cloneState(state);
  mutate(next, event);
  return next;
}

/**
 * Copy everything the reducer mutates. Ball records, fall-of-wicket entries,
 * dismissals and results are never mutated once created, so they are shared
 * between states instead of copied: this keeps a T20 ball at microseconds.
 */
function cloneState(state: MatchState): MatchState {
  return {
    ...state,
    innings: state.innings.map((inn) => ({
      ...inn,
      extras: { ...inn.extras },
      batters: inn.batters.map((b) => ({ ...b })),
      bowlers: inn.bowlers.map((b) => ({ ...b })),
      overs: inn.overs.map((o) => ({ ...o, balls: [...o.balls] })),
      balls: [...inn.balls],
      fallOfWickets: [...inn.fallOfWickets],
      partnerships: inn.partnerships.map((p) => ({
        ...p,
        batters: [...p.batters] as [PlayerId, PlayerId],
        contributions: [...p.contributions] as [number, number],
      })),
    })),
  };
}

/**
 * Apply an event by mutating `state` directly. Faster for hot loops such as
 * simulations; prefer `applyEvent` anywhere the previous state is still used.
 */
export function applyEventInPlace(state: MatchState, event: MatchEvent): MatchState {
  mutate(state, event);
  return state;
}

/** Check an event without applying it. */
export function validateEvent(
  state: MatchState,
  event: MatchEvent,
): { ok: true } | { ok: false; error: string } {
  try {
    applyEvent(state, event);
    return { ok: true };
  } catch (error) {
    if (error instanceof ScoringError) return { ok: false, error: error.message };
    throw error;
  }
}

export function currentInnings(state: MatchState): InningsState | null {
  return state.innings.at(-1) ?? null;
}

// ---------------------------------------------------------------------------
// Internals: everything below mutates a private draft
// ---------------------------------------------------------------------------

function mutate(state: MatchState, event: MatchEvent): void {
  if (state.status === "complete") throw new ScoringError("The match is already complete.");

  switch (event.type) {
    case "innings.start":
      startInnings(state, event.striker, event.nonStriker, event.bowler);
      break;
    case "delivery":
      deliver(state, event);
      break;
    case "batter.in":
      batterIn(state, event.player);
      break;
    case "bowler.set":
      setBowler(state, event.player);
      break;
    case "strike.swap": {
      const inn = liveInnings(state);
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
      break;
    }
    case "batter.retire":
      retire(state, event.batter, event.out);
      break;
    case "innings.end":
      endInnings(state, liveInnings(state), "closed");
      break;
    case "match.abandon": {
      const inn = currentInnings(state);
      if (inn && !inn.complete) closeInnings(inn, "abandoned");
      state.status = "complete";
      state.result = { kind: "no-result", reason: event.reason?.trim() || null };
      break;
    }
    default: {
      const unknown: never = event;
      throw new ScoringError(`Unknown event type: ${(unknown as { type: string }).type}`);
    }
  }

  state.version += 1;
  state.pending = computePending(state);
}

function computePending(state: MatchState): Pending {
  if (state.status === "complete") return { kind: "complete" };
  const inn = currentInnings(state);
  if (!inn || inn.complete) {
    const battingSide = inn ? otherSide(inn.battingSide) : state.setup.battingFirst;
    return { kind: "openers", battingSide };
  }
  if (inn.striker === null || inn.nonStriker === null) return { kind: "batter" };
  if (inn.bowler === null) return { kind: "bowler", exclude: inn.lastOverBowler };
  return null;
}

function liveInnings(state: MatchState): InningsState {
  const inn = currentInnings(state);
  if (!inn || inn.complete) throw new ScoringError("No innings is in progress.");
  return inn;
}

function requirePlayer(id: unknown, role: string): PlayerId {
  if (typeof id !== "string" || id.trim() === "") throw new ScoringError(`Choose a ${role}.`);
  return id;
}

function startInnings(
  state: MatchState,
  striker: PlayerId,
  nonStriker: PlayerId,
  bowler: PlayerId,
) {
  if (state.pending?.kind !== "openers")
    throw new ScoringError("An innings is already in progress.");
  requirePlayer(striker, "striker");
  requirePlayer(nonStriker, "non-striker");
  requirePlayer(bowler, "bowler");
  if (striker === nonStriker) throw new ScoringError("The two openers must be different players.");
  if (bowler === striker || bowler === nonStriker) {
    throw new ScoringError("The bowler cannot also be an opening batter.");
  }

  const index = state.innings.length;
  if (index >= 2) throw new ScoringError("Both innings have already been played.");
  const battingSide = state.pending.battingSide;
  const first = state.innings[0];

  state.innings.push({
    index,
    battingSide,
    bowlingSide: otherSide(battingSide),
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 },
    batters: [newBatterCard(striker, 1), newBatterCard(nonStriker, 2)],
    bowlers: [newBowlerCard(bowler)],
    striker,
    nonStriker,
    bowler,
    lastOverBowler: null,
    overs: [],
    balls: [],
    fallOfWickets: [],
    partnerships: [newPartnership(striker, nonStriker)],
    freeHitNext: false,
    target: index === 1 && first ? first.runs + 1 : null,
    complete: false,
    endReason: null,
  });
  state.status = "live";
}

function deliver(state: MatchState, event: DeliveryEvent) {
  const inn = liveInnings(state);
  const { rules } = state.setup;
  if (state.pending !== null) {
    throw new ScoringError(
      state.pending.kind === "batter"
        ? "A new batter must come in before the next ball."
        : "Choose a bowler before the next ball.",
    );
  }

  const runs = event.runs;
  if (!Number.isInteger(runs) || runs < 0 || runs > MAX_RUNS_PER_BALL) {
    throw new ScoringError(`Runs must be a whole number from 0 to ${MAX_RUNS_PER_BALL}.`);
  }
  const extra = event.extra ?? null;
  if (extra !== null && !["wide", "noball", "bye", "legbye"].includes(extra)) {
    throw new ScoringError(`Unknown extra: ${extra}`);
  }

  const striker = inn.striker!;
  const nonStriker = inn.nonStriker!;
  const bowlerId = inn.bowler!;
  const freeHit = inn.freeHitNext;

  // --- How the runs are credited -------------------------------------------
  const legal = extra !== "wide" && extra !== "noball";
  const penalty = extra === "wide" ? rules.wideRuns : extra === "noball" ? rules.noBallRuns : 0;
  const batRuns = extra === null || extra === "noball" ? runs : 0;
  const extraRuns =
    penalty + (extra === "wide" || extra === "bye" || extra === "legbye" ? runs : 0);
  const total = batRuns + extraRuns;
  const boundary = event.boundary ?? (runs === 4 || runs === 6);
  const bowlerCharged = batRuns + (extra === "wide" || extra === "noball" ? extraRuns : 0);

  // --- Validate the wicket before touching any state ------------------------
  const wicket = event.wicket ?? null;
  if (wicket) {
    if (!allowedDismissals(extra, freeHit).includes(wicket.kind)) {
      const context = extra ? `a ${extra === "noball" ? "no-ball" : extra}` : "a free hit";
      throw new ScoringError(`A batter cannot be out ${wicket.kind} off ${context}.`);
    }
    if (wicket.batter !== striker && wicket.batter !== nonStriker) {
      throw new ScoringError("Only a batter at the crease can be dismissed.");
    }
    if (wicket.batter === nonStriker && !["runout", "obstructing"].includes(wicket.kind)) {
      throw new ScoringError("The non-striker can only be run out or out obstructing.");
    }
  }

  // --- Batter ----------------------------------------------------------------
  const strikerCard = findBatter(inn, striker);
  const faced = extra !== "wide";
  if (faced) {
    strikerCard.balls += 1;
    if (batRuns === 0) strikerCard.dots += 1;
  }
  strikerCard.runs += batRuns;
  if (boundary && batRuns === 4) strikerCard.fours += 1;
  if (boundary && batRuns === 6) strikerCard.sixes += 1;

  // --- Bowler ----------------------------------------------------------------
  const bowler = findBowler(inn, bowlerId);
  bowler.runs += bowlerCharged;
  if (legal) bowler.legalBalls += 1;
  if (legal && bowlerCharged === 0) bowler.dots += 1;
  if (extra === "wide") bowler.wides += 1;
  if (extra === "noball") bowler.noballs += 1;
  if (boundary && batRuns === 4) bowler.fours += 1;
  if (boundary && batRuns === 6) bowler.sixes += 1;

  // --- Team totals -----------------------------------------------------------
  inn.runs += total;
  if (legal) inn.legalBalls += 1;
  if (extra === "wide") inn.extras.wides += extraRuns;
  if (extra === "noball") inn.extras.noballs += penalty;
  if (extra === "bye") inn.extras.byes += extraRuns;
  if (extra === "legbye") inn.extras.legbyes += extraRuns;
  inn.extras.total += extraRuns;

  const partnership = activePartnership(inn);
  if (partnership) {
    partnership.runs += total;
    if (legal) partnership.balls += 1;
    const slot = partnership.batters.indexOf(striker);
    if (slot >= 0) partnership.contributions[slot as 0 | 1] += batRuns;
  }

  // --- Over bookkeeping ------------------------------------------------------
  let over = inn.overs.at(-1);
  if (!over || over.complete) {
    over = {
      number: inn.overs.length,
      bowler: bowlerId,
      balls: [],
      runs: 0,
      wickets: 0,
      complete: false,
    };
    inn.overs.push(over);
  }
  over.runs += total;
  const ballInOver = over.balls.filter((b) => b.legal).length + (legal ? 1 : 0);

  // --- Wicket ----------------------------------------------------------------
  let bowlerCredited = false;
  if (wicket) {
    bowlerCredited = BOWLER_DISMISSALS.has(wicket.kind);
    inn.wickets += 1;
    over.wickets += 1;
    if (bowlerCredited) bowler.wickets += 1;
    const outCard = findBatter(inn, wicket.batter);
    outCard.status = "out";
    outCard.dismissal = {
      kind: wicket.kind,
      bowler: bowlerCredited ? bowlerId : null,
      fielder: wicket.fielder ?? null,
    };
    inn.fallOfWickets.push({
      wicket: inn.wickets,
      runs: inn.runs,
      legalBalls: inn.legalBalls,
      player: wicket.batter,
    });
    if (partnership) partnership.active = false;
  }

  const record: BallRecord = {
    eventIndex: state.version,
    over: over.number,
    ballInOver,
    striker,
    nonStriker,
    bowler: bowlerId,
    batRuns,
    extra,
    extraRuns,
    total,
    legal,
    boundary,
    freeHit,
    wicket: wicket ? { ...wicket, fielder: wicket.fielder ?? null, bowlerCredited } : null,
    scoreAfter: { runs: inn.runs, wickets: inn.wickets },
  };
  over.balls.push(record);
  inn.balls.push(record);

  // --- Strike rotation -------------------------------------------------------
  if (!boundary && runs % 2 === 1) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  if (wicket) {
    // A caught batter's replacement always takes strike (Law 18.11, 2022).
    if (wicket.kind === "caught") {
      if (inn.striker !== striker) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
      inn.striker = null;
    } else if (inn.striker === wicket.batter) {
      inn.striker = null;
    } else {
      inn.nonStriker = null;
    }
  }

  // --- Free hit carries over a wide, and is set by a no-ball ------------------
  if (extra === "noball") inn.freeHitNext = rules.freeHit;
  else if (extra !== "wide") inn.freeHitNext = false;

  // --- End of over -----------------------------------------------------------
  if (legal && ballInOver >= rules.ballsPerOver) {
    over.complete = true;
    const charged = over.balls
      .filter((b) => b.bowler === bowlerId)
      .reduce((sum, b) => sum + chargedToBowler(b), 0);
    const bowledWholeOver = over.balls.every((b) => b.bowler === bowlerId);
    if (charged === 0 && bowledWholeOver) bowler.maidens += 1;
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    inn.lastOverBowler = bowlerId;
    inn.bowler = null;
  }

  // --- End of innings --------------------------------------------------------
  if (inn.wickets >= wicketsToFall(rules)) endInnings(state, inn, "all-out");
  else if (inn.target !== null && inn.runs >= inn.target) endInnings(state, inn, "target");
  else if (inn.legalBalls >= rules.oversPerInnings * rules.ballsPerOver) {
    endInnings(state, inn, "overs");
  }
}

function batterIn(state: MatchState, player: PlayerId) {
  const inn = liveInnings(state);
  requirePlayer(player, "batter");
  if (inn.striker !== null && inn.nonStriker !== null) {
    throw new ScoringError("Both batters are already at the crease.");
  }
  if (player === inn.bowler) throw new ScoringError("The current bowler cannot bat.");

  const existing = inn.batters.find((b) => b.player === player);
  if (existing) {
    if (existing.status !== "retired") {
      throw new ScoringError(
        existing.status === "out" ? "That batter is already out." : "That batter is already in.",
      );
    }
    existing.status = "batting";
  } else {
    inn.batters.push(newBatterCard(player, inn.batters.length + 1));
  }

  const partner = inn.striker ?? inn.nonStriker;
  if (inn.striker === null) inn.striker = player;
  else inn.nonStriker = player;
  if (partner) inn.partnerships.push(newPartnership(partner, player));
}

function setBowler(state: MatchState, player: PlayerId) {
  const inn = liveInnings(state);
  const { rules } = state.setup;
  requirePlayer(player, "bowler");
  if (player === inn.striker || player === inn.nonStriker) {
    throw new ScoringError("A batter at the crease cannot bowl.");
  }
  if (player === inn.lastOverBowler) {
    throw new ScoringError("A bowler cannot bowl two overs in a row.");
  }
  const card = inn.bowlers.find((b) => b.player === player);
  if (card && rules.maxOversPerBowler !== null) {
    const oversBowled = Math.floor(card.legalBalls / rules.ballsPerOver);
    if (oversBowled >= rules.maxOversPerBowler) {
      throw new ScoringError(
        `That bowler has already bowled their ${pluralize(rules.maxOversPerBowler, "over")}.`,
      );
    }
  }
  if (!card) inn.bowlers.push(newBowlerCard(player));
  inn.bowler = player;
}

function retire(state: MatchState, batter: PlayerId, out: boolean) {
  const inn = liveInnings(state);
  if (batter !== inn.striker && batter !== inn.nonStriker) {
    throw new ScoringError("Only a batter at the crease can retire.");
  }
  const card = findBatter(inn, batter);
  const partnership = activePartnership(inn);
  if (partnership) partnership.active = false;

  if (out) {
    inn.wickets += 1;
    card.status = "out";
    card.dismissal = { kind: "retiredout", bowler: null, fielder: null };
    inn.fallOfWickets.push({
      wicket: inn.wickets,
      runs: inn.runs,
      legalBalls: inn.legalBalls,
      player: batter,
    });
  } else {
    card.status = "retired";
  }
  if (inn.striker === batter) inn.striker = null;
  else inn.nonStriker = null;

  if (inn.wickets >= wicketsToFall(state.setup.rules)) endInnings(state, inn, "all-out");
}

function closeInnings(inn: InningsState, reason: InningsEndReason) {
  inn.complete = true;
  inn.endReason = reason;
  inn.freeHitNext = false;
  inn.bowler = null;
  const partnership = activePartnership(inn);
  if (partnership) partnership.active = false;
}

function endInnings(state: MatchState, inn: InningsState, reason: InningsEndReason) {
  closeInnings(inn, reason);
  if (inn.index === 0) {
    state.status = "innings-break";
    return;
  }
  state.status = "complete";
  state.result = decideResult(state);
}

function decideResult(state: MatchState): MatchResult {
  const [first, second] = state.innings;
  if (!first || !second) return { kind: "no-result", reason: null };
  const { rules } = state.setup;
  if (second.runs > first.runs) {
    return {
      kind: "won",
      winner: second.battingSide,
      margin: {
        wickets: wicketsToFall(rules) - second.wickets,
        ballsLeft: Math.max(0, rules.oversPerInnings * rules.ballsPerOver - second.legalBalls),
      },
    };
  }
  if (second.runs === first.runs) return { kind: "tied" };
  return { kind: "won", winner: first.battingSide, margin: { runs: first.runs - second.runs } };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Runs that count against the bowler's figures for a single ball. */
export function chargedToBowler(ball: BallRecord): number {
  return ball.batRuns + (ball.extra === "wide" || ball.extra === "noball" ? ball.extraRuns : 0);
}

function newBatterCard(player: PlayerId, position: number): BatterCard {
  return {
    player,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    dots: 0,
    status: "batting",
    dismissal: null,
    position,
  };
}

function newBowlerCard(player: PlayerId): BowlerCard {
  return {
    player,
    legalBalls: 0,
    runs: 0,
    wickets: 0,
    maidens: 0,
    dots: 0,
    wides: 0,
    noballs: 0,
    fours: 0,
    sixes: 0,
  };
}

function newPartnership(a: PlayerId, b: PlayerId): Partnership {
  return { batters: [a, b], runs: 0, balls: 0, contributions: [0, 0], active: true };
}

function activePartnership(inn: InningsState): Partnership | undefined {
  const last = inn.partnerships.at(-1);
  return last?.active ? last : undefined;
}

function findBatter(inn: InningsState, player: PlayerId): BatterCard {
  const card = inn.batters.find((b) => b.player === player);
  if (!card) throw new ScoringError("Unknown batter.");
  return card;
}

function findBowler(inn: InningsState, player: PlayerId): BowlerCard {
  const card = inn.bowlers.find((b) => b.player === player);
  if (!card) throw new ScoringError("Unknown bowler.");
  return card;
}
