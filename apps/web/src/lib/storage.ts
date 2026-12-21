/** Small typed wrappers around localStorage that never throw (private mode, quota). */

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: scoring still works for this session.
  }
}

const KEYS = "crease:scorer-keys";
const PIN = "crease:admin-pin";

/** Scorer keys this device holds, by match id. */
export const scorerKeys = {
  get(matchId: string): string | null {
    return read<Record<string, string>>(KEYS, {})[matchId] ?? null;
  },
  set(matchId: string, key: string) {
    write(KEYS, { ...read<Record<string, string>>(KEYS, {}), [matchId]: key });
  },
  remove(matchId: string) {
    const all = read<Record<string, string>>(KEYS, {});
    delete all[matchId];
    write(KEYS, all);
  },
};

export const adminPin = {
  get: () => read<string | null>(PIN, null),
  set: (pin: string) => write(PIN, pin),
  clear: () => write(PIN, null),
};

/**
 * A hand-over link carries the scorer key in the URL fragment (`#key=...`),
 * which browsers never send to the server. Claim it and tidy the address bar.
 */
export function claimKeyFromHash(matchId: string): void {
  const match = /[#&]key=([\w-]+)/.exec(window.location.hash);
  if (!match?.[1]) return;
  scorerKeys.set(matchId, match[1]);
  history.replaceState(null, "", window.location.pathname + window.location.search);
}
