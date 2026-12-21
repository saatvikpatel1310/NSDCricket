import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { FeaturedBoard, MatchCard } from "../components/match-card.tsx";
import { Button, EmptyState, Field, LiveDot, Notice, PageLoader } from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { usePageTitle } from "../lib/hooks.ts";

export default function HomePage() {
  usePageTitle(null);
  const tournaments = useQuery({ queryKey: ["tournaments"], queryFn: api.tournaments });
  const live = useQuery({ queryKey: ["live"], queryFn: api.live, refetchInterval: 15_000 });
  const liveMatches = live.data?.matches ?? [];
  const [featured, ...otherLive] = liveMatches;

  return (
    <>
      <section className="stripe border-b border-line">
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-10 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1fr_26rem]">
          <div>
            <p className="eyebrow text-board">Live school cricket</p>
            <h1 className="mt-2 max-w-3xl font-display text-[clamp(2.6rem,7vw,4.75rem)] font-black uppercase leading-[0.9]">
              Every ball, on every phone at the boundary.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-ink-2">
              One scorer taps the ball. Parents, players and the livestream see it a heartbeat
              later, with the full scorecard, charts and points table worked out for them.
            </p>
          </div>
          {featured ? <FeaturedBoard match={featured} /> : null}
        </div>
      </section>

      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-10 sm:px-6">
        {live.isPending || otherLive.length > 0 || !featured ? (
          <section aria-labelledby="live-heading">
            <div className="mb-4 flex items-center gap-2.5">
              {otherLive.length > 0 ? <LiveDot /> : null}
              <h2 id="live-heading" className="font-display text-3xl font-extrabold uppercase">
                {featured ? "Also on now" : "On the ground now"}
              </h2>
            </div>
            {live.isPending ? (
              <PageLoader label="Checking the grounds" />
            ) : !featured ? (
              <p className="rounded-lg border border-dashed border-line-strong/60 px-5 py-6 text-ink-2">
                No matches are being scored right now. Live games appear here the moment the openers
                walk out.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {otherLive.map((m) => (
                  <MatchCard key={m.id} match={m} showTournament />
                ))}
              </div>
            )}
          </section>
        ) : null}

        <section
          aria-labelledby="tournaments-heading"
          className="grid gap-8 lg:grid-cols-[1fr_22rem]"
        >
          <div>
            <h2
              id="tournaments-heading"
              className="mb-4 font-display text-3xl font-extrabold uppercase"
            >
              Tournaments
            </h2>
            {tournaments.isPending ? (
              <PageLoader />
            ) : tournaments.isError ? (
              <Notice tone="error">{tournaments.error.message}</Notice>
            ) : tournaments.data.tournaments.length === 0 ? (
              <EmptyState title="No tournaments yet">
                Start one on the right. Add the teams, then score your first match in under a
                minute.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-3">
                {tournaments.data.tournaments.map((t) => (
                  <li key={t.id}>
                    <Link
                      to={`/t/${t.slug}`}
                      className="card flex flex-wrap items-center gap-x-6 gap-y-2 p-5 transition-colors hover:border-line-strong"
                    >
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-2xl font-extrabold uppercase leading-tight">
                          {t.name}
                        </h3>
                        <p className="text-sm text-ink-2">
                          {[t.season, t.venue].filter(Boolean).join(" · ") || "Tournament"}
                        </p>
                      </div>
                      <dl className="flex gap-6 text-sm">
                        <Stat label="Teams" value={t.teamCount} />
                        <Stat label="Matches" value={t.matchCount} />
                        {t.liveCount > 0 ? (
                          <div className="flex items-center gap-1.5 font-semibold text-leather">
                            <LiveDot />
                            <dt className="sr-only">Live</dt>
                            <dd>{t.liveCount} live</dd>
                          </div>
                        ) : null}
                      </dl>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <CreateTournament />
        </section>
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col">
      <dt className="text-ink-2">{label}</dt>
      <dd className="num font-display text-2xl font-extrabold leading-none">{value}</dd>
    </div>
  );
}

function CreateTournament() {
  const [name, setName] = useState("");
  const [season, setSeason] = useState(String(new Date().getFullYear()));
  const [venue, setVenue] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      api.createTournament({
        name: name.trim(),
        season: season.trim() || undefined,
        venue: venue.trim() || undefined,
      }),
    onSuccess: ({ tournament }) => {
      void queryClient.invalidateQueries({ queryKey: ["tournaments"] });
      navigate(`/t/${tournament.slug}`);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) create.mutate();
  };

  return (
    <aside aria-labelledby="create-heading" className="self-start">
      <form onSubmit={submit} className="board flex flex-col gap-4 p-5">
        <div>
          <p className="eyebrow text-gold">New</p>
          <h2
            id="create-heading"
            className="font-display text-3xl font-extrabold uppercase text-chalk"
          >
            Start a tournament
          </h2>
        </div>
        <div className="flex flex-col gap-3 rounded-md bg-card p-4 text-ink">
          <Field
            label="Name"
            placeholder="Inter-House Cup"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={60}
          />
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <Field
              label="Season"
              value={season}
              onChange={(e) => setSeason(e.target.value)}
              maxLength={40}
            />
            <Field
              label="Ground"
              placeholder="Main ground"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              maxLength={80}
            />
          </div>
          {create.isError ? <Notice tone="error">{create.error.message}</Notice> : null}
          <Button type="submit" variant="gold" busy={create.isPending} disabled={!name.trim()}>
            Create tournament
          </Button>
        </div>
      </form>
    </aside>
  );
}
