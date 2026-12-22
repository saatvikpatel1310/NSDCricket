# Architecture

Crease is three packages in one npm workspace:

| Package           | Role                                                | Depends on        |
| ----------------- | --------------------------------------------------- | ----------------- |
| `packages/engine` | The scorebook. Pure functions from events to state. | nothing           |
| `apps/server`     | Stores event logs, validates and broadcasts them.   | engine, Hono, zod |
| `apps/web`        | Scorer, spectator and organiser UI.                 | engine, React     |

The engine is the only place where cricket rules live. The server and the browser both call it,
so they can never disagree about a score.

## 1. The event model

A match is its event log. Nothing else about the score is stored.

| Event           | Fields                                   | When                                                 |
| --------------- | ---------------------------------------- | ---------------------------------------------------- |
| `innings.start` | `striker`, `nonStriker`, `bowler`        | Openers walk out                                     |
| `delivery`      | `runs`, `extra?`, `boundary?`, `wicket?` | Every ball, legal or not                             |
| `batter.in`     | `player`                                 | Filling a vacant crease after a wicket or retirement |
| `bowler.set`    | `player`                                 | Start of an over, or a mid-over change               |
| `strike.swap`   | none                                     | Manual correction                                    |
| `batter.retire` | `batter`, `out`                          | Retired hurt (can return) or retired out             |
| `innings.end`   | none                                     | Declaration, time, rain                              |
| `match.abandon` | `reason?`                                | No result                                            |

`delivery.runs` always means "runs completed or boundary scored on this ball". How they're
credited depends on `extra`:

| `extra`          | Batter | Extras            | Bowler charged      | Legal ball | Faced |
| ---------------- | ------ | ----------------- | ------------------- | ---------- | ----- |
| none             | `runs` |                   | `runs`              | ✓          | ✓     |
| `noball`         | `runs` | `noBallRuns`      | `runs + noBallRuns` |            | ✓     |
| `wide`           |        | `wideRuns + runs` | all of it           |            |       |
| `bye` / `legbye` |        | `runs`            |                     | ✓          | ✓     |

This one table drives both the reducer and the fuzz suite's accounting identities.

## 2. The reducer

```ts
replay(setup, events) → MatchState          // rebuild from scratch
applyEvent(state, event) → MatchState       // one step, input untouched
validateEvent(state, event) → { ok } | { ok: false, error }
```

`MatchState` holds everything a screen needs: per-innings totals, batting and bowling cards,
overs with their balls, fall of wickets, partnerships, the free-hit flag, the target, and a
`pending` field that says what must happen before the next ball:

```ts
type Pending =
  | { kind: "openers"; battingSide } // start an innings
  | { kind: "batter" } // a crease is vacant
  | { kind: "bowler"; exclude } // new over; `exclude` bowled the last one
  | { kind: "complete" }
  | null; // ready for a delivery
```

