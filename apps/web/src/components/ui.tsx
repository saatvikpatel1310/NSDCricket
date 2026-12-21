import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useRef,
} from "react";
import { cx } from "../lib/cx.ts";

type Variant = "primary" | "danger" | "outline" | "quiet" | "gold";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-board text-chalk hover:bg-board-2 active:translate-y-px shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]",
  danger: "bg-leather text-white hover:bg-leather-2 active:translate-y-px",
  gold: "bg-gold text-ink hover:brightness-95 active:translate-y-px",
  outline: "border border-line-strong bg-card text-ink hover:bg-paper-2 active:translate-y-px",
  quiet: "text-ink hover:bg-paper-2",
};

const SIZES: Record<Size, string> = {
  sm: "h-9 px-3 text-sm gap-1.5",
  md: "h-11 px-4 text-[0.95rem] gap-2",
  lg: "h-14 px-6 text-lg gap-2.5",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  busy?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  busy = false,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex select-none items-center justify-center rounded-md font-semibold transition-[background,transform,filter] duration-100 disabled:cursor-not-allowed disabled:opacity-45",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {busy ? <Spinner className="size-4" /> : null}
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cx("animate-spin", className)} aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="3"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

export function Field({ label, hint, error, className, id, ...rest }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-sm font-semibold">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? hintId : undefined}
        className={cx(
          "h-11 w-full min-w-0 rounded-md border bg-card px-3 text-base text-ink placeholder:text-ink-2/70 focus:outline-none focus-visible:border-board focus-visible:outline-gold",
          error ? "border-leather" : "border-line-strong",
        )}
        {...rest}
      />
      {error ? (
        <p id={hintId} className="text-sm font-medium text-leather">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
}

export function Select({ label, className, id, children, ...rest }: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={selectId} className="text-sm font-semibold">
        {label}
      </label>
      <select
        id={selectId}
        className="h-11 rounded-md border border-line-strong bg-card px-3 text-base text-ink focus:outline-none focus-visible:border-board"
        {...rest}
      >
        {children}
      </select>
    </div>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: string;
  badge?: ReactNode;
}

/** Underlined tab bar; content is rendered by the caller. */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
  className,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number) => {
    const next = (index + items.length) % items.length;
    onChange(items[next]!.id);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx(
        "flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]",
        className,
      )}
    >
      {items.map((item, i) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={active}
            aria-controls={`panel-${item.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") move(i + 1);
              if (e.key === "ArrowLeft") move(i - 1);
            }}
            className={cx(
              "relative -mb-px flex shrink-0 items-center gap-2 border-b-[3px] px-3 pb-2.5 pt-2 font-display text-lg font-bold uppercase tracking-wide transition-colors",
              active ? "border-board text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  id,
  children,
  className,
}: {
  id: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} className={className}>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong/60 px-6 py-12 text-center">
      <StumpsDoodle />
      <h3 className="font-display text-2xl font-bold">{title}</h3>
      {children ? <div className="max-w-sm text-ink-2">{children}</div> : null}
      {action}
    </div>
  );
}

function StumpsDoodle() {
  return (
    <svg viewBox="0 0 64 48" className="h-12 w-16 text-line-strong" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
        <path d="M20 14v30M32 14v30M44 14v30" />
        <path d="M18 10h12M34 10h12" />
        <path d="M6 44h52" strokeDasharray="2 5" />
      </g>
    </svg>
  );
}

export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: "info" | "error" | "success";
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "rounded-md border px-4 py-3 text-sm",
        tone === "error" && "border-leather/40 bg-leather-soft text-leather-2",
        tone === "info" && "border-line bg-paper-2 text-ink",
        tone === "success" && "border-board/30 bg-[#dfe9df] text-board",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Accessible modal on the native <dialog> element: focus trap and Esc for free. */
export function Dialog({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a mouse nicety; Esc closes for keyboards
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-lg bg-card p-0 text-ink shadow-2xl backdrop:bg-board-2/60 backdrop:backdrop-blur-[2px] open:animate-rise",
        wide ? "max-w-2xl" : "max-w-md",
      )}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-card px-5 py-3.5">
        <h2 id={titleId} className="font-display text-2xl font-bold uppercase tracking-wide">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="grid size-9 place-items-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink"
          aria-label="Close"
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cx("relative inline-flex size-2.5", className)} aria-hidden="true">
      <span className="absolute inset-0 animate-pulse-dot rounded-full bg-leather" />
    </span>
  );
}

export function PageLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-3 text-ink-2" role="status">
      <Spinner className="size-5" />
      <span>{label}…</span>
    </div>
  );
}
