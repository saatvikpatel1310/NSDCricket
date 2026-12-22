import { type BallRecord, ballGlyph, ballTone } from "@crease/engine";
import { cx } from "../lib/cx.ts";
import type { TeamBadge } from "../lib/types.ts";

/**
 * A number painted on the scoreboard. Keyed by value so that every change
 * re-mounts it and plays the short "tick" as the new plate drops in.
 */
export function Numeral({ value, className }: { value: string | number; className?: string }) {
  return (
    <span className={cx("inline-flex overflow-hidden align-bottom", className)}>
      <span key={value} className="board-numeral inline-block animate-tick">
        {value}
      </span>
    </span>
  );
}

/** Pick ink or white text for a team colour, whichever reads better. */
export function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.22 ? "#15211b" : "#ffffff";
}

/** The team's short name on a painted plate in its colour. */
export function TeamPlate({
  team,
  size = "md",
  className,
}: {
  team: Pick<TeamBadge, "shortName" | "color" | "name">;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-grid shrink-0 place-items-center rounded-[5px] font-display font-extrabold uppercase tracking-wider shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)]",
        size === "sm" && "h-6 min-w-10 px-1.5 text-sm",
        size === "md" && "h-8 min-w-13 px-2 text-base",
        size === "lg" && "h-11 min-w-16 px-2.5 text-xl",
        className,
      )}
      style={{ backgroundColor: team.color, color: readableOn(team.color) }}
      title={team.name}
    >
      {team.shortName}
    </span>
  );
}

const TONE_STYLES = {
  dot: "bg-transparent text-current ring-1 ring-inset ring-current/35",
  run: "bg-chalk text-board",
  four: "bg-gold-soft text-ink ring-2 ring-inset ring-gold",
  six: "bg-gold text-ink",
  wicket: "bg-leather text-white",
  extra: "bg-transparent text-current ring-1 ring-dashed ring-inset ring-current/60",
} as const;

const TONE_LABEL = {
  dot: "dot ball",
  run: "runs",
  four: "four",
  six: "six",
  wicket: "wicket",
  extra: "extra",
} as const;

/** One delivery as a chip: dots, runs, boundaries, extras and wickets at a glance. */
export function BallChip({
  ball,
  size = "md",
  onBoard = false,
}: {
  ball: BallRecord;
  size?: "sm" | "md" | "lg";
  onBoard?: boolean;
}) {
  const tone = ballTone(ball);
  const glyph = ballGlyph(ball);
  return (
    <span
      className={cx(
        "inline-grid shrink-0 place-items-center rounded-full font-display font-extrabold leading-none num",
        size === "sm" && "size-7 text-sm",
        size === "md" && "size-9 text-base",
        size === "lg" && "size-11 text-lg",
        glyph.length > 2 && "text-[0.72em] tracking-tight",
        TONE_STYLES[tone],
        tone === "run" && !onBoard && "bg-paper-2 text-ink",
        tone === "dot" && (onBoard ? "text-chalk-2" : "text-ink-2"),
        tone === "extra" && (onBoard ? "text-chalk" : "text-ink-2"),
      )}
      title={`${TONE_LABEL[tone]}: ${glyph}`}
    >
      {glyph === "•" ? (
        // The display face has no round bullet, so draw the dot.
        <>
          <span aria-hidden="true" className="size-[0.32em] rounded-full bg-current" />
          <span className="sr-only">dot</span>
        </>
      ) : (
        glyph
      )}
    </span>
  );
}

/** The current over: balls bowled, then empty sockets for the legal balls to come. */
export function OverStrip({
  balls,
  ballsPerOver,
  onBoard = false,
  size = "md",
}: {
  balls: BallRecord[];
  ballsPerOver: number;
  onBoard?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const legal = balls.filter((b) => b.legal).length;
  const remaining = Math.max(0, ballsPerOver - legal);
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label="This over">
      {balls.map((ball) => (
        <li key={ball.eventIndex} className="animate-rise">
          <BallChip ball={ball} onBoard={onBoard} size={size} />
        </li>
      ))}
      {Array.from({ length: remaining }, (_, i) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: empty sockets have no identity
          key={`empty-${i}`}
          aria-hidden="true"
          className={cx(
            "rounded-full border-2 border-dotted",
            size === "sm" && "size-7",
            size === "md" && "size-9",
            size === "lg" && "size-11",
            onBoard ? "border-chalk/20" : "border-line-strong/40",
          )}
        />
      ))}
    </ol>
  );
}
