import { type FormEvent, useEffect, useState } from "react";
import {
  isRouteErrorResponse,
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useRouteError,
} from "react-router";
import { onPinRequired } from "../lib/api.ts";
import { cx } from "../lib/cx.ts";
import { Wordmark } from "./brand.tsx";
import { Button, Dialog, Field } from "./ui.tsx";

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-board px-4 py-2 text-chalk focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <header className="border-b border-line bg-paper/90 backdrop-blur supports-[backdrop-filter]:bg-paper/75 sticky top-0 z-30">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="Crease home" className="rounded-md">
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="flex items-center gap-1">
            <NavItem to="/" end>
              Tournaments
            </NavItem>
            <a
              href="https://github.com/saatvikpatel1310/NSDCricket"
              className="hidden rounded-md px-3 py-2 text-sm font-semibold text-ink-2 hover:bg-paper-2 hover:text-ink sm:inline-block"
            >
              Source
            </a>
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-ink-2 sm:px-6">
          <span>Crease · ball-by-ball scoring for school cricket</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span>© 2026 Saatvik Patel. All rights reserved.</span>
            <a href="/LICENSE.txt" className="underline underline-offset-4 hover:text-ink">
              License
            </a>
            <a href="/NOTICE.txt" className="underline underline-offset-4 hover:text-ink">
              Third-party notices
            </a>
          </span>
        </div>
      </footer>
      <PinPrompt />
      <ScrollRestoration />
    </div>
  );
}

function NavItem({ to, end, children }: { to: string; end?: boolean; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        cx(
          "rounded-md px-3 py-2 text-sm font-semibold transition-colors",
          isActive ? "bg-paper-2 text-ink" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
        )
      }
    >
      {children}
    </NavLink>
  );
}

/** Asks for the organiser PIN when the server requires one for a change. */
function PinPrompt() {
  const [resolver, setResolver] = useState<((pin: string | null) => void) | null>(null);
  const [pin, setPin] = useState("");

  useEffect(() => {
    onPinRequired(
      () =>
        new Promise<string | null>((resolve) => {
          setPin("");
          setResolver(() => resolve);
        }),
    );
  }, []);

  const finish = (value: string | null) => {
    resolver?.(value);
    setResolver(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    finish(pin.trim() || null);
  };

  return (
    <Dialog open={resolver !== null} onClose={() => finish(null)} title="Organiser PIN">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-ink-2">
          This tournament is locked. Enter the organiser PIN to make changes on this device.
        </p>
        <Field
          label="PIN"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <Button variant="quiet" onClick={() => finish(null)}>
            Cancel
          </Button>
          <Button type="submit">Unlock</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-6 py-24">
      <p className="eyebrow text-leather">404 · Lost ball</p>
      <h1 className="font-display text-5xl font-black uppercase">Over the rope and gone.</h1>
      <p className="text-ink-2">
        That page doesn't exist. It may have been a match link that was mistyped.
      </p>
      <Link to="/" className="font-semibold text-board underline underline-offset-4">
        Back to tournaments
      </Link>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unknown error";
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-6 py-24">
      <p className="eyebrow text-leather">Rain stopped play</p>
      <h1 className="font-display text-5xl font-black uppercase">Something broke.</h1>
      <p className="text-ink-2">{message}</p>
      <a href="/" className="font-semibold text-board underline underline-offset-4">
        Back to tournaments
      </a>
    </div>
  );
}
