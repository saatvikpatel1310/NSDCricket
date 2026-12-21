import {
  dismissalText,
  economy,
  formatRate,
  type InningsState,
  inningsCommentary,
  oversLabel,
  strikeRate,
} from "@crease/engine";
import { cx } from "../lib/cx.ts";
import type { FeedView } from "../lib/feed.ts";
import { TeamPlate } from "./board.tsx";

/** Full batting and bowling card for one innings. */
export function InningsCard({ view, inn }: { view: FeedView; inn: InningsState }) {
  const { rules } = view.match;
  const team = view.teams[inn.battingSide];
  const bowlingTeam = view.teams[inn.bowlingSide];
  const batted = new Set(inn.batters.map((b) => b.player));
  const yetToBat = team.players
    .filter((p) => !batted.has(p.id))
    .slice(0, rules.playersPerSide - batted.size);
  const extras = inn.extras;

  return (
    <article className="flex flex-col gap-6" aria-label={`${team.name} innings`}>
      <header className="flex flex-wrap items-center gap-3">
        <TeamPlate team={team} />
        <h3 className="flex-1 font-display text-2xl font-extrabold uppercase">
          {team.name} innings
        </h3>
        <p className="num font-display text-3xl font-extrabold">
          {inn.runs}/{inn.wickets}
          <span className="ml-2 font-sans text-base font-semibold text-ink-2">
            ({oversLabel(inn.legalBalls, rules.ballsPerOver)} ov)
          </span>
        </p>
      </header>

      <div className="card overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">Batting, {team.name}</caption>
          <thead>
            <tr className="border-b border-line text-sm text-ink-2">
              <th scope="col" className="py-2.5 pl-4 font-semibold">
                Batter
              </th>
              <NumTh>R</NumTh>
              <NumTh>B</NumTh>
              <NumTh wide>4s</NumTh>
              <NumTh wide>6s</NumTh>
              <NumTh className="pr-4">SR</NumTh>
            </tr>
          </thead>
          <tbody>
            {inn.batters.map((b) => {
              const atCrease = b.status === "batting" && !inn.complete;
              return (
                <tr
                  key={b.player}
                  className={cx("border-b border-line", atCrease && "bg-gold-soft/40")}
                >
                  <th scope="row" className="py-2.5 pl-4 text-left font-normal">
                    <span className="block font-semibold">
                      {view.nameOf(b.player)}
                      {atCrease && inn.striker === b.player ? (
                        <span className="text-gold-2"> *</span>
                      ) : null}
                    </span>
                    <span className="block text-sm text-ink-2">
                      {b.status === "retired"
                        ? "retired hurt"
                        : b.status === "batting"
                          ? atCrease
                            ? "batting"
                            : "not out"
                          : dismissalText(b.dismissal, view.nameOf)}
                    </span>
                  </th>
                  <NumTd strong>{b.runs}</NumTd>
                  <NumTd>{b.balls}</NumTd>
                  <NumTd wide>{b.fours}</NumTd>
                  <NumTd wide>{b.sixes}</NumTd>
                  <NumTd className="pr-4">{formatRate(strikeRate(b.runs, b.balls), 1)}</NumTd>
                </tr>
              );
            })}
            <tr className="border-b border-line">
              <th scope="row" className="py-2.5 pl-4 text-left font-normal">
                <span className="font-semibold">Extras</span>
                <span className="ml-2 text-sm text-ink-2">
                  (b {extras.byes}, lb {extras.legbyes}, w {extras.wides}, nb {extras.noballs})
                </span>
              </th>
              <NumTd strong>{extras.total}</NumTd>
              <td colSpan={4} className="hidden sm:table-cell" />
            </tr>
            <tr>
              <th scope="row" className="py-3 pl-4 text-left">
                <span className="font-display text-xl font-extrabold uppercase">Total</span>
                <span className="ml-2 text-sm text-ink-2">
                  {inn.wickets} wkts, {oversLabel(inn.legalBalls, rules.ballsPerOver)} ov · RR{" "}
                  {formatRate((inn.runs / Math.max(1, inn.legalBalls)) * rules.ballsPerOver)}
                </span>
              </th>
              <NumTd strong className="font-display text-xl">
                {inn.runs}
              </NumTd>
              <td colSpan={4} className="hidden sm:table-cell" />
            </tr>
          </tbody>
        </table>
      </div>

      {yetToBat.length > 0 ? (
        <p className="text-sm text-ink-2">
          <span className="font-semibold text-ink">
            {inn.complete ? "Did not bat: " : "Yet to bat: "}
          </span>
          {yetToBat.map((p) => p.name).join(", ")}
        </p>
      ) : null}

      {inn.fallOfWickets.length > 0 ? (
        <div>
          <h4 className="eyebrow mb-2 text-ink-2">Fall of wickets</h4>
          <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {inn.fallOfWickets.map((f) => (
              <li key={f.wicket}>
                <span className="num font-semibold">
                  {f.runs}-{f.wicket}
                </span>{" "}
                <span className="text-ink-2">
                  ({view.nameOf(f.player)}, {oversLabel(f.legalBalls, rules.ballsPerOver)})
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="card overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">Bowling, {bowlingTeam.name}</caption>
          <thead>
            <tr className="border-b border-line text-sm text-ink-2">
              <th scope="col" className="py-2.5 pl-4 font-semibold">
                Bowler
                <span className="ml-2 inline-flex align-middle">
                  <TeamPlate team={bowlingTeam} size="sm" />
                </span>
              </th>
              <NumTh>O</NumTh>
              <NumTh wide>M</NumTh>
              <NumTh>R</NumTh>
              <NumTh>W</NumTh>
              <NumTh>Econ</NumTh>
              <NumTh wide className="pr-4">
                Ext
              </NumTh>
            </tr>
          </thead>
          <tbody>
            {inn.bowlers.map((b) => (
              <tr key={b.player} className="border-b border-line last:border-0">
                <th scope="row" className="py-2.5 pl-4 text-left font-semibold">
                  {view.nameOf(b.player)}
                  {inn.bowler === b.player ? <span className="text-gold-2"> *</span> : null}
                </th>
                <NumTd>{oversLabel(b.legalBalls, rules.ballsPerOver)}</NumTd>
                <NumTd wide>{b.maidens}</NumTd>
                <NumTd>{b.runs}</NumTd>
                <NumTd strong>{b.wickets}</NumTd>
                <NumTd>{formatRate(economy(b.runs, b.legalBalls, rules.ballsPerOver))}</NumTd>
                <NumTd wide className="pr-4 text-ink-2">
                  {b.wides || b.noballs ? `${b.wides}w ${b.noballs}nb` : "-"}
                </NumTd>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

/** `wide` columns are hidden on phones so the essential numbers never scroll away. */
function NumTh({
  children,
  className,
  wide,
}: {
  children: React.ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <th
      scope="col"
      className={cx(
        "px-2 py-2.5 text-right font-semibold",
        wide && "hidden sm:table-cell",
        className,
      )}
    >
      {children}
    </th>
  );
}

function NumTd({
  children,
  strong,
  className,
  wide,
}: {
  children: React.ReactNode;
  strong?: boolean;
  className?: string;
  wide?: boolean;
}) {
  return (
    <td
      className={cx(
        "num px-2 py-2.5 text-right",
        strong && "font-bold",
        wide && "hidden sm:table-cell",
        className,
      )}
    >
      {children}
    </td>
  );
}

const TONE: Record<string, string> = {
  wicket: "bg-leather text-white",
  six: "bg-gold text-ink",
  four: "bg-gold-soft text-ink ring-1 ring-inset ring-gold",
  extra: "bg-paper-2 text-ink-2",
  plain: "bg-paper-2 text-ink",
  over: "bg-board text-chalk",
};

/** Ball-by-ball commentary, newest first, across both innings. */
export function Commentary({ view, limit }: { view: FeedView; limit?: number }) {
  const blocks = [...view.state.innings].reverse().map((inn) => ({
    inn,
    lines: inningsCommentary(inn, view.nameOf),
  }));
  let remaining = limit ?? Number.POSITIVE_INFINITY;

  if (blocks.every((b) => b.lines.length === 0)) {
    return <p className="text-ink-2">Commentary starts with the first ball.</p>;
  }

  return (
    <div className="flex flex-col gap-6">
      {blocks.map(({ inn, lines }) => {
        const shown = lines.slice(0, Math.max(0, remaining));
        remaining -= shown.length;
        if (shown.length === 0) return null;
        return (
          <section
            key={inn.index}
            aria-label={`${view.teamNames[inn.battingSide]} innings commentary`}
          >
            {view.state.innings.length > 1 ? (
              <h3 className="eyebrow mb-3 text-ink-2">{view.teamNames[inn.battingSide]} innings</h3>
            ) : null}
            <ol className="flex flex-col">
              {shown.map((line) => (
                <li
                  key={line.key}
                  className={cx(
                    "flex gap-3 border-b border-line py-3 last:border-0",
                    line.tone === "over" && "border-b-0 py-2",
                  )}
                >
                  <span
                    className={cx(
                      "num grid h-7 min-w-12 shrink-0 place-items-center rounded-sm px-1.5 font-display text-sm font-bold",
                      TONE[line.tone],
                    )}
                  >
                    {line.label}
                  </span>
                  <p
                    className={cx(
                      "pt-0.5",
                      line.tone === "over" && "text-sm font-semibold text-ink-2",
                    )}
                  >
                    {line.headline ? (
                      <strong
                        className={cx(
                          "mr-2 font-display text-lg uppercase",
                          line.tone === "wicket" && "text-leather",
                          (line.tone === "six" || line.tone === "four") && "text-gold-2",
                        )}
                      >
                        {line.headline}
                      </strong>
                    ) : null}
                    {line.text}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
