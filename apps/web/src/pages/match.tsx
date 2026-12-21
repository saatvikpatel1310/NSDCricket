import { oversLabel } from "@crease/engine";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { ManhattanChart, OversTable, WormChart } from "../components/charts.tsx";
import { MatchBoard, tossText } from "../components/match-board.tsx";
import { Commentary, InningsCard } from "../components/scorecard.tsx";
import { Button, EmptyState, Notice, PageLoader, TabPanel, Tabs } from "../components/ui.tsx";
import { cx } from "../lib/cx.ts";
import { type FeedView, useMatchFeed } from "../lib/feed.ts";
import { copyText, usePageTitle } from "../lib/hooks.ts";
import { scorerKeys } from "../lib/storage.ts";

type Tab = "live" | "scorecard" | "charts" | "info";

export default function MatchPage() {
  const { id = "" } = useParams();
  const { view, error } = useMatchFeed(id);
  const [tab, setTab] = useState<Tab>("live");
  usePageTitle(view ? titleFor(view) : null);

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Notice tone="error">
          {error.status === 404 ? "This match does not exist." : error.message}
        </Notice>
      </div>
    );
  }
  if (!view) return <PageLoader label="Fetching the scorecard" />;

  const { match, teams } = view;
  const canScore = scorerKeys.get(id) !== null;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link to={`/t/${match.tournament.slug}`} className="eyebrow text-board hover:underline">
            {match.tournament.name}
          </Link>
          <h1 className="font-display text-[clamp(2rem,5vw,3rem)] font-black uppercase leading-none">
            {teams.home.name} <span className="text-ink-2">v</span> {teams.away.name}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            {[
              match.title,
              `${match.rules.oversPerInnings} overs`,
              `${match.rules.playersPerSide} a side`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ShareButton />
          {canScore && match.status !== "complete" ? (
            <Link
              to={`/m/${id}/score`}
              className="inline-flex h-11 items-center gap-2 rounded-md bg-leather px-4 font-semibold text-white hover:bg-leather-2"
            >
              Open scorer
            </Link>
          ) : null}
        </div>
      </header>

      <MatchBoard view={view} />

      <Tabs<Tab>
        label="Match sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "live", label: "Commentary" },
          { id: "scorecard", label: "Scorecard" },
          { id: "charts", label: "Charts" },
          { id: "info", label: "Info" },
        ]}
      />
      <TabPanel id={tab}>
        {tab === "live" ? <LiveTab view={view} /> : null}
        {tab === "scorecard" ? <ScorecardTab view={view} /> : null}
        {tab === "charts" ? <ChartsTab view={view} /> : null}
        {tab === "info" ? <InfoTab view={view} matchId={id} canScore={canScore} /> : null}
      </TabPanel>
    </div>
  );
}

function titleFor(view: FeedView): string {
  const parts = (["home", "away"] as const).map((side) => {
    const inn = view.state.innings.find((i) => i.battingSide === side);
    return `${view.teams[side].shortName}${inn ? ` ${inn.runs}/${inn.wickets}` : ""}`;
  });
  return parts.join(" v ");
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      onClick={async () => {
        const url = window.location.href.split("#")[0]!;
        if (navigator.share) {
          try {
            await navigator.share({ title: document.title, url });
            return;
          } catch {
            // Cancelled: fall back to copying.
          }
        }
        if (await copyText(url)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }
      }}
    >
      {copied ? "Link copied" : "Share"}
    </Button>
  );
}

