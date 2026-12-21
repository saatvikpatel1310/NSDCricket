/**
 * Domain model for the Crease scoring engine.
 *
 * A match is stored as an append-only list of `MatchEvent`s. Everything a
 * scoreboard shows (totals, cards, partnerships, the current over) is derived
 * by replaying those events through `replay()`. Undo is therefore just
 * "drop the last event", and the same code runs on the server (to validate)
 * and in the browser (to render optimistically).
 */

export type PlayerId = string;

/** The two sides of a fixture. `home` is simply the first-named team. */
export type Side = "home" | "away";

export interface MatchRules {
  /** Overs available to each side. */
  oversPerInnings: number;
  /** Players in a side. The innings ends at `playersPerSide - 1` wickets. */
  playersPerSide: number;
  /** Legal deliveries per over. */
  ballsPerOver: number;
  /** Penalty runs awarded for a wide. */
  wideRuns: number;
  /** Penalty runs awarded for a no-ball. */
  noBallRuns: number;
  /** Whether the delivery after a no-ball is a free hit. */
  freeHit: boolean;
  /** Maximum overs a single bowler may bowl, or `null` for no limit. */
  maxOversPerBowler: number | null;
}

export type ExtraKind = "wide" | "noball" | "bye" | "legbye";

export type DismissalKind =
  "bowled" | "caught" | "lbw" | "stumped" | "hitwicket" | "runout" | "obstructing" | "retiredout";

