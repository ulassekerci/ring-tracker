# ring-tracker

A map of METU's ring lines.

## Folders

```
apps/logger       polls upstream, writes the record
apps/backend      live state, the two responses, the timers, the commands
apps/web          the page
packages/types    the two responses' types, used by apps/backend and apps/web
packages/db       numbered SQL files and the command that applies them
data/             lines, stops, vehicles, semesters and timetables
```

`data/README.md` says what each file in `data/` holds and how to change it.

One pnpm workspace with one lockfile. The logger and the backend share no code, only the tables and the Postgres channel `read_now`: the logger sends a notification on it, carrying nothing, with each write the map can show.

## Set-up

Needs Node 24 and pnpm 11.

```
pnpm install
cp .env.example .env
```

Then set `DATABASE_URL` in `.env` to your Postgres. Every command below reads `.env` at the repo root, and a variable already set in the shell wins over the file. `.env` is not in git.

## Commands

| Command | What it does |
|---|---|
| `pnpm --filter logger start` | starts the logger |
| `pnpm --filter backend start` | starts the backend on `PORT`, or on 3000 |
| `pnpm --filter web dev` | starts the page at `http://localhost:5173` (`--port` changes it) |
| `pnpm --filter web build` | builds the page into `apps/web/dist` |
| `pnpm test` | runs every test |
| `pnpm typecheck` | type-checks every folder |
| `pnpm db:setup` | applies the SQL files the database doesn't have yet |
| `pnpm check-data` | loads `data/` the way the backend does, and says what is wrong with a file it can't load |
| `pnpm legacy-import` | brings the legacy logs into the record, and prints what it read and wrote |
| `pnpm derive <first service day> [<last service day>]` | derives those days' trips and their stop passages from the record, and prints how each line's departures came out |

The logger and the backend run as TypeScript with `node file.ts`, with no build step. So a relative import carries its extension (`./apply.ts`), and a type is imported with `import type`.

## The page and the backend

- **The page asks the backend at `http://localhost:3000` when started with `dev`**, and at `https://api.ringnerede.com` when built. `VITE_BACKEND_URL`, set in the shell, names another one for either.
- **The backend lets one origin read its answers**, `https://ringnerede.com`. For a page on your own machine, set `PAGE_ORIGIN=http://localhost:5173` in `.env`.
- **The backend reads the record from the Postgres `DATABASE_URL` names, and never writes to it.** Until it has rebuilt today from the record, every answer is "not ready", with status 503.
- **The map's tiles, fonts and icons come from OpenFreeMap's public servers**, as `apps/web/src/basemap-style.json` names them.

## Tables

- **The tables are the numbered SQL files in `packages/db`**, named `<number>_<name>.sql`.
- **`pnpm db:setup` applies them by hand** to the database `DATABASE_URL` names: every file that database doesn't have yet, lowest number first, each in its own transaction. The table `applied_sql_files` remembers them.
- **A file that has been applied is never edited.** A change is a new file.
- **Nothing applies them when a process starts.**

## The legacy import

`pnpm legacy-import` is run by hand. It writes the legacy logger's rows to the record as observations, one for each fix, and rebuilds the listings, which the legacy logger never stored. It writes no blind spots.

- **It reads three tables**: `ring_history` and `ring_archive` in the Postgres `LEGACY_DATABASE_URL` names, and the `ring_history` of the 2026-01-18 backup in the one `RESTORED_DATABASE_URL` names. A row that two of them hold is taken once.
- **It opens both read-only** and writes to neither.
- **It can be run again.** It reads on from the last legacy row it wrote an observation for, and writes what one run over all the rows would have written. With no new legacy rows it writes nothing.
- **It stops where the logger's record begins**: at the logger's first observation, the start of its first blind spot or its last successful poll, whichever is first. No legacy row from then on is read.

## The derivation

`pnpm derive 2025-09-25 2026-09-13` is run by hand. It derives the trips of every service day in the range from the record: one row per departure, saying whether a vehicle drove it. With one day it derives that day.

- **It replaces those days' trips**, in one transaction, so it can be run again. A day with no timetable gets none.
- **A tracked trip gets its stop passages**: one row per stop in its line's order, with its position there, counted from 0, the stop's id, when its vehicle reached it, 40 m before it along the path, and when it departed, 40 m after. Each time is taken between the two fixes around it, and isn't given when they are over 60 s apart. The first stop has only a departed time and the last only a reached one, the trip's arrival. A trip lost to the garage keeps none from after the first fix of its vehicle's stay there. They are replaced with their trips.
- **It reads the record and never writes to it.**
- **It refuses a service day that hasn't ended**, whose record isn't whole yet.
- **A blind spot that is still open counts**, from the last successful poll, though it has no row yet.
- **It derives each day on its own**, from 06:00 with nothing carried over but the listings open then. The rules are in `apps/backend/src/trips`, and take the record one row at a time, with no lookahead.
- **It declines a start that never confirmed**: one whose vehicle was never seen past its line's 3rd stop, and that nothing took back. That start is no trip, and its departure is stored as one no vehicle started.
- **It prints a line for each line**: its departures, how many are tracked, and of those how many arrived and how many were lost, then the ghost buses and the blind ones. Under them come the leave-events the start rule refused because the windows of two lines held them.

## Tests

Tests run on Vitest and sit next to the code as `*.test.ts`, or `*.test.tsx` in the page. `pnpm test apps/logger` runs one folder's.

The page's tests render the whole page in jsdom, with `fetch` answering as the backend and a stand-in for the map library, which needs WebGL.

A test that needs Postgres gets a database of its own, with every numbered SQL file applied:

```ts
import { createTestDatabase } from '@ring/db/testing'
import type { TestDatabase } from '@ring/db/testing'

let db: TestDatabase

beforeAll(async () => {
  db = await createTestDatabase()
})

afterAll(async () => {
  await db.drop()
})
```

- `db.sql` is a postgres.js client on it, and `db.url` is its address for code that opens its own connection.
- The database is named `ring_test_` and a random id, and is made on the server `DATABASE_URL` points at, so that role must be allowed to create databases. The database `DATABASE_URL` names is itself left alone.
- `createEmptyDatabase` from the same place makes one with no SQL file applied, for a test that makes up another Postgres than ours, such as a legacy one.
- `@ring/db/testing` is for tests only. `apps/logger` and `apps/backend` have `@ring/db` as a dev dependency, and nothing they run imports it.
