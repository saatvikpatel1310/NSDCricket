import {
  allowedDismissals,
  type DismissalKind,
  type ExtraKind,
  FIELDER_DISMISSALS,
  type InningsState,
  type PlayerId,
  type Wicket,
} from "@crease/engine";
import { type FormEvent, useState } from "react";
import { cx } from "../lib/cx.ts";
import type { Player } from "../lib/types.ts";
import { Button, Dialog } from "./ui.tsx";

export interface PickOption {
  player: Player;
  /** Shown under the name, e.g. "12 (9)" or "1-8 (1.0)". */
  detail?: string;
  /** If set, the option is disabled and this explains why. */
  blocked?: string;
}

/** A grid of big, thumb-sized player buttons with an "add player" row. */
export function PlayerPicker({
  label,
  options,
  selected,
  onSelect,
  onAdd,
  addLabel = "Add a player",
}: {
  label: string;
  options: PickOption[];
  selected: PlayerId | null;
  onSelect: (id: PlayerId) => void;
  onAdd?: (name: string) => Promise<void>;
  addLabel?: string;
}) {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onAdd || !name.trim()) return;
    setAdding(true);
    setError(null);
    try {
      await onAdd(name.trim());
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add player.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="eyebrow mb-2 text-ink-2">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(({ player, detail, blocked }) => {
          const active = selected === player.id;
          return (
            <button
              key={player.id}
              type="button"
              disabled={Boolean(blocked)}
              aria-pressed={active}
              onClick={() => onSelect(player.id)}
              className={cx(
                "flex min-h-14 flex-col items-start justify-center rounded-md border px-3 py-2 text-left transition-colors",
                active
                  ? "border-board bg-board text-chalk"
                  : "border-line-strong/60 bg-card hover:border-board disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              <span className="w-full truncate font-semibold leading-tight">{player.name}</span>
              {blocked || detail ? (
                <span
                  className={cx("w-full truncate text-xs", active ? "text-chalk-2" : "text-ink-2")}
                >
                  {blocked ?? detail}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {onAdd ? (
        <form onSubmit={submit} className="mt-1 flex gap-2">
          <label className="sr-only" htmlFor={`add-${label}`}>
            {addLabel}
          </label>
          <input
            id={`add-${label}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={addLabel}
            maxLength={60}
            className="h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-3 focus-visible:border-board"
          />
          <Button type="submit" variant="outline" busy={adding} disabled={!name.trim()}>
            Add
          </Button>
        </form>
      ) : null}
      {error ? <p className="text-sm text-leather">{error}</p> : null}
    </fieldset>
  );
}

const DISMISSAL_LABEL: Record<DismissalKind, string> = {
  bowled: "Bowled",
  caught: "Caught",
  lbw: "LBW",
  stumped: "Stumped",
  hitwicket: "Hit wicket",
  runout: "Run out",
  obstructing: "Obstructing",
  retiredout: "Retired out",
};

/** Records a dismissal, offering only what the Laws allow on this delivery. */
export function WicketSheet({
  open,
  onClose,
  inn,
  extra,
  fielders,
  nameOf,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  inn: InningsState;
  extra: ExtraKind | null;
  fielders: Player[];
  nameOf: (id: PlayerId | null | undefined) => string;
  onConfirm: (wicket: Wicket, runs: number) => void;
}) {
  const kinds = allowedDismissals(extra, inn.freeHitNext);
  const [kind, setKind] = useState<DismissalKind | null>(null);
  const [batter, setBatter] = useState<PlayerId | null>(null);
  const [fielder, setFielder] = useState<PlayerId | null>(null);
  const [runs, setRuns] = useState(0);

  const reset = () => {
    setKind(null);
    setBatter(null);
    setFielder(null);
    setRuns(0);
  };
  const close = () => {
    reset();
    onClose();
  };

  const striker = inn.striker;
  const nonStriker = inn.nonStriker;
  const canChooseBatter = kind === "runout" || kind === "obstructing";
  const out = canChooseBatter ? batter : striker;
  const needsFielder = kind !== null && (FIELDER_DISMISSALS.has(kind) || kind === "runout");
  const canRun = kind === "runout" || kind === "obstructing";
  const ready =
    kind !== null && out !== null && (!FIELDER_DISMISSALS.has(kind) || fielder !== null);

  const summary = kind
    ? `${nameOf(out)} · ${DISMISSAL_LABEL[kind]}${fielder ? ` (${nameOf(fielder)})` : ""}`
    : "Choose how";

  return (
    <Dialog open={open} onClose={close} title="Wicket">
      <div className="flex flex-col gap-5">
        {extra || inn.freeHitNext ? (
          <p className="rounded-md bg-gold-soft px-3 py-2 text-sm">
            {inn.freeHitNext && !extra
              ? "Free hit: "
              : extra === "wide"
                ? "Off a wide: "
                : extra === "noball"
                  ? "Off a no-ball: "
                  : ""}
            only the dismissals the Laws allow are shown.
          </p>
        ) : null}

        <fieldset>
          <legend className="eyebrow mb-2 text-ink-2">How</legend>
          <div className="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k);
                  if (k !== "runout" && k !== "obstructing") {
                    setBatter(null);
                    setRuns(0);
                  }
                  if (!FIELDER_DISMISSALS.has(k) && k !== "runout") setFielder(null);
                }}
                className={cx(
                  "h-12 rounded-md border font-semibold",
                  kind === k
                    ? "border-leather bg-leather text-white"
                    : "border-line-strong/60 bg-card hover:border-leather",
                )}
              >
                {DISMISSAL_LABEL[k]}
              </button>
            ))}
          </div>
        </fieldset>

        {canChooseBatter ? (
          <fieldset>
            <legend className="eyebrow mb-2 text-ink-2">Who is out</legend>
            <div className="grid grid-cols-2 gap-2">
              {[striker, nonStriker].map((id, i) =>
                id ? (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={batter === id}
                    onClick={() => setBatter(id)}
                    className={cx(
                      "flex h-14 flex-col items-start justify-center rounded-md border px-3 text-left",
                      batter === id
                        ? "border-leather bg-leather text-white"
                        : "border-line-strong/60 bg-card",
                    )}
                  >
                    <span className="w-full truncate font-semibold">{nameOf(id)}</span>
                    <span className={cx("text-xs", batter === id ? "text-white/80" : "text-ink-2")}>
                      {i === 0 ? "Striker" : "Non-striker"}
                    </span>
                  </button>
                ) : null,
              )}
            </div>
          </fieldset>
        ) : null}

        {canRun ? (
          <fieldset>
            <legend className="eyebrow mb-2 text-ink-2">Runs completed before the wicket</legend>
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={runs === r}
                  onClick={() => setRuns(r)}
                  className={cx(
                    "num size-12 rounded-md border font-display text-xl font-extrabold",
                    runs === r
                      ? "border-board bg-board text-chalk"
                      : "border-line-strong/60 bg-card",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        {needsFielder ? (
          <fieldset>
            <legend className="eyebrow mb-2 text-ink-2">
              {kind === "caught"
                ? "Caught by"
                : kind === "stumped"
                  ? "Stumped by"
                  : "Fielder (optional)"}
            </legend>
            <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
              {fielders.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={fielder === p.id}
                  onClick={() => setFielder(fielder === p.id ? null : p.id)}
                  className={cx(
                    "h-11 truncate rounded-md border px-3 text-left text-sm font-semibold",
                    fielder === p.id
                      ? "border-board bg-board text-chalk"
                      : "border-line-strong/60 bg-card",
                  )}
                >
                  {p.name}
                  {p.id === inn.bowler ? (
                    <span className="font-normal opacity-70"> (bowler)</span>
                  ) : null}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center gap-3 border-t border-line bg-card px-5 py-4">
          <p className="min-w-0 flex-1 truncate text-sm text-ink-2">{summary}</p>
          <Button
            variant="danger"
            disabled={!ready}
            onClick={() => {
              if (!kind || !out) return;
              onConfirm({ kind, batter: out, fielder }, canRun ? runs : 0);
              reset();
            }}
          >
            Confirm wicket
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
