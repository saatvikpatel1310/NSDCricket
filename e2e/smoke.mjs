/**
 * End-to-end smoke test: a scorer and a spectator in two real browsers.
 *
 *   npm run build && npm start          # in one terminal
 *   npm run e2e                         # in another
 *
 * Env: BASE_URL (default http://localhost:8787), BROWSER_CHANNEL (chrome | msedge).
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:8787";
const CHANNEL = process.env.BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome");

async function api(path, body) {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  assert.ok(res.ok, `${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

const step = (name) => console.log(`  ✓ ${name}`);
const run = Date.now().toString(36);

console.log(`Crease smoke test against ${BASE_URL} (${CHANNEL})`);

const { tournament } = await api("/tournaments", { name: `Smoke Cup ${run}` });
const squad = (p) => Array.from({ length: 6 }, (_, i) => `${p} Player ${i + 1}`);
await api(`/tournaments/${tournament.slug}/teams`, { name: "Kestrels", players: squad("K") });
await api(`/tournaments/${tournament.slug}/teams`, { name: "Ospreys", players: squad("O") });
step("created a tournament with two squads via the API");

const browser = await chromium.launch({ channel: CHANNEL, headless: true });
const errors = [];
const watch = (page) => {
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return page;
};

try {
  const scorer = watch(await browser.newPage({ viewport: { width: 390, height: 844 } }));
  await scorer.goto(`${BASE_URL}/t/${tournament.slug}/new`);
  await scorer.getByLabel("Home", { exact: true }).selectOption({ label: "Kestrels" });
  await scorer.getByLabel("Away", { exact: true }).selectOption({ label: "Ospreys" });
  await scorer.getByRole("radio", { name: /Custom/ }).check({ force: true });
  await scorer.getByLabel("Overs per side").fill("1");
  await scorer.getByLabel("Players per side").fill("3");
  await scorer.getByRole("button", { name: "Flip the coin" }).click();
  await scorer.getByRole("button", { name: "Bat first" }).click();
  await scorer.getByRole("button", { name: "Start scoring" }).click();
  await scorer.waitForURL(/\/score$/);
  step("set up a 1-over match and won the toss");

  const matchUrl = scorer.url().replace(/\/score$/, "");
  const spectator = watch(await browser.newPage({ viewport: { width: 1280, height: 900 } }));
  await spectator.goto(matchUrl);
  await spectator.getByText("Connected").waitFor();
  step("spectator connected to the live stream");

  const pick = (n) => scorer.locator("main fieldset button").nth(n).click();
  await pick(0);
  await pick(1);
  await pick(0);
  await scorer.getByRole("button", { name: "Play!" }).click();
  step("picked openers and bowler");

  const score = async (page) =>
    (await page.locator('[aria-live="polite"]').first().innerText()).replace(/\s+/g, "");

  await scorer.getByRole("button", { name: "4 runs" }).click();
  await scorer.getByRole("button", { name: "Wide", exact: true }).click();
  await scorer.getByRole("button", { name: "Wide plus 1" }).click();
  await scorer.getByRole("button", { name: "Out", exact: true }).click();
  await scorer.getByRole("button", { name: "Bowled" }).click();
  await scorer.getByRole("button", { name: "Confirm wicket" }).click();
  await scorer.getByText("New batter").waitFor();
  step("recorded a four, a wide with a run and a wicket");

  await scorer.getByText("Saved").waitFor();
  assert.match(await score(scorer), /^6\/1/);
  await spectator.waitForFunction(() =>
    document
      .querySelector('[aria-live="polite"]')
      ?.textContent?.replace(/\s+/g, "")
      .startsWith("6/1"),
  );
  step("spectator saw 6/1 without refreshing");

  await scorer.getByRole("button", { name: "Undo" }).click();
  await scorer.getByRole("button", { name: "4 runs" }).waitFor();
  assert.match(await score(scorer), /^6\/0/);
  await spectator.waitForFunction(() =>
    document
      .querySelector('[aria-live="polite"]')
      ?.textContent?.replace(/\s+/g, "")
      .startsWith("6/0"),
  );
  step("undo reached the spectator too");

  assert.deepEqual(errors, [], `browser errors:\n${errors.join("\n")}`);
  step("no browser errors");
  console.log("Smoke test passed.");
} finally {
  await browser.close();
}
