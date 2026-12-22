import { type MatchRules, RULE_PRESETS, type Side, validateRules } from "@crease/engine";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { TeamPlate } from "../components/board.tsx";
import { Button, Field, Notice, PageLoader, Select } from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { cx } from "../lib/cx.ts";
import { usePageTitle } from "../lib/hooks.ts";
import { scorerKeys } from "../lib/storage.ts";
import type { Team, Toss } from "../lib/types.ts";

type Face = "heads" | "tails";

export default function NewMatchPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ["tournament", slug], queryFn: () => api.tournament(slug) });
  usePageTitle("New match");

  const [homeId, setHomeId] = useState<string>("");
  const [awayId, setAwayId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [presetId, setPresetId] = useState<string>(RULE_PRESETS[0]!.id);
  const [custom, setCustom] = useState<MatchRules>(RULE_PRESETS[0]!.rules);
  const [toss, setToss] = useState<Toss | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.createMatch(slug, {
        homeTeamId: homeId,
        awayTeamId: awayId,
        ...(title.trim() ? { title: title.trim() } : {}),
        rules,
        toss: toss!,
      }),
    onSuccess: ({ match, scorerKey }) => {
      scorerKeys.set(match.id, scorerKey);
      navigate(`/m/${match.id}/score`);
    },
  });

  if (query.isPending) return <PageLoader />;
  if (query.isError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <Notice tone="error">{query.error.message}</Notice>
      </div>
    );
  }

  const { tournament, teams, matches } = query.data;
  const rules = presetId === "custom" ? custom : RULE_PRESETS.find((p) => p.id === presetId)!.rules;
  const ruleProblems = validateRules(rules);
  const home = teams.find((t) => t.id === homeId);
  const away = teams.find((t) => t.id === awayId);
  const teamsReady = Boolean(home && away && home.id !== away.id);
  const shortSquad = [home, away].filter((t): t is Team => Boolean(t && t.players.length < 2));
  const ready = teamsReady && ruleProblems.length === 0 && toss !== null;

  const pickTeam = (which: "home" | "away", id: string) => {
    if (which === "home") setHomeId(id);
    else setAwayId(id);
    setToss(null);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6">
      <header>
        <Link to={`/t/${slug}`} className="eyebrow text-board hover:underline">
          {tournament.name}
        </Link>
        <h1 className="font-display text-5xl font-black uppercase leading-none">New match</h1>
        <p className="mt-2 text-ink-2">
          Three steps: who's playing, how long, and the toss. Then the openers walk out.
        </p>
      </header>

      <Step n={1} title="Teams">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <Select label="Home" value={homeId} onChange={(e) => pickTeam("home", e.target.value)}>
            <option value="">Choose a team</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id} disabled={t.id === awayId}>
                {t.name}
              </option>
            ))}
          </Select>
          <span className="hidden pb-3 text-center font-display text-2xl font-black text-ink-2 sm:block">
            v
          </span>
          <Select label="Away" value={awayId} onChange={(e) => pickTeam("away", e.target.value)}>
            <option value="">Choose a team</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id} disabled={t.id === homeId}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <Field
          label="Label (optional)"
          placeholder={`Match ${matches.length + 1}, Semi-final, Final…`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={60}
        />
        {shortSquad.length > 0 ? (
          <Notice>
            {shortSquad.map((t) => t.name).join(" and ")} {shortSquad.length === 1 ? "has" : "have"}{" "}
            fewer than two players. That's fine: you can add players while picking the openers.
          </Notice>
        ) : null}
      </Step>

      <Step n={2} title="Format">
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            ...RULE_PRESETS,
            {
              id: "custom",
              label: "Custom",
              description: "Set every rule yourself.",
              rules: custom,
            },
          ].map((p) => (
            <label
              key={p.id}
              className={cx(
                "flex cursor-pointer flex-col rounded-md border p-3 transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-gold",
                presetId === p.id
                  ? "border-board bg-board text-chalk"
                  : "border-line-strong/60 bg-card hover:border-board",
              )}
            >
              <input
                type="radio"
                name="preset"
                value={p.id}
                checked={presetId === p.id}
                onChange={() => setPresetId(p.id)}
                className="sr-only"
              />
              <span className="font-display text-xl font-extrabold uppercase">{p.label}</span>
              <span className={cx("text-sm", presetId === p.id ? "text-chalk-2" : "text-ink-2")}>
                {p.description}
              </span>
            </label>
          ))}
        </div>
        {presetId === "custom" ? <CustomRules rules={custom} onChange={setCustom} /> : null}
        {ruleProblems.length > 0 ? <Notice tone="error">{ruleProblems.join(" ")}</Notice> : null}
      </Step>

      <Step n={3} title="Toss" muted={!teamsReady}>
        {home && away && teamsReady ? (
          <TossPanel home={home} away={away} toss={toss} onToss={setToss} />
        ) : (
          <p className="text-ink-2">Pick both teams first.</p>
        )}
      </Step>

      <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t border-line bg-paper/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        {create.isError ? <Notice tone="error">{create.error.message}</Notice> : null}
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-ink-2">
            {ready && home && away && toss
              ? `${toss.decision === "bat" ? (toss.winner === "home" ? home.name : away.name) : toss.winner === "home" ? away.name : home.name} bat first · ${rules.oversPerInnings} overs`
              : "Finish the steps above to start."}
          </p>
          <Button
            size="lg"
            variant="danger"
            disabled={!ready}
            busy={create.isPending}
            onClick={() => create.mutate()}
          >
            Start scoring
          </Button>
        </div>
      </div>
    </div>
  );
}

