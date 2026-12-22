# Contributing

Thanks for helping. Crease is used at real matches, so correctness comes first.

## Setup

```bash
npm install
npm run seed
npm run dev
```

Before opening a pull request:

```bash
npm run check          # lint + typecheck + unit tests
npm run build && npm start   # then, in another terminal:
npm run e2e
```

## Where things live

- **A cricket rule** belongs in [`packages/engine/src/reducer.ts`](packages/engine/src/reducer.ts)
  and nowhere else. The server and UI must never re-implement scoring logic.
- **Words on screen about a ball** (glyphs, commentary, dismissal text) are in
  [`insights.ts`](packages/engine/src/insights.ts) and [`commentary.ts`](packages/engine/src/commentary.ts).
- **HTTP and storage** are in [`apps/server/src`](apps/server/src).
- **UI** is in [`apps/web/src`](apps/web/src). Use the design tokens in `styles.css`, not raw colours.

## Adding a new kind of event

1. Add the type to `MatchEvent` in `packages/engine/src/types.ts`.
2. Handle it in `mutate()` in `reducer.ts`, and throw a `ScoringError` with a scorer-friendly
   sentence for every illegal case.
3. Write scenario tests in `packages/engine/test/reducer.test.ts`. If the simulator should
   generate it, add it to `simulate.ts` so the invariant suite covers it.
4. Add its zod schema to `apps/server/src/schemas.ts`, and squad checks in `Store.assertRoster`.
5. Give the scorer a way to send it in `apps/web/src/pages/scorer.tsx`.

Never change the meaning of a shipped event: old matches must replay identically forever. Add a
new event or an optional field instead.

## Style

- Biome formats and lints (`npm run format`). TypeScript is strict, including `noUncheckedIndexedAccess`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):
  `feat(engine): …`, `fix(web): …`, `docs: …`.
- Keep pull requests focused. A scoring fix and a UI tweak are two PRs.
