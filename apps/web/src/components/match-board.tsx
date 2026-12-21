import {
  chaseEquation,
  currentOver,
  formatRate,
  oversLabel,
  projectedScore,
  resultText,
  runRate,
  type Side,
} from "@crease/engine";
import { cx } from "../lib/cx.ts";
import type { FeedView } from "../lib/feed.ts";
import { Numeral, OverStrip, TeamPlate } from "./board.tsx";
import { LiveDot } from "./ui.tsx";

export function tossText(view: FeedView): string | null {
  const { toss } = view.match;
  if (!toss) return null;
  const winner = view.teamNames[toss.winner];
  const call = toss.call ? ` (called ${toss.call})` : "";
  return `${winner} won the toss${call} and chose to ${toss.decision}`;
}

/** The hero scoreboard on the match centre. */
export function MatchBoard({ view }: { view: FeedView }) {
  const { state, teams, match } = view;
  const { rules } = match;
  const inn = state.innings.at(-1) ?? null;
  const battingSide: Side = inn?.battingSide ?? match.battingFirst;
  const otherSide: Side = battingSide === "home" ? "away" : "home";
  const otherInnings = state.innings.find((i) => i.battingSide === otherSide) ?? null;
  const chase = chaseEquation(state);
  const over = inn ? currentOver(inn) : null;
  const showOver = over && !over.complete ? over : null;

  return (
    <section aria-label="Scoreboard" className="board overflow-hidden">
      <div className="grid lg:grid-cols-[1fr_22rem]">
        {/* --- Score ------------------------------------------------------- */}
        <div className="flex flex-col gap-5 p-5 sm:p-7">
          <StatusLine view={view} />

          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <TeamPlate team={teams[battingSide]} size="lg" />
              <h2 className="min-w-0 flex-1 truncate font-display text-3xl font-extrabold uppercase sm:text-4xl">
                {teams[battingSide].name}
              </h2>
            </div>
            {inn ? (
              <p className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1" aria-live="polite">
                <span className="text-[clamp(4.5rem,16vw,7.5rem)] leading-none text-chalk">
                  <Numeral value={inn.runs} />
                  <span className="board-numeral text-chalk-2">/</span>
                  <Numeral value={inn.wickets} />
                </span>
                <span className="pb-2 font-display text-2xl font-bold text-chalk-2 sm:pb-3">
                  <Numeral value={oversLabel(inn.legalBalls, rules.ballsPerOver)} />
                  <span className="text-lg"> / {rules.oversPerInnings} ov</span>
                </span>
              </p>
            ) : (
              <p className="mt-3 font-display text-4xl font-bold text-chalk-2">Yet to bat</p>
            )}
          </div>

          <div className="flex items-center gap-3 border-t border-board-line pt-4">
            <TeamPlate team={teams[otherSide]} size="sm" />
            <span className="min-w-0 flex-1 truncate font-semibold text-chalk-2">
              {teams[otherSide].name}
            </span>
            {otherInnings ? (
              <span className="num font-display text-2xl font-bold text-chalk">
                {otherInnings.runs}/{otherInnings.wickets}
                <span className="ml-2 text-base font-semibold text-chalk-2">
                  ({oversLabel(otherInnings.legalBalls, rules.ballsPerOver)})
                </span>
              </span>
            ) : (
              <span className="text-sm text-chalk-2">Yet to bat</span>
            )}
          </div>

          <Equation view={view} chase={chase} />
        </div>

        {/* --- At the crease ---------------------------------------------- */}
        <div className="flex flex-col gap-4 border-t border-board-line bg-board-2/55 p-5 sm:p-6 lg:border-l lg:border-t-0">
          {inn && !inn.complete ? (
            <>
              <div>
                <h3 className="eyebrow mb-2 text-chalk-2">At the crease</h3>
                <ul className="flex flex-col gap-1.5">
                  {[inn.striker, inn.nonStriker].map((id, i) => {
                    const card = inn.batters.find((b) => b.player === id);
                    return (
                      <li key={id ?? `empty-${i}`} className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate font-semibold">
                          {id ? view.nameOf(id) : <span className="text-chalk-2">New batter</span>}
                          {i === 0 && id ? (
                            <span className="ml-1 text-gold" title="On strike">
                              *
                            </span>
                          ) : null}
                        </span>
                        {card ? (
                          <span className="num">
                            <span className="font-display text-xl font-extrabold">{card.runs}</span>
                            <span className="text-sm text-chalk-2"> ({card.balls})</span>
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
              <BowlerLine view={view} />
              <div>
                <h3 className="eyebrow mb-2 text-chalk-2">
                  {showOver ? `Over ${showOver.number + 1}` : "Next over"}
                </h3>
                <OverStrip
                  balls={showOver?.balls ?? []}
                  ballsPerOver={rules.ballsPerOver}
                  onBoard
                  size="md"
                />
              </div>
              <Partnership view={view} />
            </>
          ) : (
            <Summary view={view} />
          )}
        </div>
      </div>
    </section>
  );
}

function StatusLine({ view }: { view: FeedView }) {
  const { state, connection } = view;
  const label =
    state.status === "live"
      ? "Live"
      : state.status === "innings-break"
        ? "Innings break"
        : state.status === "complete"
          ? "Result"
          : "Toss done";
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-2 eyebrow text-chalk">
        {state.status === "live" || state.status === "innings-break" ? <LiveDot /> : null}
        {label}
      </span>
      <span
        className={cx(
          "inline-flex items-center gap-1.5 text-xs",
          connection === "live" ? "text-chalk-2" : "text-gold",
        )}
        role="status"
      >
        <span
          aria-hidden="true"
          className={cx(
            "size-1.5 rounded-full",
            connection === "live" ? "bg-[#6fcf97]" : "bg-gold",
          )}
        />
        {connection === "live"
          ? "Connected"
          : connection === "connecting"
            ? "Connecting"
            : "Reconnecting"}
      </span>
    </div>
  );
}

function Equation({ view, chase }: { view: FeedView; chase: ReturnType<typeof chaseEquation> }) {
  const { state, match } = view;
  const { rules } = match;
  const inn = state.innings.at(-1);
  const result = resultText(state.result, view.teamNames);

  if (result) {
    return (
      <p className="rounded-md bg-gold px-4 py-3 font-display text-2xl font-extrabold uppercase text-ink">
        {result}
      </p>
    );
  }
  if (!inn) {
    return (
      <p className="rounded-md bg-board-2/70 px-4 py-3 text-chalk">
        {tossText(view) ?? "Waiting for the toss"}
      </p>
    );
  }
  if (state.status === "innings-break") {
    return (
      <p className="rounded-md bg-board-2/70 px-4 py-3 font-semibold text-gold">
        {view.teamNames[inn.bowlingSide]} need {inn.runs + 1} to win from {rules.oversPerInnings}{" "}
        overs
      </p>
    );
  }

  const crr = formatRate(runRate(inn.runs, inn.legalBalls, rules.ballsPerOver));
  const items: [string, string][] = [["CRR", crr]];
  if (chase) {
    items.push(["Target", String(chase.target)], ["RRR", formatRate(chase.requiredRate)]);
  } else {
    const projected = projectedScore(inn, rules);
    if (projected !== null) items.push(["Projected", String(projected)]);
  }
  if (inn.freeHitNext) items.push(["Next ball", "FREE HIT"]);

  return (
    <div className="flex flex-col gap-3">
      {chase ? (
        <p
          className="font-display text-2xl font-bold uppercase text-gold sm:text-3xl"
          aria-live="polite"
        >
          Need {chase.runsNeeded} off {chase.ballsLeft} {chase.ballsLeft === 1 ? "ball" : "balls"}
        </p>
      ) : null}
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {items.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="eyebrow text-chalk-2">{label}</dt>
            <dd
              className={cx(
                "num font-display text-xl font-bold",
                value === "FREE HIT" ? "text-gold" : "text-chalk",
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function BowlerLine({ view }: { view: FeedView }) {
  const inn = view.state.innings.at(-1);
  if (!inn) return null;
  const bowlerId = inn.bowler ?? inn.overs.at(-1)?.bowler ?? null;
  const card = inn.bowlers.find((b) => b.player === bowlerId);
  if (!card) return null;
  const { ballsPerOver } = view.match.rules;
  return (
    <div>
      <h3 className="eyebrow mb-2 text-chalk-2">{inn.bowler ? "Bowling" : "Last over"}</h3>
      <p className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{view.nameOf(card.player)}</span>
        <span className="num font-display text-xl font-extrabold">
          {card.wickets}-{card.runs}
        </span>
        <span className="num text-sm text-chalk-2">
          ({oversLabel(card.legalBalls, ballsPerOver)})
        </span>
      </p>
    </div>
  );
}

function Partnership({ view }: { view: FeedView }) {
  const inn = view.state.innings.at(-1);
  const p = inn?.partnerships.at(-1);
  if (!p?.active) return null;
  return (
    <p className="mt-auto flex items-baseline justify-between gap-2 border-t border-board-line pt-3 text-sm text-chalk-2">
      <span>Partnership</span>
      <span className="num">
        <span className="font-display text-lg font-bold text-chalk">{p.runs}</span> ({p.balls})
      </span>
    </p>
  );
}

/** Shown in the side panel when nobody is at the crease: top performers. */
function Summary({ view }: { view: FeedView }) {
  const { state } = view;
  const batters = state.innings
    .flatMap((inn) => inn.batters)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
    .slice(0, 3);
  const bowlers = state.innings
    .flatMap((inn) => inn.bowlers)
    .filter((b) => b.legalBalls > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
    .slice(0, 3);
  if (batters.length === 0) {
    return (
      <div className="flex h-full flex-col justify-center gap-2 text-chalk-2">
        <h3 className="eyebrow text-chalk">Before the first ball</h3>
        <p>{tossText(view) ?? "The toss has not been recorded."}</p>
        <p>
          {view.match.rules.oversPerInnings} overs a side · {view.match.rules.playersPerSide}{" "}
          players
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="eyebrow mb-2 text-chalk-2">Top bat</h3>
        <ul className="flex flex-col gap-1.5">
          {batters.map((b) => (
            <li key={b.player} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-semibold">{view.nameOf(b.player)}</span>
              <span className="num">
                <span className="font-display text-xl font-extrabold">
                  {b.runs}
                  {b.status !== "out" ? "*" : ""}
                </span>
                <span className="text-sm text-chalk-2"> ({b.balls})</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="eyebrow mb-2 text-chalk-2">Top ball</h3>
        <ul className="flex flex-col gap-1.5">
          {bowlers.map((b) => (
            <li key={b.player} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-semibold">{view.nameOf(b.player)}</span>
              <span className="num font-display text-xl font-extrabold">
                {b.wickets}-{b.runs}
              </span>
              <span className="num text-sm text-chalk-2">
                ({oversLabel(b.legalBalls, view.match.rules.ballsPerOver)})
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
