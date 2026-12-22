/**
 * Regenerate the README screenshots from a running, seeded server.
 *
 *   npm run seed && npm run build && npm start
 *   npm run screenshots
 *
 * Every screen is real: a fresh match is created through the public API and
 * played ball by ball with the engine's simulator before it is captured.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type MatchEvent, RULE_PRESETS, seededRandom, simulateMatch } from "@crease/engine";
import { chromium, type Page } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:8787";
const CHANNEL = process.env.BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome");
const OUT = resolve(import.meta.dirname, "../docs/screenshots");
mkdirSync(OUT, { recursive: true });

async function api<T>(path: string, body?: unknown, key?: string): Promise<T> {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

type Team = { id: string; name: string; players: { id: string }[] };
const { tournaments } = await api<{ tournaments: { slug: string }[] }>("/tournaments");
const slug = tournaments.find((t) => t.slug.startsWith("inter-house"))?.slug;
if (!slug) throw new Error("Seed the demo tournament first: npm run seed");
const { teams } = await api<{ teams: Team[] }>(`/tournaments/${slug}`);
const [home, away] = [
  teams.find((t) => t.name === "Shivalik")!,
  teams.find((t) => t.name === "Nilgiri")!,
];

// A showcase match, stopped deep into the chase so every panel has something to say.
const rules = RULE_PRESETS.find((p) => p.id === "tape-6")!.rules;
const { match, scorerKey } = await api<{
  match: { id: string; battingFirst: "home" | "away" };
  scorerKey: string;
}>(`/tournaments/${slug}/matches`, {
  homeTeamId: home.id,
  awayTeamId: away.id,
  title: "Semi-final",
  rules,
  toss: { winner: "away", decision: "bowl", call: "tails" },
});
const xi = (t: Team) => t.players.slice(0, rules.playersPerSide).map((p) => p.id);
const { events } = simulateMatch(
  { rules, battingFirst: match.battingFirst },
  { home: xi(home), away: xi(away) },
  { rng: seededRandom(11), stopAfter: 72 },
);
for (const [version, event] of events.entries()) {
  await api<unknown>(
    `/matches/${match.id}/events`,
    { expectedVersion: version, event: event as MatchEvent },
    scorerKey,
  );
}
console.log(`Showcase match ${match.id}: ${events.length} events`);

const browser = await chromium.launch({ channel: CHANNEL, headless: true });

async function shot(
  name: string,
  path: string,
  options: {
    width: number;
    height: number;
    scale?: number;
    full?: boolean;
    /** Capture just this element instead of the viewport. */
    selector?: string;
    before?: (p: Page) => Promise<void>;
  },
) {
  const page = await browser.newPage({
    viewport: { width: options.width, height: options.height },
    deviceScaleFactor: options.scale ?? 1,
    reducedMotion: "reduce",
  });
  await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await options.before?.(page);
  const file = `${OUT}/${name}.png`;
  if (options.selector) await page.locator(options.selector).screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: options.full ?? false });
  await page.close();
  console.log(`  ${name}.png`);
}

await shot("home", "/", { width: 1280, height: 820 });
await shot("match-centre", `/m/${match.id}`, { width: 1280, height: 1000 });
await shot("charts", `/m/${match.id}`, {
  width: 1280,
  height: 1600,
  // Just the two chart cards, without the page chrome.
  selector: "#panel-charts > div > div",
  before: async (p) => {
    await p.getByRole("tab", { name: "Charts" }).click();
    await p.waitForTimeout(400);
  },
});
await shot("scorer", `/m/${match.id}/score#key=${scorerKey}`, {
  width: 390,
  height: 844,
  scale: 2,
});
await shot("table", `/t/${slug}?tab=table`, { width: 390, height: 844, scale: 2 });
await shot("stats", `/t/${slug}?tab=stats`, { width: 1280, height: 900 });
await shot("overlay", `/m/${match.id}/overlay?preview=1`, { width: 1600, height: 900 });
await shot("toss", `/t/${slug}/new`, {
  width: 390,
  height: 844,
  scale: 2,
  before: async (p) => {
    await p.getByLabel("Home", { exact: true }).selectOption({ label: "Aravali" });
    await p.getByLabel("Away", { exact: true }).selectOption({ label: "Vindhya" });
    await p.getByRole("button", { name: "Flip the coin" }).click();
    await p.getByRole("button", { name: "Bat first" }).waitFor();
    await p.locator("section[aria-labelledby=step-3]").scrollIntoViewIfNeeded();
  },
});

await browser.close();
console.log(`Saved to ${OUT}`);