export interface Wicket {
  kind: DismissalKind;
  /** The batter who is out. Only a run out can dismiss the non-striker. */
  batter: PlayerId;
  /** Catcher, stumper or run-out fielder. */
  fielder?: PlayerId | null;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface InningsStartEvent {
  type: "innings.start";
  striker: PlayerId;
  nonStriker: PlayerId;
  bowler: PlayerId;
}

/**
 * One ball bowled.
 *
 * `runs` means "runs completed or boundary scored on this ball", and how they
 * are credited depends on `extra`:
 *
 * | extra     | batter gets | extras get              | bowler charged | legal |
 * |-----------|-------------|-------------------------|----------------|-------|
 * | (none)    | runs        | -                       | runs           | yes   |
 * | noball    | runs        | noBallRuns              | runs + penalty | no    |
 * | wide      | -           | wideRuns + runs         | all            | no    |
 * | bye       | -           | runs                    | -              | yes   |
 * | legbye    | -           | runs                    | -              | yes   |
 */
export interface DeliveryEvent {
  type: "delivery";
  runs: number;
  extra?: ExtraKind | null;
  /** Whether `runs` came from a boundary. Defaults to `runs === 4 || runs === 6`. */
  boundary?: boolean;
  wicket?: Wicket | null;
}

/** A new batter walks in to fill the vacant crease. */
export interface BatterInEvent {
  type: "batter.in";
  player: PlayerId;
}

/** A bowler takes the ball: at the start of an over, or mid-over if injured. */
export interface BowlerSetEvent {
  type: "bowler.set";
  player: PlayerId;
}

/** Manual correction: the batters swap ends without a ball being bowled. */
export interface StrikeSwapEvent {
  type: "strike.swap";
}

/** A batter leaves the field without a ball being bowled. */
export interface RetireEvent {
  type: "batter.retire";
  batter: PlayerId;
  /** `true` counts as a wicket ("retired out"); `false` is retired hurt / not out. */
  out: boolean;
}

/** Close the current innings early (declaration, rain, time). */
export interface InningsEndEvent {
  type: "innings.end";
}

/** Close the match with no result, e.g. abandoned for weather. */
export interface MatchAbandonEvent {
  type: "match.abandon";
  reason?: string;
}

export type MatchEvent =
  | InningsStartEvent
  | DeliveryEvent
  | BatterInEvent
  | BowlerSetEvent
  | StrikeSwapEvent
  | RetireEvent
  | InningsEndEvent
  | MatchAbandonEvent;

export type MatchEventType = MatchEvent["type"];

// ---------------------------------------------------------------------------
// Derived state
// ---------------------------------------------------------------------------

export interface Dismissal {
  kind: DismissalKind;
  /** Bowler credited with the wicket, if any. */
  bowler: PlayerId | null;
  fielder: PlayerId | null;
}

export type BatterStatus = "batting" | "out" | "retired";

export interface BatterCard {
  player: PlayerId;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots: number;
  status: BatterStatus;
  dismissal: Dismissal | null;
  /** 1-based position in the batting order. */
  position: number;
}

export interface BowlerCard {
  player: PlayerId;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  dots: number;
  wides: number;
  noballs: number;
  fours: number;
  sixes: number;
}

export interface Extras {
  wides: number;
  noballs: number;
  byes: number;
  legbyes: number;
  total: number;
}

/** A ball as it happened, with everything needed to draw or narrate it. */
export interface BallRecord {
  /** Index of the source event in the match's event list. */
  eventIndex: number;
  /** 0-based over number. */
  over: number;
  /** Legal balls completed in the over after this delivery (0..ballsPerOver). */
  ballInOver: number;
  striker: PlayerId;
  nonStriker: PlayerId;
  bowler: PlayerId;
  /** Runs credited to the striker. */
  batRuns: number;
  extra: ExtraKind | null;
  /** All extras conceded on this ball (penalty plus any runs run). */
  extraRuns: number;
  /** Everything added to the total by this ball. */
  total: number;
  legal: boolean;
  boundary: boolean;
  freeHit: boolean;
  wicket: (Wicket & { bowlerCredited: boolean }) | null;
  scoreAfter: { runs: number; wickets: number };
}

export interface OverSummary {
  /** 0-based. */
  number: number;
  bowler: PlayerId;
  balls: BallRecord[];
  runs: number;
  wickets: number;
  complete: boolean;
}

export interface FallOfWicket {
  wicket: number;
  runs: number;
  legalBalls: number;
  player: PlayerId;
}

export interface Partnership {
  batters: [PlayerId, PlayerId];
  runs: number;
  balls: number;
  /** Runs each batter contributed, in the same order as `batters`. */
  contributions: [number, number];
  active: boolean;
}

export type InningsEndReason = "all-out" | "overs" | "target" | "closed" | "abandoned";

export interface InningsState {
  index: number;
  battingSide: Side;
  bowlingSide: Side;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: Extras;
  batters: BatterCard[];
  bowlers: BowlerCard[];
  striker: PlayerId | null;
  nonStriker: PlayerId | null;
  bowler: PlayerId | null;
  /** The bowler of the last completed over, who may not bowl the next one. */
  lastOverBowler: PlayerId | null;
  overs: OverSummary[];
  balls: BallRecord[];
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  freeHitNext: boolean;
  /** Runs needed to win, for the side batting second. */
  target: number | null;
  complete: boolean;
  endReason: InningsEndReason | null;
}

/**
 * What the scorer must do before the next ball can be recorded.
 * `null` means a delivery can be recorded.
 */
export type Pending =
  | { kind: "openers"; battingSide: Side }
  | { kind: "batter" }
  | { kind: "bowler"; exclude: PlayerId | null }
  | { kind: "complete" }
  | null;

export type MatchResult =
  | { kind: "won"; winner: Side; margin: { runs: number } | { wickets: number; ballsLeft: number } }
  | { kind: "tied" }
  | { kind: "no-result"; reason: string | null };

export type MatchStatus = "upcoming" | "live" | "innings-break" | "complete";

export interface MatchSetup {
  rules: MatchRules;
  /** Which side bats first. */
  battingFirst: Side;
}

export interface MatchState {
  setup: MatchSetup;
  status: MatchStatus;
  innings: InningsState[];
  pending: Pending;
  result: MatchResult | null;
  /** Number of events applied. Used for optimistic concurrency. */
  version: number;
}
