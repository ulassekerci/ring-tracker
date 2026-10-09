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
- `@ring/db/testing` is for tests only. `apps/logger` and `apps/backend` have `@ring/db` as a dev dependency, and nothing they run imports it.
