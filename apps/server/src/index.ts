import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { openDatabase } from "./db.ts";
import { LiveHub } from "./live.ts";
import { Store } from "./store.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");

const port = Number(process.env.PORT ?? 8787);
const databasePath = resolve(process.env.DATABASE_PATH ?? resolve(repoRoot, "data/crease.db"));
const webDist = resolve(process.env.WEB_DIST ?? resolve(repoRoot, "apps/web/dist"));
const adminPin = process.env.ADMIN_PIN?.trim() || null;

const store = new Store(openDatabase(databasePath));
const app = createApp({
  store,
  hub: new LiveHub(),
  adminPin,
  staticRoot: existsSync(resolve(webDist, "index.html")) ? webDist : null,
});

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Crease is live on http://localhost:${info.port}`);
  console.log(`  database   ${databasePath}`);
  console.log(`  admin PIN  ${adminPin ? "required" : "off (set ADMIN_PIN to require one)"}`);
});

const shutdown = () => {
  server.close();
  store.db.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
