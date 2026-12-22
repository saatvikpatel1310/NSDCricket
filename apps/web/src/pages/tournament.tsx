import {
  economy,
  type FormResult,
  formatNrr,
  formatRate,
  oversLabel,
  strikeRate,
} from "@crease/engine";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { TeamPlate } from "../components/board.tsx";
import { MatchCard } from "../components/match-card.tsx";
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Notice,
  PageLoader,
  TabPanel,
  Tabs,
} from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { cx } from "../lib/cx.ts";
import { usePageTitle } from "../lib/hooks.ts";
import type { Team, TeamBadge, TournamentDetail } from "../lib/types.ts";

type Tab = "fixtures" | "table" | "stats" | "squads";
const TABS: Tab[] = ["fixtures", "table", "stats", "squads"];

export const TEAM_SWATCHES = [
  "#1f6f4a",
  "#b3261e",
  "#1d4e89",
  "#c27c0e",
  "#6b3fa0",
  "#0f766e",
  "#9f1d5a",
  "#44403c",
];

export default function TournamentPage() {
  const { slug = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get("tab") as Tab) ? params.get("tab") : "fixtures") as Tab;
  const query = useQuery({
    queryKey: ["tournament", slug],
    queryFn: () => api.tournament(slug),
    refetchInterval: 20_000,
  });
  usePageTitle(query.data?.tournament.name);

  if (query.isPending) return <PageLoader />;
  if (query.isError) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Notice tone="error">{query.error.message}</Notice>
      </div>
    );
  }

  const data = query.data;
  const { tournament, teams, matches } = data;
  const live = matches.filter((m) => m.status === "live" || m.status === "innings-break").length;

  return (
    <>
      <section className="stripe border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-6 px-4 pb-6 pt-8 sm:px-6">
          <div>
            <Link to="/" className="eyebrow text-board hover:underline">
              Tournaments
            </Link>
            <h1 className="mt-1 font-display text-[clamp(2.4rem,6vw,4rem)] font-black uppercase leading-[0.9]">
              {tournament.name}
            </h1>
            <p className="mt-2 text-ink-2">
              {[
                tournament.season,
                tournament.venue,
                `${teams.length} teams`,
                `${matches.length} matches`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {teams.length >= 2 ? (
            <Link
              to={`/t/${slug}/new`}
              className="inline-flex h-12 items-center gap-2 rounded-md bg-board px-5 font-semibold text-chalk shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] hover:bg-board-2"
            >
              <span aria-hidden="true" className="text-xl leading-none text-gold">
                +
              </span>
              New match
            </Link>
          ) : null}
        </div>
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Tabs
            label="Tournament sections"
            value={tab}
            onChange={(id) => setParams(id === "fixtures" ? {} : { tab: id }, { replace: true })}
            className="border-b-0"
            items={[
              {
                id: "fixtures",
                label: "Fixtures",
                badge: live ? (
                  <span className="rounded-full bg-leather px-1.5 font-sans text-xs text-white">
                    {live}
                  </span>
                ) : undefined,
              },
              { id: "table", label: "Table" },
              { id: "stats", label: "Stats" },
              { id: "squads", label: "Squads" },
            ]}
          />
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <TabPanel id={tab}>
          {tab === "fixtures" ? <Fixtures data={data} slug={slug} /> : null}
          {tab === "table" ? <PointsTable data={data} /> : null}
          {tab === "stats" ? <Leaders data={data} /> : null}
          {tab === "squads" ? <Squads teams={teams} slug={slug} /> : null}
        </TabPanel>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function Fixtures({ data, slug }: { data: TournamentDetail; slug: string }) {
  const groups = [
    {
      title: "Live",
      items: data.matches.filter((m) => m.status === "live" || m.status === "innings-break"),
    },
    { title: "Upcoming", items: data.matches.filter((m) => m.status === "upcoming") },
    { title: "Results", items: data.matches.filter((m) => m.status === "complete") },
  ].filter((g) => g.items.length > 0);

  if (groups.length === 0) {
    return (
      <EmptyState
        title="No matches yet"
        action={
          data.teams.length >= 2 ? (
            <Link
              to={`/t/${slug}/new`}
              className="font-semibold text-board underline underline-offset-4"
            >
              Set up the first match
            </Link>
          ) : (
            <Link
              to="?tab=squads"
              className="font-semibold text-board underline underline-offset-4"
            >
              Add at least two teams first
            </Link>
          )
        }
      >
        Matches show up here as soon as the toss is done.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {groups.map((group) => (
        <section key={group.title} aria-labelledby={`group-${group.title}`}>
          <h2
            id={`group-${group.title}`}
            className="mb-3 font-display text-2xl font-extrabold uppercase"
          >
            {group.title}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((m) => (
              <MatchCard key={m.id} match={m} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Points table
// ---------------------------------------------------------------------------

const FORM_STYLE: Record<FormResult, string> = {
  W: "bg-board text-chalk",
  L: "bg-leather text-white",
  T: "bg-gold text-ink",
  N: "bg-paper-2 text-ink-2 ring-1 ring-inset ring-line-strong/50",
};

function PointsTable({ data }: { data: TournamentDetail }) {
  const teamById = useMemo(() => new Map(data.teams.map((t) => [t.id, t])), [data.teams]);
  if (data.teams.length === 0) {
    return (
      <EmptyState title="No teams yet">Add teams in the Squads tab to start the table.</EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="card overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">Points table</caption>
          <thead>
            <tr className="border-b border-line text-sm text-ink-2">
              <th scope="col" className="w-10 py-3 pl-4 pr-3 font-semibold">
                #
              </th>
              <th scope="col" className="w-full py-3 font-semibold sm:w-auto">
                Team
              </th>
              <Th abbr="Played" wide>
                P
              </Th>
              <Th abbr="Won">W</Th>
              <Th abbr="Lost">L</Th>
              <Th abbr="Tied or no result" wide>
                T/NR
              </Th>
              <Th abbr="Net run rate">NRR</Th>
              <Th abbr="Points">Pts</Th>
              <th scope="col" className="hidden py-3 pr-4 text-right font-semibold sm:table-cell">
                Form
              </th>
            </tr>
          </thead>
          <tbody>
            {data.standings.map((row, i) => {
              const team = teamById.get(row.teamId);
              if (!team) return null;
              return (
                <tr key={row.teamId} className="border-b border-line last:border-0">
                  <td className="num py-3 pl-4 pr-3 font-display text-xl font-extrabold text-ink-2">
                    {i + 1}
                  </td>
                  <th scope="row" className="max-w-0 py-3 pr-2 text-left sm:max-w-none">
                    <span className="flex items-center gap-3">
                      <TeamPlate team={team} size="sm" />
                      <span className="truncate font-semibold">{team.name}</span>
                    </span>
                  </th>
                  <Td wide>{row.played}</Td>
                  <Td>{row.won}</Td>
                  <Td>{row.lost}</Td>
                  <Td wide>{row.tied + row.noResult}</Td>
                  <Td className={cx(row.nrr !== null && row.nrr < 0 && "text-leather")}>
                    {formatNrr(row.nrr)}
                  </Td>
                  <Td className="font-display text-xl font-extrabold">{row.points}</Td>
                  <td className="hidden py-3 pr-4 sm:table-cell">
                    <span className="flex justify-end gap-1">
                      {row.form.slice(-5).map((f, j) => (
                        <span
                          // biome-ignore lint/suspicious/noArrayIndexKey: results are positional
                          key={j}
                          className={cx(
                            "grid size-6 place-items-center rounded-sm text-xs font-bold",
                            FORM_STYLE[f],
                          )}
                          title={{ W: "Won", L: "Lost", T: "Tied", N: "No result" }[f]}
                        >
                          {f}
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-ink-2">
        Win 2 points, tie or no result 1. Net run rate charges a side bowled out with its full quota
        of overs.
      </p>
    </div>
  );
}

/** `wide` columns only appear from the small breakpoint up, so NRR and points always fit. */
function Th({ children, abbr, wide }: { children: React.ReactNode; abbr: string; wide?: boolean }) {
  return (
    <th
      scope="col"
      className={cx("px-2 py-3 text-right font-semibold", wide && "hidden sm:table-cell")}
    >
      <abbr title={abbr} className="no-underline">
        {children}
      </abbr>
    </th>
  );
}

function Td({
  children,
  className,
  wide,
}: {
  children: React.ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <td className={cx("num px-2 py-3 text-right", wide && "hidden sm:table-cell", className)}>
      {children}
    </td>
  );
}

// ---------------------------------------------------------------------------
// Leaders
// ---------------------------------------------------------------------------

function Leaders({ data }: { data: TournamentDetail }) {
  const teamById = useMemo(() => new Map(data.teams.map((t) => [t.id, t])), [data.teams]);
  const { batting, bowling } = data.leaders;
  if (batting.length === 0) {
    return (
      <EmptyState title="No stats yet">Leaderboards fill in from the first ball bowled.</EmptyState>
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Leaderboard
        title="Most runs"
        unit="runs"
        rows={batting.map((b) => ({
          key: b.player,
          name: b.name ?? "Unknown",
          team: b.teamId ? teamById.get(b.teamId) : undefined,
          value: b.runs,
          detail: [
            `${b.balls} balls`,
            `SR ${formatRate(strikeRate(b.runs, b.balls), 1)}`,
            b.highest ? `HS ${b.highest.runs}${b.highest.notOut ? "*" : ""}` : null,
            b.sixes ? `${b.sixes}×6` : null,
          ],
        }))}
      />
      <Leaderboard
        title="Most wickets"
        unit="wkts"
        rows={bowling.map((b) => ({
          key: b.player,
          name: b.name ?? "Unknown",
          team: b.teamId ? teamById.get(b.teamId) : undefined,
          value: b.wickets,
          detail: [
            `${oversLabel(b.legalBalls)} ov`,
            `Econ ${formatRate(economy(b.runs, b.legalBalls))}`,
            b.best ? `Best ${b.best.wickets}/${b.best.runs}` : null,
          ],
        }))}
      />
    </div>
  );
}

interface LeaderRow {
  key: string;
  name: string;
  team: TeamBadge | undefined;
  value: number;
  detail: (string | null)[];
}

function Leaderboard({ title, unit, rows }: { title: string; unit: string; rows: LeaderRow[] }) {
  const [top, ...rest] = rows;
  return (
    <section aria-labelledby={`lb-${unit}`} className="card overflow-hidden">
      <h2 id={`lb-${unit}`} className="sr-only">
        {title}
      </h2>
      {top ? (
        <div className="board m-2 flex items-center gap-4 p-5">
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-gold">{title}</p>
            <p className="mt-1 truncate font-display text-3xl font-extrabold uppercase text-chalk">
              {top.name}
            </p>
            <p className="mt-1 flex items-center gap-2 text-sm text-chalk-2">
              {top.team ? <TeamPlate team={top.team} size="sm" /> : null}
              {top.detail.filter(Boolean).join(" · ")}
            </p>
          </div>
          <p className="text-right">
            <span className="board-numeral block text-6xl text-chalk">{top.value}</span>
            <span className="eyebrow text-chalk-2">{unit}</span>
          </p>
        </div>
      ) : null}
      <ol className="divide-y divide-line">
        {rest.map((row, i) => (
          <li key={row.key} className="flex items-center gap-3 px-4 py-3">
            <span className="num w-6 font-display text-lg font-extrabold text-ink-2">{i + 2}</span>
            {row.team ? <TeamPlate team={row.team} size="sm" /> : null}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{row.name}</span>
              <span className="block truncate text-sm text-ink-2">
                {row.detail.filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="num font-display text-2xl font-extrabold">{row.value}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Squads
// ---------------------------------------------------------------------------

function Squads({ teams, slug }: { teams: Team[]; slug: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">
          {teams.length === 0
            ? "Add the teams taking part. You can add more players at any time, even mid-match."
            : `${teams.length} teams · ${teams.reduce((n, t) => n + t.players.length, 0)} players`}
        </p>
        <Button onClick={() => setAdding(true)}>Add team</Button>
      </div>
      {teams.length === 0 ? (
        <EmptyState
          title="No teams yet"
          action={<Button onClick={() => setAdding(true)}>Add the first team</Button>}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((team) => (
            <SquadCard key={team.id} team={team} slug={slug} />
          ))}
        </div>
      )}
      <AddTeamDialog
        open={adding}
        onClose={() => setAdding(false)}
        slug={slug}
        taken={teams.map((t) => t.color)}
      />
    </div>
  );
}

function SquadCard({ team, slug }: { team: Team; slug: string }) {
  const [name, setName] = useState("");
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: () => api.addPlayer(team.id, name.trim()),
    onSuccess: () => {
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["tournament", slug] });
    },
  });
  return (
    <section className="card flex flex-col overflow-hidden" aria-label={team.name}>
      <header
        className="flex items-center gap-3 border-b border-line p-4"
        style={{ boxShadow: `inset 4px 0 0 ${team.color}` }}
      >
        <TeamPlate team={team} />
        <h3 className="min-w-0 flex-1 truncate font-display text-2xl font-extrabold uppercase">
          {team.name}
        </h3>
        <span className="num text-sm text-ink-2">{team.players.length}</span>
      </header>
      <ol className="grid flex-1 grid-cols-1 gap-x-4 px-4 py-3 text-[0.95rem] min-[420px]:grid-cols-2">
        {team.players.map((p, i) => (
          <li key={p.id} className="flex gap-2 py-1">
            <span className="num w-5 text-right text-ink-2">{i + 1}</span>
            <span className="truncate">{p.name}</span>
          </li>
        ))}
      </ol>
      <form
        className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) add.mutate();
        }}
      >
        <label className="sr-only" htmlFor={`add-${team.id}`}>
          Add a player to {team.name}
        </label>
        <input
          id={`add-${team.id}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Add player"
          maxLength={60}
          className="h-10 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-3 focus-visible:border-board"
        />
        <Button
          size="sm"
          type="submit"
          variant="outline"
          className="h-10"
          busy={add.isPending}
          disabled={!name.trim()}
        >
          Add
        </Button>
      </form>
      {add.isError ? <p className="px-4 pb-3 text-sm text-leather">{add.error.message}</p> : null}
    </section>
  );
}

function AddTeamDialog({
  open,
  onClose,
  slug,
  taken,
}: {
  open: boolean;
  onClose: () => void;
  slug: string;
  taken: string[];
}) {
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [players, setPlayers] = useState("");
  const queryClient = useQueryClient();
  const chosen = color ?? TEAM_SWATCHES.find((c) => !taken.includes(c)) ?? TEAM_SWATCHES[0]!;

  const create = useMutation({
    mutationFn: () =>
      api.createTeam(slug, {
        name: name.trim(),
        shortName: shortName.trim() || undefined,
        color: chosen,
        players: players
          .split(/\n|,/)
          .map((p) => p.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tournament", slug] });
      setName("");
      setShortName("");
      setPlayers("");
      setColor(null);
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) create.mutate();
  };

  const count = players.split(/\n|,/).filter((p) => p.trim()).length;

  return (
    <Dialog open={open} onClose={onClose} title="Add team">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field
            label="Team name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={60}
            autoFocus
          />
          <Field
            label="Short"
            value={shortName}
            onChange={(e) => setShortName(e.target.value.toUpperCase())}
            maxLength={4}
            placeholder="AUTO"
          />
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {TEAM_SWATCHES.map((c) => (
              <label key={c} className="cursor-pointer">
                <input
                  type="radio"
                  name="team-color"
                  value={c}
                  checked={chosen === c}
                  onChange={() => setColor(c)}
                  className="peer sr-only"
                />
                <span
                  className="block size-9 rounded-md ring-offset-2 ring-offset-card peer-checked:ring-3 peer-checked:ring-ink peer-focus-visible:outline-3 peer-focus-visible:outline-gold"
                  style={{ backgroundColor: c }}
                />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="squad" className="text-sm font-semibold">
            Players <span className="font-normal text-ink-2">(one per line, optional)</span>
          </label>
          <textarea
            id="squad"
            rows={6}
            value={players}
            onChange={(e) => setPlayers(e.target.value)}
            className="rounded-md border border-line-strong bg-card px-3 py-2 focus-visible:border-board"
            placeholder={"Aarav Sharma\nKabir Rao\n…"}
          />
          <p className="text-sm text-ink-2">
            {count ? `${count} players` : "You can add players later."}
          </p>
        </div>
        {create.isError ? <Notice tone="error">{create.error.message}</Notice> : null}
        <div className="flex justify-end gap-2">
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={create.isPending} disabled={!name.trim()}>
            Add team
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
