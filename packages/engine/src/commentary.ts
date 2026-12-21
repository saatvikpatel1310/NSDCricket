import { pluralize } from "./format.ts";
import { ballLabel, dismissalText, type NameOf } from "./insights.ts";
import type { BallRecord, InningsState } from "./types.ts";

export interface CommentaryLine {
  key: string;
  label: string;
  headline: string | null;
  text: string;
  tone: "wicket" | "six" | "four" | "extra" | "plain" | "over";
}

// Deterministic variety: the same ball always reads the same way, on every device.
function pick<T>(options: readonly T[], seed: number): T {
  return options[Math.abs(seed) % options.length]!;
}

const DOT = [
  "no run",
  "defended back to the bowler",
  "beaten outside off",
  "straight to the fielder",
  "left alone",
];
const SINGLE = [
  "pushed into the gap for one",
  "worked away for a single",
  "nudged off the pads for one",
  "dropped and run",
];
const TWO = [
  "driven into the deep, they come back for two",
  "placed between the fielders for two",
  "two more, good running",
];
const THREE = ["chased down just inside the rope, three taken", "excellent running, three"];
const FOUR = [
  "cracked through the covers",
  "pulled hard, one bounce over the rope",
  "glanced fine, no chance for the fielder",
  "driven straight back past the bowler",
];
const SIX = [
  "launched over long-on",
  "swung high into the crowd",
  "cleared the boundary with ease",
  "deposited over midwicket",
];

export function describeBall(ball: BallRecord, nameOf: NameOf): CommentaryLine {
  const bowler = nameOf(ball.bowler);
  const striker = nameOf(ball.striker);
  const lead = `${bowler} to ${striker}`;
  const seed = ball.eventIndex * 31 + ball.over * 7 + ball.ballInOver;
  const base = { key: `${ball.eventIndex}`, label: ballLabel(ball) };

  if (ball.wicket) {
    const victim = nameOf(ball.wicket.batter);
    const how = dismissalText(
      {
        kind: ball.wicket.kind,
        bowler: ball.wicket.bowlerCredited ? ball.bowler : null,
        fielder: ball.wicket.fielder ?? null,
      },
      nameOf,
    );
    const runs = ball.total > 0 ? ` ${pluralize(ball.total, "run")} completed.` : "";
    return {
      ...base,
      headline: "OUT",
      text: `${lead}. ${victim} ${how}.${runs}`,
      tone: "wicket",
    };
  }

  const freeHit = ball.freeHit ? " Free hit." : "";

  if (ball.extra === "wide") {
    const extra = ball.extraRuns > 1 ? `, ${pluralize(ball.extraRuns, "wide")} in all` : "";
    return { ...base, headline: "WIDE", text: `${lead}, wide${extra}.${freeHit}`, tone: "extra" };
  }
  if (ball.extra === "noball") {
    const off = ball.batRuns > 0 ? ` and ${pluralize(ball.batRuns, "run")} off the bat` : "";
    return {
      ...base,
      headline: "NO BALL",
      text: `${lead}, no-ball${off}. Free hit coming up.`,
      tone: "extra",
    };
  }
  if (ball.extra === "bye" || ball.extra === "legbye") {
    const kind = ball.extra === "bye" ? "bye" : "leg bye";
    return {
      ...base,
      headline: null,
      text: `${lead}, ${pluralize(ball.extraRuns, kind, `${kind}s`)}.${freeHit}`,
      tone: "plain",
    };
  }

  if (ball.boundary && ball.batRuns === 6) {
    return {
      ...base,
      headline: "SIX",
      text: `${lead}, SIX! ${capitalize(pick(SIX, seed))}.${freeHit}`,
      tone: "six",
    };
  }
  if (ball.boundary && ball.batRuns === 4) {
    return {
      ...base,
      headline: "FOUR",
      text: `${lead}, FOUR! ${capitalize(pick(FOUR, seed))}.${freeHit}`,
      tone: "four",
    };
  }

  const phrases = [DOT, SINGLE, TWO, THREE][ball.batRuns];
  const text = phrases ? pick(phrases, seed) : pluralize(ball.batRuns, "run");
  return { ...base, headline: null, text: `${lead}, ${text}.${freeHit}`, tone: "plain" };
}

/** Newest-first commentary for an innings, with an end-of-over summary line. */
export function inningsCommentary(inn: InningsState, nameOf: NameOf): CommentaryLine[] {
  const lines: CommentaryLine[] = [];
  let runningRuns = 0;
  let runningWickets = 0;
  for (const over of inn.overs) {
    for (const ball of over.balls) lines.push(describeBall(ball, nameOf));
    runningRuns += over.runs;
    runningWickets += over.wickets;
    if (over.complete) {
      lines.push({
        key: `over-${over.number}`,
        label: `END ${over.number + 1}`,
        headline: null,
        text: `End of over ${over.number + 1}: ${pluralize(over.runs, "run")}${over.wickets ? `, ${pluralize(over.wickets, "wicket")}` : ""}. ${runningRuns}/${runningWickets}.`,
        tone: "over",
      });
    }
  }
  return lines.reverse();
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
