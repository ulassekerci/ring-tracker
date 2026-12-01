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

Runs on Node 26 and pnpm 11, as the tests and the images do. Older Node versions aren't tried.

```
pnpm install
cp .env.example .env
```

Then set `DATABASE_URL` in `.env` to your Postgres. Every command below reads `.env` at the repo root, except `pnpm check-data`, `pnpm dummy`, `pnpm typecheck` and the page's two. A variable already set in the shell wins over the file, and `pnpm dummy` takes `PORT` from the shell only. `.env` is not in git.

## Commands

| Command | What it does |
|---|---|
| `pnpm --filter logger start` | starts the logger |
| `pnpm --filter backend start` | starts the backend on `PORT`, or on 3000 |
| `pnpm --filter web dev` | starts the page at `http://localhost:5173` (`--port` changes it) |
| `pnpm --filter web build` | builds the page into `apps/web/dist` |
| `pnpm test` | runs every test |
| `pnpm test:local` | runs every test against the Postgres at `localhost:5432`, whatever `DATABASE_URL` says |
| `pnpm typecheck` | type-checks every folder |
| `pnpm db:setup` | applies the SQL files the database doesn't have yet |
| `pnpm check-data` | loads `data/` the way the backend does, and says what is wrong with a file it can't load |
| `pnpm legacy-import` | brings the legacy logs into the record, and prints what it read and wrote |
| `pnpm nightly-run [<first service day> [<last service day>]]` | the nightly run: derives service days' trips from the record with their stop passages and fixes, replays the last 365 days, and prints how each line's departures came out and what the replay found |
| `pnpm morning-check` | the 09:00 check: sends the user's phone an ntfy message for a timetable that isn't entered and for a nightly run that didn't finish |
| `pnpm dummy [<HH:mm>] [<service day>]` | starts a dummy backend on `PORT`, or on 3000, for the page at any hour: the route data from `data/`, and made-up buses on a service day's timetable from that time on, 12:15 of the latest weekday with a timetable when none is given. It reads no database |

The logger and the backend run as TypeScript with `node file.ts`, with no build step. So a relative import carries its extension (`./apply.ts`), and a type is imported with `import type`.

## The page and the backend

- **The page asks the backend at `http://localhost:3000` when started with `dev`**, and at `https://api.ringnerede.com` when built. `VITE_BACKEND_URL`, set in the shell, names another one for either.
- **The backend lets one origin read its answers**, `https://ringnerede.com`. For a page on your own machine, set `PAGE_ORIGIN=http://localhost:5173` in `.env`.
- **The backend reads the record from the Postgres `DATABASE_URL` names, and never writes to it.** It first loads history and the replay's results from the last finished nightly run there, then rebuilds today from the record. Until it has done both, every answer is "not ready", with status 503. It loads them again when a newer run finishes.
- **At 06:05 the backend starts the nightly run, and at 09:00 the 09:00 check**, each as its own process. See The nightly run and The 09:00 check.
- **The map's tiles, fonts and icons come from OpenFreeMap's public servers**, as `apps/web/src/map/basemap-style.json` names them.

## Tables

- **The tables are the numbered SQL files in `packages/db`**, named `<number>_<name>.sql`.
- **`pnpm db:setup` applies them by hand** to the database `DATABASE_URL` names: every file that database doesn't have yet, lowest number first, each in its own transaction. The table `applied_sql_files` remembers them.
- **A file that has been applied is never edited.** A change is a new file.
- **Nothing applies them when a process starts.**

## The images

The logger and the backend each build into an image of their own, from the repo root, as Dokploy builds them:

```
docker build -f apps/logger/Dockerfile -t ring-logger .
docker build -f apps/backend/Dockerfile -t ring-backend .
```

