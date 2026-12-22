import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "server",
    include: ["test/**/*.test.ts"],
    // node:sqlite is stable in practice but still flagged experimental on Node 22.
    execArgv: ["--disable-warning=ExperimentalWarning"],
  },
});