function LiveTab({ view }: { view: FeedView }) {
  const [showAll, setShowAll] = useState(false);
  const inn = view.state.innings.at(-1);
  const recent = inn ? inn.overs.slice(-6).reverse() : [];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <section aria-label="Commentary" className="min-w-0">
        <Commentary view={view} limit={showAll ? undefined : 40} />
        {!showAll &&
        view.state.innings.reduce((n, i) => n + i.balls.length + i.overs.length, 0) > 40 ? (
          <Button variant="outline" className="mt-4" onClick={() => setShowAll(true)}>
            Show full commentary
          </Button>
        ) : null}
      </section>
      <aside className="flex flex-col gap-6">
        {inn && recent.length > 0 ? (
          <section className="card p-4" aria-labelledby="recent-overs">
            <h2 id="recent-overs" className="eyebrow mb-3 text-ink-2">
              Recent overs
            </h2>
            <ol className="flex flex-col gap-2">
              {recent.map((o) => (
                <li key={o.number} className="flex items-center gap-3">
                  <span className="num w-8 font-display text-lg font-extrabold text-ink-2">
                    {o.number + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm">{view.nameOf(o.bowler)}</span>
                  <span className="num font-semibold">
                    {o.runs}
                    {o.wickets ? <span className="text-leather"> · {o.wickets}w</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {inn && inn.partnerships.length > 0 ? (
          <section className="card p-4" aria-labelledby="partnerships">
            <h2 id="partnerships" className="eyebrow mb-3 text-ink-2">
              Partnerships · {view.teamNames[inn.battingSide]}
            </h2>
            <ol className="flex flex-col gap-3">
              {inn.partnerships.map((p, i) => {
                const share = p.runs > 0 ? (p.contributions[0] / p.runs) * 100 : 50;
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: partnerships are ordered by wicket
                  <li key={i}>
                    <div className="mb-1 flex justify-between gap-2 text-sm">
                      <span className="truncate">
                        {view.nameOf(p.batters[0])} &amp; {view.nameOf(p.batters[1])}
                      </span>
                      <span className="num shrink-0 font-semibold">
                        {p.runs} ({p.balls})
                      </span>
                    </div>
                    <div
                      className="flex h-1.5 gap-0.5 overflow-hidden rounded-full"
                      aria-hidden="true"
                    >
                      <span className="rounded-full bg-board" style={{ width: `${share}%` }} />
                      <span className="flex-1 rounded-full bg-gold" />
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function ScorecardTab({ view }: { view: FeedView }) {
  const innings = view.state.innings;
  const [selected, setSelected] = useState(innings.length - 1);
  if (innings.length === 0) {
    return (
      <EmptyState title="No scorecard yet">
        The scorecard appears once the openers walk out.
      </EmptyState>
    );
  }
  const inn = innings[Math.min(selected, innings.length - 1)]!;
  return (
    <div className="flex flex-col gap-5">
      {innings.length > 1 ? (
        <fieldset className="inline-flex self-start rounded-md border border-line-strong p-1">
          <legend className="sr-only">Innings</legend>
          {innings.map((i) => (
            <button
              key={i.index}
              type="button"
              aria-pressed={i.index === inn.index}
              onClick={() => setSelected(i.index)}
              className={cx(
                "rounded-sm px-3 py-1.5 text-sm font-semibold",
                i.index === inn.index ? "bg-board text-chalk" : "text-ink-2 hover:text-ink",
              )}
            >
              {view.teams[i.battingSide].shortName} {i.runs}/{i.wickets}
            </button>
          ))}
        </fieldset>
      ) : null}
      <InningsCard view={view} inn={inn} />
    </div>
  );
}

function ChartsTab({ view }: { view: FeedView }) {
  if (!view.state.innings.some((i) => i.balls.length > 0)) {
    return (
      <EmptyState title="Nothing to plot yet">
        Charts draw themselves from the first over.
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="worm-title">
          <h2 id="worm-title" className="mb-1 font-display text-2xl font-extrabold uppercase">
            Worm
          </h2>
          <p className="mb-3 text-sm text-ink-2">
            Runs piled up over by over. Red dots are wickets.
          </p>
          <WormChart view={view} />
        </section>
        <section className="card min-w-0 p-4 sm:p-5" aria-labelledby="manhattan-title">
          <h2 id="manhattan-title" className="mb-1 font-display text-2xl font-extrabold uppercase">
            Manhattan
          </h2>
          <p className="mb-3 text-sm text-ink-2">
            Runs in each over. Hover or tap an over for the detail.
          </p>
          <ManhattanChart view={view} />
        </section>
      </div>
      <OversTable view={view} />
    </div>
  );
}

function InfoTab({
  view,
  matchId,
  canScore,
}: {
  view: FeedView;
  matchId: string;
  canScore: boolean;
}) {
  const { match } = view;
  const { rules } = match;
  const [copied, setCopied] = useState<string | null>(null);
  const origin = window.location.origin;
  const overlay = `${origin}/m/${matchId}/overlay`;
  const handover = canScore ? `${origin}/m/${matchId}/score#key=${scorerKeys.get(matchId)}` : null;

  const copy = async (label: string, text: string) => {
    if (await copyText(text)) {
      setCopied(label);
      setTimeout(() => setCopied(null), 1800);
    }
  };

  const rows: [string, string][] = [
    ["Toss", tossText(view) ?? "Not recorded"],
    ["Format", `${rules.oversPerInnings} overs a side, ${rules.playersPerSide} players`],
    ["Bowler limit", rules.maxOversPerBowler ? `${rules.maxOversPerBowler} overs each` : "None"],
    [
      "Extras",
      `Wide ${rules.wideRuns}, no-ball ${rules.noBallRuns}${rules.freeHit ? " + free hit" : ""}`,
    ],
    ["Balls per over", String(rules.ballsPerOver)],
    ["Ball-by-ball log", `${view.events.length} events`],
  ];
  const totalBalls = view.state.innings.reduce((n, i) => n + i.legalBalls, 0);
  if (totalBalls)
    rows.push(["Bowled so far", `${oversLabel(totalBalls, rules.ballsPerOver)} overs`]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <dl className="card divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-4 px-4 py-3">
            <dt className="w-36 shrink-0 font-semibold">{k}</dt>
            <dd className="text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-4">
        <section className="card p-4" aria-labelledby="overlay-title">
          <h2 id="overlay-title" className="font-display text-xl font-extrabold uppercase">
            Livestream overlay
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Add this as a browser source in OBS (1920 × 1080). It has a transparent background and
            updates live.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => copy("overlay", overlay)}>
              {copied === "overlay" ? "Copied" : "Copy overlay URL"}
            </Button>
            <a
              href={`/m/${matchId}/overlay?preview=1`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-board hover:bg-paper-2"
            >
              Preview
            </a>
          </div>
        </section>
        {handover ? (
          <section className="card border-leather/40 p-4" aria-labelledby="handover-title">
            <h2 id="handover-title" className="font-display text-xl font-extrabold uppercase">
              Hand over scoring
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              This device holds the scorer key. Send this link to the next scorer and they can carry
              on from the next ball. Anyone with it can score, so share it privately.
            </p>
            <Button
              className="mt-3"
              variant="danger"
              size="sm"
              onClick={() => copy("handover", handover)}
            >
              {copied === "handover" ? "Copied" : "Copy scorer link"}
            </Button>
          </section>
        ) : null}
      </div>
    </div>
  );
}