- **Each installs only its own app's dependencies**, from the one lockfile, with the pnpm that `packageManager` names. Both run on Node 26, as the user `node`.
- **Nothing that differs between machines is built in.** Each reads its addresses from the container's environment: `DATABASE_URL` for both, `UPSTREAM_URL` for the logger when it is set, and for the backend `NTFY_URL`, `LEGACY_DATABASE_URL` and `RESTORED_DATABASE_URL`, with `PAGE_ORIGIN` and `PORT` when they are set. `.dockerignore` keeps `.env` out of every build.
- **The logger's image holds the logger alone.** Node is the container's first process, so Docker's stop signal reaches the logger, which exits at once: `docker stop` returns in about 0.2 s.
- **The backend's image holds the backend, `data/` and the commands.** A command is typed in the container's terminal as on the laptop, such as `pnpm nightly-run 2025-09-25 2026-09-13`. With no `.env` there, each first prints ".env not found. Continuing without it."
- **The backend's health check asks `/health` every 5 s**, which is healthy once today is rebuilt. A backend that can't read a table it needs turns unhealthy after a minute and three more checks, and one that can't load `data/` exits as it starts. Neither is ever healthy.

A container reaches a Postgres on your own machine at `host.docker.internal`:

```
docker run --add-host=host.docker.internal:host-gateway -e DATABASE_URL=postgres://postgres@host.docker.internal:5432/ring_dev ring-logger
```

## The legacy import

`pnpm legacy-import` is run by hand. It writes the legacy logger's rows to the record as observations, one for each fix, and rebuilds the listings, which the legacy logger never stored. It writes no blind spots.

- **It reads three tables**: `ring_history` and `ring_archive` in the Postgres `LEGACY_DATABASE_URL` names, and the `ring_history` of the 2026-01-18 backup in the one `RESTORED_DATABASE_URL` names. A row that two of them hold is taken once.
- **It opens both read-only** and writes to neither.
- **It can be run again.** It reads on from the last legacy row it wrote an observation for, and writes what one run over all the rows would have written. With no new legacy rows it writes nothing.
- **It stops where the logger's record begins**: at the logger's first observation, the start of its first blind spot or its last successful poll, whichever is first. No legacy row from then on is read.

## The nightly run

The nightly run derives service days' trips from the record: one row per departure, saying whether a vehicle drove it. Then it replays the last 365 days, which decides which lines show estimates. The backend starts it at 06:05 each day, and `pnpm nightly-run` runs it by hand.

