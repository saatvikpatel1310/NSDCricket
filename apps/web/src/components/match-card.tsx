import type { Side } from "@crease/engine";
import { Link } from "react-router";
import { cx } from "../lib/cx.ts";
import type { MatchSummary } from "../lib/types.ts";
import { TeamPlate } from "./board.tsx";
import { LiveDot } from "./ui.tsx";

export function StatusTag({ status }: { status: MatchSummary["status"] }) {
  if (status === "live" || status === "innings-break") {
    return (
      <span className="inline-flex items-center gap-1.5 eyebrow text-leather">
        <LiveDot />
        {status === "live" ? "Live" : "Innings break"}
      </span>
    );
  }
  return (
    <span className={cx("eyebrow", status === "complete" ? "text-ink-2" : "text-gold-2")}>
      {status === "complete" ? "Result" : "Upcoming"}
    </span>
  );
}

export function MatchCard({
  match,
  showTournament = false,
}: {
  match: MatchSummary;
  showTournament?: boolean;
}) {
  const battingNow = match.status === "live" ? (match.scores.at(-1)?.side ?? null) : null;
  const scoreFor = (side: Side) => match.scores.find((s) => s.side === side);

  return (
    <Link
      to={`/m/${match.id}`}
      className="group card flex flex-col gap-3 p-4 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-line-strong"
    >
      <div className="flex items-center justify-between gap-3">
        <StatusTag status={match.status} />
        <span className="truncate text-sm text-ink-2">
          {[
            showTournament ? match.tournament?.name : null,
            match.title,
            `${match.oversPerInnings} ov`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {(["home", "away"] as const).map((side) => {
          const team = match[side];
          const score = scoreFor(side);
          const lost = match.winner !== null && match.winner !== side;
          return (
            <li key={side} className="flex items-center gap-3">
              <TeamPlate team={team} size="sm" />
              <span className={cx("min-w-0 flex-1 truncate font-semibold", lost && "text-ink-2")}>
                {team.name}
                {battingNow === side ? <span className="sr-only"> (batting)</span> : null}
              </span>
              {battingNow === side ? (
                <span aria-hidden="true" className="size-1.5 rounded-full bg-leather" />
              ) : null}
              {score ? (
                <span className={cx("num flex items-baseline gap-1.5", lost && "text-ink-2")}>
                  <span className="font-display text-2xl font-extrabold leading-none">
                    {score.runs}/{score.wickets}
                  </span>
                  <span className="text-sm text-ink-2">({score.overs})</span>
                </span>
              ) : (
                <span className="text-sm text-ink-2">
                  {match.status === "upcoming" ? "" : "Yet to bat"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p
        className={cx(
          "border-t border-line pt-2.5 text-sm",
          match.result ? "font-semibold text-board" : "text-ink-2",
        )}
      >
        {match.result ??
          (match.status === "upcoming" ? "Toss done · waiting for openers" : match.situation)}
      </p>
    </Link>
  );
}

/** A live match painted on the scoreboard, for pride of place on the home page. */
export function FeaturedBoard({ match }: { match: MatchSummary }) {
  const battingNow = match.scores.at(-1)?.side ?? null;
  return (
    <Link
      to={`/m/${match.id}`}
      className="board group flex flex-col gap-4 p-5 transition-transform hover:-translate-y-0.5 sm:p-6"
      aria-label={`${match.home.name} v ${match.away.name}: ${match.situation}. Open match centre.`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 eyebrow text-chalk">
          <LiveDot />
          {match.status === "live" ? "Live now" : "Innings break"}
        </span>
        <span className="truncate text-sm text-chalk-2">
          {[match.tournament?.name, match.title].filter(Boolean).join(" · ")}
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {(["home", "away"] as const).map((side) => {
          const team = match[side];
          const score = match.scores.find((s) => s.side === side);
          const active = side === battingNow;
          return (
            <li
              key={side}
              className="flex items-center gap-3 border-b border-board-line pb-3 last:border-0 last:pb-0"
            >
              <TeamPlate team={team} />
              <span
                className={cx(
                  "min-w-0 flex-1 truncate font-display text-2xl font-bold uppercase",
                  !active && "text-chalk-2",
                )}
              >
                {team.name}
              </span>
              {score ? (
                <span className="num flex items-baseline gap-2">
                  <span
                    className={cx(
                      "board-numeral",
                      active ? "text-5xl text-chalk" : "text-3xl text-chalk-2",
                    )}
                  >
                    {score.runs}/{score.wickets}
                  </span>
                  <span className="text-sm text-chalk-2">{score.overs}</span>
                </span>
              ) : (
                <span className="text-sm text-chalk-2">Yet to bat</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="flex items-center justify-between gap-3 rounded-md bg-board-2/70 px-3 py-2 text-sm">
        <span className="font-semibold text-gold">{match.situation}</span>
        <span
          aria-hidden="true"
          className="text-chalk-2 transition-transform group-hover:translate-x-0.5"
        >
          →
        </span>
      </p>
    </Link>
  );
}
