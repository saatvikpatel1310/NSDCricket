import type { InningsState } from "@crease/engine";
import { useEffect, useId, useRef, useState } from "react";
import type { FeedView } from "../lib/feed.ts";

/**
 * Innings colours, validated with the dataviz palette checker on the card
 * surface (#fbf8f1): lightness band, chroma, CVD separation (ΔE 8.6 protan)
 * and 3:1 contrast all pass. Wickets are drawn in leather red with a surface
 * ring, and every series is also named in a legend and at its line end.
 */
export const SERIES = ["#0f7a45", "#c27c0e"] as const;
const WICKET = "#b3261e";
const SURFACE = "#fbf8f1";
const GRID = "#e4dcc9";
const AXIS_TEXT = "#4b564e";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A round axis maximum with 4-5 ticks. */
function niceScale(max: number): { top: number; ticks: number[] } {
  const raw = Math.max(1, max) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(Math.max(1, max) / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { top, ticks };
}

function Legend({ view }: { view: FeedView }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {view.state.innings.map((inn) => (
        <li key={inn.index} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2.5 w-4 rounded-sm"
            style={{ background: SERIES[inn.index] }}
          />
          <span className="font-semibold">{view.teamNames[inn.battingSide]}</span>
          <span className="text-ink-2">
            {inn.runs}/{inn.wickets}
          </span>
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="size-3 rounded-full"
          style={{ background: WICKET, boxShadow: `0 0 0 2px ${SURFACE}` }}
        />
        <span className="text-ink-2">Wicket</span>
      </li>
    </ul>
  );
}

interface Tip {
  x: number;
  y: number;
  title: string;
  rows: { color: string; label: string; value: string }[];
}

function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 90), width - 90);
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-line bg-card px-3 py-2 text-sm shadow-lg"
      style={{ left, top: tip.y - 10 }}
    >
      <p className="mb-1 font-semibold">{tip.title}</p>
      {tip.rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2 whitespace-nowrap">
          <span
            aria-hidden="true"
            className="size-2 rounded-full"
            style={{ background: r.color }}
          />
          <span className="text-ink-2">{r.label}</span>
          <span className="num ml-auto pl-3 font-semibold">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

const MARGIN = { top: 16, right: 56, bottom: 34, left: 40 };

// ---------------------------------------------------------------------------
// Worm: cumulative runs against overs, one line per innings
// ---------------------------------------------------------------------------

export function WormChart({ view }: { view: FeedView }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hoverOver, setHoverOver] = useState<number | null>(null);
  const titleId = useId();
  const { rules } = view.match;
  const height = 260;
  const innerW = width - MARGIN.left - MARGIN.right;
  const innerH = height - MARGIN.top - MARGIN.bottom;

  const series = view.state.innings.map((inn) => ({
    inn,
    points: [
      { x: 0, y: 0 },
      ...inn.balls.map((b) => ({
        x: b.over + b.ballInOver / rules.ballsPerOver,
        y: b.scoreAfter.runs,
      })),
    ],
  }));
  const maxRuns = Math.max(
    10,
    ...view.state.innings.map((i) => i.target ?? i.runs),
    ...series.flatMap((s) => s.points.map((p) => p.y)),
  );
  const { top, ticks } = niceScale(maxRuns);
  const x = (v: number) => MARGIN.left + (v / rules.oversPerInnings) * innerW;
  const y = (v: number) => MARGIN.top + innerH - (v / top) * innerH;
  const overTicks = overTickValues(rules.oversPerInnings);
  const target = view.state.innings[1]?.target ?? null;

  const runsAtOver = (inn: InningsState, over: number) => {
    let runs = 0;
    let wickets = 0;
    for (const o of inn.overs) {
      if (o.number >= over) break;
      runs += o.runs;
      wickets += o.wickets;
    }
    return inn.overs.length >= over ? { runs, wickets } : null;
  };

  const tip: Tip | null =
    hoverOver === null
      ? null
      : {
          x: x(hoverOver),
          y: MARGIN.top,
          title: `After ${hoverOver} ${hoverOver === 1 ? "over" : "overs"}`,
          rows: view.state.innings.flatMap((inn) => {
            const at = runsAtOver(inn, hoverOver);
            return at
              ? [
                  {
                    color: SERIES[inn.index]!,
                    label: view.teamNames[inn.battingSide],
                    value: `${at.runs}/${at.wickets}`,
                  },
                ]
              : [];
          }),
        };

  return (
    <figure className="flex flex-col gap-3" aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr-only">
        Worm chart: cumulative runs by over for each innings.
      </figcaption>
      <Legend view={view} />
      <div ref={ref} className="relative w-full min-w-0">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Cumulative runs by over"
          className="block touch-none select-none"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const over = Math.round(
              ((e.clientX - rect.left - MARGIN.left) / innerW) * rules.oversPerInnings,
            );
            setHoverOver(over >= 1 && over <= rules.oversPerInnings ? over : null);
          }}
          onPointerLeave={() => setHoverOver(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(t)}
                y2={y(t)}
                stroke={GRID}
                strokeWidth={1}
              />
              <text
                x={MARGIN.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                fontSize={12}
                fill={AXIS_TEXT}
              >
                {t}
              </text>
            </g>
          ))}
          {overTicks.map((o) => (
            <text
              key={o}
              x={x(o)}
              y={height - 12}
              textAnchor="middle"
              fontSize={12}
              fill={AXIS_TEXT}
            >
              {o}
            </text>
          ))}
          <text x={width - MARGIN.right} y={height - 12} dx={8} fontSize={12} fill={AXIS_TEXT}>
            overs
          </text>

          {target !== null ? (
            <g>
              <line
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={y(target)}
                y2={y(target)}
                stroke="#15211b"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
              <text
                x={MARGIN.left + 6}
                y={y(target) - 6}
                fontSize={12}
                fill="#15211b"
                fontWeight={600}
              >
                Target {target}
              </text>
            </g>
          ) : null}

          {hoverOver !== null ? (
            <line
              x1={x(hoverOver)}
              x2={x(hoverOver)}
              y1={MARGIN.top}
              y2={MARGIN.top + innerH}
              stroke="#857a60"
              strokeWidth={1}
            />
          ) : null}

          {series.map(({ inn, points }) => (
            <g key={inn.index}>
              <polyline
                points={points.map((p) => `${x(p.x)},${y(p.y)}`).join(" ")}
                fill="none"
                stroke={SERIES[inn.index]}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {inn.balls
                .filter((b) => b.wicket)
                .map((b) => (
                  <circle
                    key={b.eventIndex}
                    cx={x(b.over + b.ballInOver / rules.ballsPerOver)}
                    cy={y(b.scoreAfter.runs)}
                    r={4.5}
                    fill={WICKET}
                    stroke={SURFACE}
                    strokeWidth={2}
                  >
                    <title>
                      {view.nameOf(b.wicket?.batter)} out at {b.scoreAfter.runs}/
                      {b.scoreAfter.wickets}
                    </title>
                  </circle>
                ))}
              {points.length > 1 ? (
                <text
                  x={x(points.at(-1)!.x) + 8}
                  y={y(points.at(-1)!.y)}
                  dy="0.32em"
                  fontSize={12}
                  fontWeight={700}
                  fill="#15211b"
                >
                  {view.teams[inn.battingSide].shortName}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Manhattan: runs per over, innings side by side
// ---------------------------------------------------------------------------

export function ManhattanChart({ view }: { view: FeedView }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const { rules } = view.match;
  const height = 240;
  const innerW = width - MARGIN.left - 16;
  const innerH = height - MARGIN.top - MARGIN.bottom;
  const innings = view.state.innings;
  const maxRuns = Math.max(6, ...innings.flatMap((inn) => inn.overs.map((o) => o.runs)));
  const { top, ticks } = niceScale(maxRuns);
  const band = innerW / rules.oversPerInnings;
  const groupPad = Math.min(10, band * 0.2);
  const barW = Math.max(
    3,
    (band - groupPad - 2 * (innings.length - 1)) / Math.max(1, innings.length),
  );
  const y = (v: number) => MARGIN.top + innerH - (v / top) * innerH;

  const tip: Tip | null =
    hover === null
      ? null
      : {
          x: MARGIN.left + band * hover + band / 2,
          y: MARGIN.top,
          title: `Over ${hover + 1}`,
          rows: innings.flatMap((inn) => {
            const over = inn.overs[hover];
            return over
              ? [
                  {
                    color: SERIES[inn.index]!,
                    label: `${view.teamNames[inn.battingSide]} · ${view.nameOf(over.bowler)}`,
                    value: `${over.runs}${over.wickets ? ` · ${over.wickets}w` : ""}`,
                  },
                ]
              : [];
          }),
        };

  return (
    <figure className="flex flex-col gap-3" aria-labelledby={titleId}>
      <figcaption id={titleId} className="sr-only">
        Manhattan chart: runs scored in each over, both innings side by side.
      </figcaption>
      <Legend view={view} />
      <div ref={ref} className="relative w-full min-w-0">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Runs per over"
          className="block select-none"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={MARGIN.left}
                x2={width - 16}
                y1={y(t)}
                y2={y(t)}
                stroke={GRID}
                strokeWidth={1}
              />
              <text
                x={MARGIN.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                fontSize={12}
                fill={AXIS_TEXT}
              >
                {t}
              </text>
            </g>
          ))}
          {Array.from({ length: rules.oversPerInnings }, (_, over) => {
            const gx = MARGIN.left + band * over + groupPad / 2;
            const showLabel = rules.oversPerInnings <= 12 || (over + 1) % 5 === 0 || over === 0;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: overs are positional
              <g key={over}>
                {hover === over ? (
                  <rect
                    x={MARGIN.left + band * over}
                    y={MARGIN.top}
                    width={band}
                    height={innerH}
                    fill="#ebe4d3"
                  />
                ) : null}
                {innings.map((inn, i) => {
                  const o = inn.overs[over];
                  if (!o) return null;
                  const bx = gx + i * (barW + 2);
                  const h = Math.max(o.runs > 0 ? 2 : 0, MARGIN.top + innerH - y(o.runs));
                  return (
                    <g key={inn.index}>
                      <path
                        d={roundedTopBar(
                          bx,
                          MARGIN.top + innerH - h,
                          barW,
                          h,
                          Math.min(4, barW / 2),
                        )}
                        fill={SERIES[inn.index]}
                      />
                      {Array.from({ length: o.wickets }, (_, w) => (
                        <circle
                          // biome-ignore lint/suspicious/noArrayIndexKey: wicket markers are positional
                          key={w}
                          cx={bx + barW / 2}
                          cy={MARGIN.top + innerH - h - 7 - w * 10}
                          r={4}
                          fill={WICKET}
                          stroke={SURFACE}
                          strokeWidth={2}
                        />
                      ))}
                    </g>
                  );
                })}
                {showLabel ? (
                  <text
                    x={MARGIN.left + band * over + band / 2}
                    y={height - 12}
                    textAnchor="middle"
                    fontSize={12}
                    fill={AXIS_TEXT}
                  >
                    {over + 1}
                  </text>
                ) : null}
                {/* Hit target: the whole over column, bigger than the bars. */}
                <rect
                  x={MARGIN.left + band * over}
                  y={MARGIN.top}
                  width={band}
                  height={innerH}
                  fill="transparent"
                  onPointerEnter={() => setHover(over)}
                  onPointerLeave={() => setHover(null)}
                />
              </g>
            );
          })}
          <line
            x1={MARGIN.left}
            x2={width - 16}
            y1={MARGIN.top + innerH}
            y2={MARGIN.top + innerH}
            stroke="#857a60"
            strokeWidth={1}
          />
        </svg>
        <Tooltip tip={tip} width={width} />
      </div>
    </figure>
  );
}

function roundedTopBar(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return "";
  const rr = Math.min(r, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

function overTickValues(overs: number): number[] {
  const step = overs <= 10 ? 1 : overs <= 20 ? 2 : 5;
  const out: number[] = [];
  for (let o = 0; o <= overs; o += step) out.push(o);
  return out;
}

/** The same numbers as a table, for screen readers and anyone who prefers it. */
export function OversTable({ view }: { view: FeedView }) {
  const overs = view.match.rules.oversPerInnings;
  const innings = view.state.innings;
  return (
    <details className="card">
      <summary className="cursor-pointer px-4 py-3 font-semibold">
        Show runs per over as a table
      </summary>
      <div className="overflow-x-auto px-4 pb-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-ink-2">
              <th scope="col" className="py-2 text-left font-semibold">
                Over
              </th>
              {innings.map((inn) => (
                <th key={inn.index} scope="col" className="py-2 text-right font-semibold">
                  {view.teams[inn.battingSide].shortName} runs (wkts)
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: overs }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: overs are positional
              <tr key={i} className="border-b border-line last:border-0">
                <th scope="row" className="num py-1.5 text-left font-normal">
                  {i + 1}
                </th>
                {innings.map((inn) => {
                  const o = inn.overs[i];
                  return (
                    <td key={inn.index} className="num py-1.5 text-right">
                      {o ? `${o.runs}${o.wickets ? ` (${o.wickets})` : ""}` : "-"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