- **It derives the service day that just ended, and every past one that was never derived or whose timetable has changed since.** The past ones go back to the day of the record's first row. A day from before it that was derived by hand counts too, and the days between the two don't.
- **Each day it derives keeps a fingerprint**, which is what the day was derived with: `holiday`, `unknown`, `no departures`, or the day's departure list, such as `blue 18:00 18:30; yellow-red 09:00`. A past day whose fingerprint no longer matches `data/` is derived again. So a late edit to a temporary schedule, a holiday or the semester dates is picked up by the next run, for the days it changes only.
- **A changed path, stop, polygon or rule changes no fingerprint**, so past days stay as they were derived. After such a change, run it by hand over all history.
- **By hand for a range**, `pnpm nightly-run 2025-09-25 2026-09-13` derives every day from the first to the last, whatever its fingerprint, and no other day. With one day it derives that day. With no day it is the run the backend starts.
- **One transaction holds everything a run writes**: the trips, stop passages and fixes of the days it derived, replacing what was there, each day's fingerprint, the replay's results, and a row saying when the run finished. A run that crashes or is cut off writes nothing, and the next run makes up its days. A day with no timetable gets no trips.
- **It sends a Postgres notification when it finishes**, on the channel the logger notifies on.
- **The backend's timer fires at 06:05 on campus, and then only.** A backend that starts after 06:05 starts no run that day, and the next night's run makes the day up. The run is its own process: the backend keeps answering while it runs, and a run that crashes doesn't take the backend down. What the run prints goes where the backend's own output goes.
- **A tracked trip gets its stop passages**: one row per stop in its line's order, with its position there, counted from 0, the stop's id, when its vehicle reached it, 40 m before it along the path, and when it departed, 40 m after. Each time is taken between the two fixes around it, and isn't given when they are over 60 s apart. The first stop has only a departed time and the last only a reached one, the trip's arrival. A trip lost to the garage keeps none from after the first fix of its vehicle's stay there. They are replaced with their trips.
- **A tracked trip keeps its fixes too**, in the table `trip_fixes`, for the replay to estimate it from: one row per trip, with each fix's time and how far along its line's path the trip was then, in metres. They run from its leave-event on. A fix off the path isn't kept, and a trip lost to the garage keeps none from after the first fix of its vehicle's stay there. Like stop passages they are of the path as it was when the day was derived, and are replaced with their trips.
- **It reads the record and never writes to it.**
- **It refuses a service day that hasn't ended**, whose record isn't whole yet.
- **A blind spot that is still open counts**, from the last successful poll, though it has no row yet.
- **It derives each day on its own**, from 06:00 with nothing carried over but the listings open then. The rules are in `apps/backend/src/trips`, and take the record one row at a time, with no lookahead.
- **It declines a start that never confirmed**: one whose vehicle was never seen past its line's 3rd stop, and that nothing took back. That start is no trip, and its departure is stored as one no vehicle started.
- **It prints the days it derived, and a line for each line**: its departures, how many are tracked, and of those how many arrived and how many were lost, then the ghost buses and the blind ones. Under them come the leave-events the start rule refused because the windows of two lines held them.
- **Then it replays the last 365 service days**, up to the one that just ended, from scratch. Each tracked trip in them is scored twice, estimated from the tracked trips of earlier days only. As a ghost bus: on its arrival at each stop it reached, as if its tracker had died at departure. As a tracked bus: from each of its fixes, on its arrival at each stop it reached after the fix. A run by hand replays too.
- **An estimate comes from a profile**: how long after the departure time past trips got to each stop, with the median as the estimate. The trips that count are the tracked trips of the same line and semester status from the 182 days before, or all of that status when those are fewer than 8. Of them, the ones that departed within 30 min of the departure's service time count, or the 8 nearest when those are fewer than 8. With no past trip in its semester status a trip has no profile, and isn't scored. The rules are in `apps/backend/src/predictor`.
- **A tracked bus is estimated from its latest fix**: the fix's time, plus the profile's median time from where the bus is to the stop, times its vehicle's pace. An estimate is up to 10 min ahead when it puts the stop at most 10 min after the fix.
- **The pace is how fast the vehicle is driving against the profile.** It reads the trip's stop passages so far, and those of the vehicle's earlier trips that service day, on any line. Each two of a trip's times that follow each other are a pair, which took `o` seconds against `p` in the trip's own profile. `o` is clipped to between `p/3` and `3p`, and a pair counts half as much for every 30 min since: `w`. The pace is `(Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`. The prior is the vehicle's pace on the line over the 7 service days before, from the pairs within 60 min of the departure's service time: `(Σ o + 30 min) / (Σ p + 30 min)`. The pace is 1 until 5 min of profile time has been read, that day or in the 7 days before.
- **A tracked bus's estimate and a ghost bus's come with a range**, built outward from the estimate, from how far the profile's trips are spread: the 10th, 50th and 90th percentiles of their time to the stop. A ghost bus's is counted from the departure time, and runs from the estimate minus `f_low × (p50 − p10)` to the estimate plus `f_high × (p90 − p50)`. A tracked bus's is counted from the latest time of a stop passage it is known to have made, read trip by trip, and both sides are stretched by the pace. A range never starts before now or ends before the estimate. A stop where under 5 past trips have those times has no range, and the factors aren't fitted on it.
- **The replay fits the factors `f_low` and `f_high`** on the arrivals of the trips it scored, so that each end of the range misses one arrival in ten: for a ghost bus's estimates and for a tracked bus's, per line and semester status, and apart for estimates up to 10 min ahead and for those beyond. A ghost bus's are counted from its departure time, so a stop its profile puts 15 min into the trip is beyond. A line and semester status with under 30 trips in a horizon gets the pooled factors, fitted on every line and status as one. A factor is never under 0, and is 1 where it has nothing to be fitted on.
- **The replay's results are the table `replay_results`**: one row per line and semester status, with how many trips it scored, whether the line's estimates show there, and the factors that apply to it. A line starts showing estimates at 30 scored trips, and stops only under 20. Each run replaces every row.
- **It prints the replay's days, and a line for each line in semester and out of it**: its scored trips, the 90th percentile of their arrival errors as ghost buses, the same as tracked buses for estimates up to 10 min ahead and for those beyond, and whether its estimates show. A second table has the factors of each, marked where they are the pooled ones, and the share of arrivals inside the range. Then how long the replay and the whole run took.
- **Once the run has finished, it sends an ntfy message for each line and semester status that starts or stops showing estimates**, and prints it: "Kahverengi Ring starts showing estimates in semester, with 30 scored trips." A run that changes nothing sends nothing. A message ntfy doesn't take is printed as not sent, and the run has still finished. The messages go where the 09:00 check's do.

