import {
  ballTone,
  chaseEquation,
  formatRate,
  oversLabel,
  resultText,
  runRate,
} from "@crease/engine";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { BallChip, Numeral, TeamPlate } from "../components/board.tsx";
import { useMatchFeed } from "../lib/feed.ts";

/**
 * A broadcast scorebug for OBS / streaming software. Transparent background,
 * sized for a 1920×1080 browser source, updating live from the same SSE feed.
 * Add `?preview=1` to see it over a dark backdrop.
 */
export default function OverlayPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const preview = params.has("preview");
  const { view } = useMatchFeed(id);
  const flash = useFlash(view?.state.innings.at(-1)?.balls.at(-1));

  useLayoutEffect(() => {
    const html = document.documentElement;
    const previous = html.style.background;
    html.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      html.style.background = previous;
      document.body.style.background = "";
    };
  }, []);

  if (!view) return null;
  const { state, teams, match } = view;
  const inn = state.innings.at(-1);
  const result = resultText(state.result, view.teamNames);
  const chase = chaseEquation(state);
  const over = inn?.overs.at(-1);
  const striker = inn?.batters.find((b) => b.player === inn.striker);
  const nonStriker = inn?.batters.find((b) => b.player === inn.nonStriker);
  const bowler = inn?.bowlers.find((b) => b.player === (inn.bowler ?? over?.bowler));
  const side = inn?.battingSide ?? match.battingFirst;
  const { ballsPerOver } = match.rules;

  return (
    <div
      className="relative flex h-dvh w-full items-end p-[2.5vw] text-chalk"
      style={
        preview
          ? { background: "linear-gradient(160deg, #1d3a2c 0%, #0f1f17 60%, #0a120e 100%)" }
          : undefined
      }
    >
      <div className="flex w-full max-w-[1500px] flex-col items-start gap-2 text-[clamp(12px,1.05vw,22px)]">
        {flash ? (
          <div
            key={flash.key}
            className={`animate-rise rounded-md px-[1.4em] py-[0.3em] font-display text-[3.2em] font-black uppercase leading-none shadow-2xl ${
              flash.tone === "wicket" ? "bg-leather text-white" : "bg-gold text-ink"
            }`}
          >
            {flash.label}
          </div>
        ) : null}

        <div className="flex items-center gap-2 rounded-t-md bg-board-2 px-[0.9em] py-[0.25em] font-display text-[0.85em] font-bold uppercase tracking-[0.14em] text-chalk-2">
          {match.tournament.name}
          {match.title ? ` · ${match.title}` : ""}
        </div>

        <div className="board flex w-full items-stretch overflow-hidden rounded-tl-none">
          <div className="flex items-center gap-[0.8em] bg-board-2/70 px-[1em] py-[0.6em]">
            <TeamPlate team={teams[side]} size="lg" />
            <span className="text-[3.4em] leading-none">
              <Numeral value={inn?.runs ?? 0} />
              <span className="board-numeral text-chalk-2">/</span>
              <Numeral value={inn?.wickets ?? 0} />
            </span>
            <span className="font-display text-[1.5em] font-bold text-chalk-2">
              {oversLabel(inn?.legalBalls ?? 0, ballsPerOver)}
            </span>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-[1.6em] px-[1.2em]">
            {result ? (
              <p className="font-display text-[1.9em] font-extrabold uppercase text-gold">
                {result}
              </p>
            ) : (
              <>
                <div className="flex min-w-0 flex-col gap-[0.15em]">
                  {[striker, nonStriker].map((b, i) =>
                    b ? (
                      <p
                        key={b.player}
                        className="flex items-baseline gap-[0.5em] whitespace-nowrap"
                      >
                        <span className={i === 0 ? "font-bold" : "text-chalk-2"}>
                          {view.nameOf(b.player)}
                          {i === 0 ? <span className="text-gold">*</span> : null}
                        </span>
                        <span className="num font-display text-[1.25em] font-extrabold">
                          {b.runs}
                        </span>
                        <span className="num text-chalk-2">({b.balls})</span>
                      </p>
                    ) : null,
                  )}
                </div>
                {bowler ? (
                  <div className="flex flex-col gap-[0.15em] border-l border-board-line pl-[1.2em]">
                    <span className="text-[0.8em] uppercase tracking-widest text-chalk-2">
                      Bowling
                    </span>
                    <p className="flex items-baseline gap-[0.5em] whitespace-nowrap">
                      <span className="font-semibold">{view.nameOf(bowler.player)}</span>
                      <span className="num font-display text-[1.25em] font-extrabold">
                        {bowler.wickets}-{bowler.runs}
                      </span>
                      <span className="num text-chalk-2">
                        ({oversLabel(bowler.legalBalls, ballsPerOver)})
                      </span>
                    </p>
                  </div>
                ) : null}
                <ol className="ml-auto flex items-center gap-[0.35em]" aria-label="This over">
                  {(over && !over.complete ? over.balls : []).map((b) => (
                    <li key={b.eventIndex}>
                      <BallChip ball={b} onBoard size="md" />
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>

          <div className="flex min-w-[11em] flex-col items-end justify-center bg-board-2/70 px-[1em] py-[0.5em] text-right">
            {chase && inn?.index === 1 && !result ? (
              <>
                <span className="font-display text-[1.5em] font-extrabold uppercase leading-tight text-gold">
                  Need {chase.runsNeeded}
                </span>
                <span className="text-chalk-2">off {chase.ballsLeft} balls</span>
              </>
            ) : inn && !result ? (
              <>
                <span className="text-[0.8em] uppercase tracking-widest text-chalk-2">
                  Run rate
                </span>
                <span className="num font-display text-[1.5em] font-extrabold">
                  {formatRate(runRate(inn.runs, inn.legalBalls, ballsPerOver))}
                </span>
              </>
            ) : (
              <span className="font-display text-[1.2em] font-bold uppercase">
                {teams.home.shortName} v {teams.away.shortName}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Briefly announce boundaries and wickets, the way a broadcast graphic does. */
function useFlash(ball: Parameters<typeof ballTone>[0] | undefined) {
  const [flash, setFlash] = useState<{ key: number; label: string; tone: string } | null>(null);
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!ball) return;
    // Don't announce the ball that was already there when the overlay loaded.
    if (seen.current === null) {
      seen.current = ball.eventIndex;
      return;
    }
    if (ball.eventIndex <= seen.current) return;
    seen.current = ball.eventIndex;
    const tone = ballTone(ball);
    const label =
      tone === "wicket" ? "Wicket!" : tone === "six" ? "Six!" : tone === "four" ? "Four!" : null;
    if (!label) return;
    setFlash({ key: ball.eventIndex, label, tone });
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [ball]);
  return flash;
}
