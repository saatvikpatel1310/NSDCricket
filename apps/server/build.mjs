// Bundle the server (and the shared engine) into a single ESM file.
import { copyFileSync } from "node:fs";
import { build } from "esbuild";

await build({
  entryPoints: ["src/index.ts", "src/seed.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  packages: "bundle",
  external: ["node:*"],
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: "info",
});

// The bundle inlines third-party code, so its licences travel with it.
for (const file of ["LICENSE", "NOTICE"]) copyFileSync(`../../${file}`, `dist/${file}`);