## The 09:00 check

The 09:00 check sends the user's phone a message through ntfy for what needs doing by hand, and prints each message it sent. The backend starts it at 09:00 each day, as its own process, and `pnpm morning-check` runs it by hand.

- **The messages go to the address with its topic that `NTFY_URL` names**, as do the nightly run's. Neither is in the repo. With `NTFY_URL` left out, each message is printed as not sent, so leave it out of a `.env` you run by hand with. A message ntfy doesn't take is printed as not sent, the other is still sent, and the check exits with 1, which the backend prints as a failure.
- **No timetable.** It looks at today and tomorrow. When either is out of semester with no holiday and no temporary entry, it sends one message naming the stretch of such days the first of them is in: "No timetable for Sat 20 Jun – Sun 12 Jul. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only."
  - The stretch runs from the day after the last semester or temporary entry before it ends, to the day before the next one starts. A holiday inside it doesn't end it, and one at either end isn't named in it.
  - With no semester or temporary entry after it, it has no end, and the message begins "No timetable from Sun 20 Jun on." So the message also comes when next year's semester dates are missing.
  - It comes the morning before the stretch, then every morning inside it, until an entry covers it.
- **The nightly run didn't finish.** When no nightly run has finished since 06:00 that day, by the timer or by hand, it sends "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.", with the last service day the history holds. With no finished run at all, the second sentence is "No run has finished yet, so the map shows no estimates."
- **The timetable message is sent before Postgres is read**, from the files alone, so a Postgres that can't be read doesn't hold it back.
- **It runs in about 0.4 s and peaks at about 110 MB**, measured on the imported record.
- **The backend's timer fires at 09:00 on campus, and then only**, as the nightly run's does at 06:05. A backend that starts after 09:00 starts no check that day. A check that crashes doesn't take the backend down. What the check prints goes where the backend's own output goes.

## Tests

Tests run on Vitest and sit next to the code as `*.test.ts`. The page's sit apart, as `*.test.tsx` in `apps/web/src/test/`. `pnpm test apps/logger` runs one folder's.

The page's tests render the whole page in jsdom, with `fetch` answering as the backend and a stand-in for the map library, which needs WebGL. Animation frames run on `setTimeout` there (`apps/web/src/test/support/frames.ts`, a setup file), so a gliding pin moves by a test's fake timers. Sheets don't animate there (`apps/web/src/test/support/motion.ts`): one opens or closes a frame later.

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
- A test that runs a command or the backend sets `NTFY_URL` to nothing, so that `.env` doesn't give it. One that sends gets a stand-in for ntfy from `apps/backend/src/test/ntfy.ts`, and one that sets the clock of a process gets it from `apps/backend/src/test/clock.ts`.
- `@ring/db/testing` is for tests only. `apps/logger` and `apps/backend` have `@ring/db` as a dev dependency, and nothing they run imports it.