function Step({
  n,
  title,
  muted = false,
  children,
}: {
  n: number;
  title: string;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={`step-${n}`}
      className={cx("flex flex-col gap-4", muted && "opacity-70")}
    >
      <h2
        id={`step-${n}`}
        className="flex items-center gap-3 font-display text-3xl font-extrabold uppercase"
      >
        <span className="grid size-9 place-items-center rounded-full bg-board font-display text-lg text-chalk">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function CustomRules({
  rules,
  onChange,
}: {
  rules: MatchRules;
  onChange: (r: MatchRules) => void;
}) {
  const num = (key: keyof MatchRules, label: string, min: number, max: number, hint?: string) => (
    <Field
      label={label}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={String(rules[key] ?? "")}
      hint={hint}
      onChange={(e) => {
        const value = e.target.value === "" ? null : Number(e.target.value);
        onChange({ ...rules, [key]: key === "maxOversPerBowler" ? value : (value ?? 0) });
      }}
    />
  );
  return (
    <div className="card grid gap-4 p-4 sm:grid-cols-3">
      {num("oversPerInnings", "Overs per side", 1, 50)}
      {num("playersPerSide", "Players per side", 2, 15)}
      {num("maxOversPerBowler", "Max overs per bowler", 1, 50, "Leave empty for no limit")}
      {num("wideRuns", "Runs for a wide", 0, 5)}
      {num("noBallRuns", "Runs for a no-ball", 0, 5)}
      {num("ballsPerOver", "Balls per over", 1, 10)}
      <label className="flex items-center gap-3 sm:col-span-3">
        <input
          type="checkbox"
          checked={rules.freeHit}
          onChange={(e) => onChange({ ...rules, freeHit: e.target.checked })}
          className="size-5 accent-[#123b2b]"
        />
        <span className="font-semibold">Free hit after a no-ball</span>
      </label>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The toss
// ---------------------------------------------------------------------------

function TossPanel({
  home,
  away,
  toss,
  onToss,
}: {
  home: Team;
  away: Team;
  toss: Toss | null;
  onToss: (t: Toss | null) => void;
}) {
  const teams = { home, away };
  // By convention the visiting captain calls.
  const [caller, setCaller] = useState<Side>("away");
  const [call, setCall] = useState<Face>("heads");
  const [landed, setLanded] = useState<Face | null>(null);
  const [winner, setWinner] = useState<Side | null>(null);
  const [flipping, setFlipping] = useState(false);
  const [manual, setManual] = useState(false);
  const coin = useRef<HTMLDivElement>(null);

  const flip = () => {
    const bytes = new Uint8Array(1);
    crypto.getRandomValues(bytes);
    const face: Face = bytes[0]! % 2 === 0 ? "heads" : "tails";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const end = 1800 + (face === "tails" ? 180 : 0);
    setFlipping(true);
    setLanded(null);
    setWinner(null);
    onToss(null);
    const animation = coin.current?.animate(
      [
        { transform: "translateY(0) rotateY(0deg)" },
        { transform: "translateY(-90px) rotateY(900deg)", offset: 0.45 },
        { transform: `translateY(0) rotateY(${end}deg)` },
      ],
      { duration: reduce ? 1 : 1500, easing: "cubic-bezier(.25,.7,.3,1)", fill: "forwards" },
    );
    const done = () => {
      setFlipping(false);
      setLanded(face);
      setWinner(face === call ? caller : caller === "home" ? "away" : "home");
    };
    if (animation) animation.onfinish = done;
    else done();
  };

  const decide = (decision: "bat" | "bowl") => {
    if (!winner || !landed) return;
    onToss({ winner, decision, call: landed });
  };

  if (manual) {
    return (
      <div className="card flex flex-col gap-4 p-4">
        <p className="text-ink-2">
          Toss already done on the field? Record who won and what they chose.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["home", "away"] as const).map((side) =>
            (["bat", "bowl"] as const).map((decision) => (
              <ChoiceButton
                key={`${side}-${decision}`}
                active={toss?.winner === side && toss.decision === decision}
                onClick={() => onToss({ winner: side, decision })}
              >
                {teams[side].name} won, chose to {decision}
              </ChoiceButton>
            )),
          )}
        </div>
        <button
          type="button"
          onClick={() => setManual(false)}
          className="self-start text-sm font-semibold text-board underline"
        >
          Flip a coin instead
        </button>
      </div>
    );
  }

  return (
    <div className="board flex flex-col items-center gap-5 p-5 text-center sm:p-7">
      <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-center">
        <span className="eyebrow text-chalk-2">Calling</span>
        <div className="flex justify-center gap-2">
          {(["home", "away"] as const).map((side) => (
            <button
              key={side}
              type="button"
              aria-pressed={caller === side}
              disabled={flipping}
              onClick={() => {
                setCaller(side);
                setLanded(null);
                setWinner(null);
                onToss(null);
              }}
              className={cx(
                "flex items-center gap-2 rounded-md px-3 py-2 font-semibold",
                caller === side ? "bg-chalk text-board" : "text-chalk hover:bg-board-2",
              )}
            >
              <TeamPlate team={teams[side]} size="sm" />
              {teams[side].name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        {(["heads", "tails"] as const).map((face) => (
          <button
            key={face}
            type="button"
            aria-pressed={call === face}
            disabled={flipping}
            onClick={() => {
              setCall(face);
              setLanded(null);
              setWinner(null);
              onToss(null);
            }}
            className={cx(
              "h-10 rounded-full px-5 font-display text-lg font-bold uppercase tracking-wide",
              call === face ? "bg-gold text-ink" : "border border-chalk/30 text-chalk",
            )}
          >
            {face}
          </button>
        ))}
      </div>

      <div className="py-4 [perspective:800px]">
        <div
          ref={coin}
          className="relative size-28 [transform-style:preserve-3d]"
          aria-hidden="true"
        >
          <CoinFace label="H" />
          <CoinFace label="T" back />
        </div>
      </div>

      <div aria-live="polite" className="min-h-8">
        {landed && winner ? (
          <p className="animate-rise font-display text-2xl font-extrabold uppercase">
            {landed}! <span className="text-gold">{teams[winner].name}</span> won the toss
          </p>
        ) : flipping ? (
          <p className="text-chalk-2">In the air…</p>
        ) : (
          <p className="text-chalk-2">
            {teams[caller].name} call {call}.
          </p>
        )}
      </div>

      {landed && winner ? (
        <div className="grid w-full max-w-sm animate-rise grid-cols-2 gap-2">
          {(["bat", "bowl"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={toss?.decision === d}
              onClick={() => decide(d)}
              className={cx(
                "h-14 rounded-md font-display text-xl font-extrabold uppercase",
                toss?.decision === d ? "bg-gold text-ink" : "bg-chalk text-board hover:bg-white",
              )}
            >
              {d === "bat" ? "Bat first" : "Bowl first"}
            </button>
          ))}
        </div>
      ) : (
        <Button variant="gold" size="lg" onClick={flip} busy={flipping}>
          Flip the coin
        </Button>
      )}
      <button
        type="button"
        onClick={() => {
          setManual(true);
          onToss(null);
        }}
        className="text-sm text-chalk-2 underline underline-offset-4 hover:text-chalk"
      >
        Toss already done? Enter it by hand
      </button>
    </div>
  );
}

function CoinFace({ label, back = false }: { label: string; back?: boolean }) {
  return (
    <div
      className="absolute inset-0 grid place-items-center rounded-full font-display text-5xl font-black text-ink [backface-visibility:hidden]"
      style={{
        transform: back ? "rotateY(180deg)" : undefined,
        background: "radial-gradient(circle at 35% 30%, #f7e7bf 0%, #e2a92b 45%, #a8750c 100%)",
        boxShadow:
          "inset 0 0 0 5px #c9921f, inset 0 0 0 8px #f3d98d, 0 10px 18px -8px rgb(0 0 0 / 0.6)",
      }}
    >
      {label}
    </div>
  );
}

function ChoiceButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "min-h-12 rounded-md border px-3 py-2 text-left font-semibold",
        active
          ? "border-board bg-board text-chalk"
          : "border-line-strong/60 bg-card hover:border-board",
      )}
    >
      {children}
    </button>
  );
}