The scorer UI is a direct rendering of `pending`: a picker for each kind, the keypad for `null`.
Illegal events throw a `ScoringError` with a sentence fit to show a scorer ("A bowler cannot bowl
two overs in a row."), which the server returns as a `422`.

**Undo** is `replay(setup, events.slice(0, -1))`. There are no inverse operations to get wrong.

**Performance.** `applyEvent` copies only what a ball can mutate (cards, the current over,
partnerships) and shares everything immutable (ball records, fall-of-wicket entries) between
states. A full T20 replays in about a millisecond, so the server can replay on every cache miss
and the browser can replay on every SSE message.

## 3. Writing a ball: the sync protocol

```mermaid
sequenceDiagram
    participant P as Scorer phone
    participant S as Server
    participant W as Spectators

    P->>P: applyEvent (instant UI)
    P->>P: push to outbox (localStorage)
    P->>S: POST /matches/:id/events { expectedVersion: n, event }
    alt version matches and the engine accepts
        S->>S: INSERT match_events (seq = n)
        S-->>W: SSE event { version: n+1, event }
        S-->>P: 200 { version: n+1 }
        P->>P: move event from outbox to confirmed
    else another device wrote first
        S-->>P: 409 version_conflict
        P->>P: drop outbox, refetch, tell the scorer
    else network down
        P->>P: keep outbox, retry with backoff (1.5s → 15s)
    end
```

Details that matter:

- **One request in flight.** The outbox posts strictly in order. Tapping five balls quickly sends
  versions `n` to `n+4`, one after another.
- **The echo race.** The SSE echo of your own ball can arrive before the POST resolves. If an
  event arrives with `version = inFlight.expected + 1`, it's treated as the acknowledgement.
  If it was actually someone else's ball, the POST then fails with `409` and the phone resyncs, so
  the shortcut can never leave a wrong score on screen.
- **Refresh while offline.** The outbox is persisted with the version it was based on. On reload
  it's kept only if the server's log hasn't moved since.
- **Atomicity.** `node:sqlite` is synchronous and the server is a single process, so reading the
  version, validating and writing happen in one tick with no `await` between them. The insert and
  the version bump share a transaction, and the `(match_id, seq)` primary key would reject a
  duplicate sequence number regardless.

## 4. Live updates

Spectators open `GET /matches/:id/stream`, a server-sent events stream:

| SSE event  | Payload                                                       |
| ---------- | ------------------------------------------------------------- |
| `snapshot` | `{ version, events, teams }`, sent first on every (re)connect |
| `event`    | `{ version, event }`                                          |
| `undo`     | `{ version }`                                                 |
| `player`   | `{ side, player }`, for a late addition to a squad            |
| `ping`     | keep-alive every 20 s                                         |

The snapshot is read and the subscription registered in the same tick, so no ball can fall
between them. Clients check that versions are contiguous and refetch if they ever see a gap.

**Why SSE rather than WebSockets?** The traffic is one-way, browsers reconnect `EventSource` on
their own, it passes through every proxy as plain HTTP, and the overlay works in OBS's browser
source with no extra code.

## 5. Storage

```
tournaments ─┬─< teams ─< players
             └─< matches ─< match_events (match_id, seq) WITHOUT ROWID
```

`matches` also stores the `rules`, the toss, a cached `status` and `version` for list queries,
and `scorer_key_hash`. Migrations are an ordered array keyed by `PRAGMA user_version`.

Tournament pages compute the standings and leaderboards on request by replaying each match
(cached by version). For a school tournament that's a few dozen matches, a few milliseconds.

## 6. Security model

- **Scorer key**: 18 random bytes, created with the match. Only its SHA-256 is stored, and
  comparison is constant-time. The creating device keeps it in `localStorage`. Hand-over links
  carry it in the URL fragment (`#key=`), which browsers never send to the server.
- **Organiser PIN** (optional, `ADMIN_PIN`): required for creating tournaments, teams and
  matches.
- **Input**: every body is parsed by a strict zod schema (unknown keys rejected), and every player
  named in an event must belong to the right squad.
- **Headers**: Hono's `secureHeaders`. Framing is allowed on purpose, so the overlay can be
  embedded.

## 7. Front end

- `lib/feed.ts`: the `MatchFeed` class owns a match's confirmed events, the outbox, the SSE
  connection and the replayed state. Components subscribe through `useSyncExternalStore`.
- `components/board.tsx`: the scoreboard vocabulary (ticking numerals, team plates, ball chips).
- Routes are lazy-loaded; the scorer and overlay render without the site chrome.

The visual direction is the painted scoreboard at the edge of a school ground: deep green boards,
chalk numerals, red for wickets, gold for boundaries. Every text pair was checked to WCAG AA, and
the two chart series colours were validated for colour-blind separation on the card surface.

## 8. Testing strategy

| Layer             | Tool                     | What it proves                                                                            |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------------- |
| Engine scenarios  | Vitest                   | Each Law the app relies on, ball by ball                                                  |
| Engine invariants | Vitest + simulator       | 200 random matches satisfy the scorebook identities; replay == incremental; undo is exact |
| API               | Vitest + `app.request`   | Auth, validation, squads, conflicts, undo, SSE framing                                    |
| End to end        | Playwright (Chrome/Edge) | A real scorer and spectator stay in sync, including undo                                  |
