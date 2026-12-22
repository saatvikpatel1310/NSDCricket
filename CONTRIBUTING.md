# Contributing

Crease is a personal project and its code is not open source (see
[LICENSE](LICENSE)), but bug reports and ideas are very welcome.

## Reporting a problem

Most scoring bugs come down to one ball, so the most useful report lists the
deliveries in order, the way they were tapped (for example "4, wide + 1 run,
no-ball, run out non-striker"), with the score you expected and the score
Crease showed. Include the match link if you can: the full ball-by-ball log is
behind it. For sync problems, say what the scorer's status pill showed
(Saved, Saving or Offline) and which device and browser you used.

Please never post a scorer link (one ending in `#key=…`). Anyone who has it can
score that match.

## Working on Crease

Requires Node 22.13 or newer.

```bash
npm install
npm run seed    # a demo tournament with results, a live match and an upcoming one
npm run dev     # API on http://localhost:8787, app on http://localhost:5173
```

`npm run seed` prints a link for carrying on scoring the demo's live match.

Before a pull request:

```bash
npm run check                # lint, typecheck, unit tests
npm run build && npm start   # then, in another terminal:
npm run e2e                  # a scorer and a spectator in two real browsers
```

Ground rules:

- Cricket rules live in `packages/engine` and come with a test. The server and
  the web app never re-implement scoring.
- Never change what a shipped event means: old matches must replay exactly as
  they were scored. Add a new event or an optional field instead.
- Demo squads are invented. Keep real players' names out of code, tests and
  screenshots.
