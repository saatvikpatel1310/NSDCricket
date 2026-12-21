import { cx } from "../lib/cx.ts";

/** Three stumps and two bails: the Crease mark. */
export function StumpsMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="var(--color-board)" />
      <g fill="var(--color-chalk)">
        <rect x="8" y="10" width="3" height="15" rx="1" />
        <rect x="14.5" y="10" width="3" height="15" rx="1" />
        <rect x="21" y="10" width="3" height="15" rx="1" />
        <rect x="7.5" y="7" width="8" height="2" rx="1" />
        <rect x="16.5" y="7" width="8" height="2" rx="1" fill="var(--color-gold)" />
      </g>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2", className)}>
      <StumpsMark className="size-8" />
      <span className="font-display text-[1.7rem] font-black uppercase leading-none tracking-[0.06em]">
        Crease
      </span>
    </span>
  );
}
