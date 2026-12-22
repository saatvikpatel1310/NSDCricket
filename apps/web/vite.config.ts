import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Ship the repository's LICENSE and NOTICE with the web app, at /LICENSE.txt
 * and /NOTICE.txt, both in production builds and in the dev server.
 */
function legalFiles(): Plugin {
  const files = { "LICENSE.txt": "LICENSE", "NOTICE.txt": "NOTICE" } as const;
  const read = (name: string) => readFileSync(resolve(import.meta.dirname, "../..", name), "utf8");
  return {
    name: "crease:legal-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const source = files[req.url?.slice(1) as keyof typeof files];
        if (!source) return next();
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(read(source));
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(files)) {
        this.emitFile({ type: "asset", fileName, source: read(source) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), legalFiles()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: true },
    },
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
