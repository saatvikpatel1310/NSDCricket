/**
 * Seed a demo tournament played ball by ball through the real engine and
 * store, so every number on screen is genuinely derived.
 *
 *   npm run seed            # add demo data (replacing any previous demo)
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { RULE_PRESETS, type Side, seededRandom, simulateMatch } from "@crease/engine";
import { openDatabase } from "./db.ts";
import { Store, type Team } from "./store.ts";

const FIRST = [
  "Aarav",
  "Vihaan",
  "Ishaan",
  "Kabir",
  "Arjun",
  "Reyansh",
  "Advait",
  "Rohan",
  "Dhruv",
  "Aditya",
  "Krish",
  "Ayaan",
  "Vivaan",
  "Shaurya",
  "Atharv",
  "Nikhil",
  "Pranav",
  "Rudra",
  "Siddharth",
  "Yash",
  "Ansh",
  "Kian",
  "Om",
  "Tanmay",
  "Veer",
  "Harsh",
  "Laksh",
  "Neel",
  "Parth",
  "Samar",
  "Aryan",
  "Dev",
  "Ritvik",
  "Ved",
  "Zayan",
  "Kunal",
  "Manav",
  "Rehan",
  "Tejas",
  "Uday",
];
const LAST = [
  "Sharma",
  "Patel",
  "Iyer",
  "Reddy",
  "Nair",
  "Gupta",
  "Mehta",
  "Rao",
  "Joshi",
  "Kulkarni",
  "Desai",
  "Menon",
  "Bhat",
  "Kapoor",
  "Malhotra",
  "Chopra",
  "Pillai",
  "Saxena",
  "Verma",
  "Shetty",
];

const HOUSES = [
  { name: "Aravali", color: "#1f6f4a" },
  { name: "Nilgiri", color: "#1d4e89" },
  { name: "Shivalik", color: "#b3261e" },
  { name: "Vindhya", color: "#c27c0e" },
  { name: "Satpura", color: "#6b3fa0" },
  { name: "Himadri", color: "#0f766e" },
];

const DEMO_SLUG = "inter-house-tape-ball-cup";

export function seed(store: Store, seedValue = 2026) {
  const rng = seededRandom(seedValue);
  const db = store.db;
  db.prepare("DELETE FROM tournaments WHERE slug = ?").run(DEMO_SLUG);

  const tournament = store.createTournament({
    name: "Inter-House Tape Ball Cup",
    season: "2026",
    venue: "Main Ground",
  });

  const usedNames = new Set<string>();
  const randomName = () => {
    for (;;) {
      const name = `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
  };

  const rules = RULE_PRESETS.find((p) => p.id === "tape-6")!.rules;
  const teams: Team[] = HOUSES.map((house) =>
    store.createTeam(tournament.id, {
      name: house.name,
      color: house.color,
      players: Array.from({ length: rules.playersPerSide + 2 }, randomName),
    }),
  );

  // A round-robin order that spreads each house's games across the fixture list.
  const fixtures: [number, number][] = [
    [0, 1],
    [2, 3],
    [4, 5],
    [0, 2],
    [1, 4],
    [3, 5],
    [0, 3],
    [1, 5],
    [2, 4],
    [0, 4],
    [1, 3],
  ];
  const liveIndex = fixtures.length - 2;
  const upcomingIndex = fixtures.length - 1;
  const start = Date.now() - fixtures.length * 3 * 3600_000;

  const keys: { id: string; key: string; title: string }[] = [];
  fixtures.forEach(([h, a], i) => {
    const home = teams[h]!;
    const away = teams[a]!;
    const tossWinner: Side = rng() < 0.5 ? "home" : "away";
    const { match, scorerKey } = store.createMatch(tournament.id, {
      homeTeamId: home.id,
      awayTeamId: away.id,
      title: `Match ${i + 1}`,
      rules,
      toss: {
        winner: tossWinner,
        decision: rng() < 0.6 ? "bowl" : "bat",
        call: rng() < 0.5 ? "heads" : "tails",
      },
    });
    keys.push({ id: match.id, key: scorerKey, title: `${home.name} v ${away.name}` });

    if (i !== upcomingIndex) {
      // Playing XI: first N of the squad, with a little rotation each game.
      const pick = (team: Team) => {
        const ids = team.players.map((p) => p.id);
        const offset = i % 3;
        return [...ids.slice(offset), ...ids.slice(0, offset)].slice(0, rules.playersPerSide);
      };
      const { events } = simulateMatch(
        { rules, battingFirst: match.battingFirst },
        { home: pick(home), away: pick(away) },
        { rng, ...(i === liveIndex ? { stopAfter: 62 } : {}) },
      );
      events.forEach((event, version) => {
        store.appendEvent(match.id, version, event);
      });
    }

    const at = new Date(start + i * 3 * 3600_000).toISOString();
    db.prepare("UPDATE matches SET created_at = ?, updated_at = ? WHERE id = ?").run(
      at,
      i === liveIndex ? new Date().toISOString() : at,
      match.id,
    );
  });

  return { tournament, keys, liveMatchId: keys[liveIndex]!.id };
}

// Run directly: `npm run seed`
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const repoRoot = resolve(fileURLToPath(import.meta.url), "../../../..");
  const path = resolve(process.env.DATABASE_PATH ?? resolve(repoRoot, "data/crease.db"));
  const store = new Store(openDatabase(path));
  const { tournament, keys, liveMatchId } = seed(store);
  const live = keys.find((k) => k.id === liveMatchId)!;
  console.log(`Seeded "${tournament.name}" into ${path}`);
  console.log(`  ${keys.length} fixtures, one live, one upcoming.`);
  console.log(`  Continue scoring the live match (${live.title}):`);
  console.log(`  /m/${live.id}/score#key=${live.key}`);
  store.db.close();
}
