# 40: Logger: observations and listings

Status: resolved
Blocked by: 37

## What to build

The logger polls upstream once a second and writes what it sees as it happens: one observation each time a vehicle has a new fix, and one row for each listing. After each write the map can show, it tells Postgres.

- It is its own app and shares no code with the backend.
- It reads nothing from `data/`.

Blind spots come with [41](41-logger-blind-spots-and-restarts.md).

Rules and numbers: [part 3](../spec.md#3-the-record), Polling, Observations, Listings, Notifications, Stopping and failing. Upstream is described in `docs/upstream.md`. Detail: [What should the new logger store?](05-logger-storage.md).

## Acceptance criteria

- [x] New SQL files create the observations and listings tables with the columns the spec lists, `legacy_id` included. Numeric fields are stored as numbers, and `stops` isn't stored.
- [x] Upstream is polled once a second. An empty body is a successful poll with no vehicles.
- [x] A non-200 answer, a connection failure, or a body that is neither empty nor a JSON array is a failed poll, and nothing is written for it.
- [x] One observation is written each time a vehicle has a new fix: its `ago` dropped, or another field changed, since its previous poll. A vehicle served again unchanged while its `ago` climbs writes nothing.
- [x] `timestamp` is the poll time and `plate` is upstream's `id`. `clr`, `key`, `addr` and `dir` are stored raw.
- [x] Every plate upstream lists is logged, also one `vehicles.json` doesn't have.
- [x] A listing's row is written at the first poll showing the plate, with `unlisted_at` empty. After 10 successful polls without the plate it is completed, with the last poll that showed it.
- [x] A vehicle that upstream drops and lists again has two listings.
- [x] A Postgres notification that carries nothing goes out after a new fix, a listing opening and a listing closing.
- [x] The logger exits at once on the stop signal.
- [x] A poll that can't be written to Postgres is lost. The logger holds nothing to write later, keeps polling, and reconnects by itself.
- [x] Tests feed made-up upstream answers through the logger into a local Postgres: the new-fix rule, an empty body, a listing closing on the 10th poll, and a vehicle listed again.
- [x] Run locally against upstream while buses are listed, its rows match what upstream served.

## Comments

- **The tables are `packages/db/401_observations.sql` and `402_listings.sql`**: the ticket's number, then which of its files.
  - `id` is an `integer` that Postgres counts up. postgres.js gives a `bigint` back as text, and the record grows by about a million rows a year. The legacy ids are integers too, the highest 1,087,353.
  - `timestamp`, `plate`, `lat` and `lng` can't be empty, and upstream's other fields can. No legacy row has an empty position or plate.
  - Every numeric field is `double precision`, `dir` too, so a number upstream gives with a fraction can't fail a write.
  - No index besides the two `id`s. The first ticket that reads by time adds its own. The review took out one on `timestamp` that nothing reads yet.
- **A poll's time is when upstream's answer has arrived**, not when it was asked.
- **A poll is written in one transaction**: its observations, the listings it opened and the ones it closed.
- **The first poll of a listing always writes an observation.** The new-fix rule compares a vehicle with its previous poll in the same listing. The user should know this one.
  - So a vehicle that upstream drops and lists again unchanged has one fix in two rows. The review set this against "one row each time a vehicle has a new fix".
  - The other way, a listing can open with no observation in it. A vehicle parked overnight is shown in the morning with every field as in the evening and a higher `ago`, though its tracker reported all night. Its next fix can be 300 s away.
  - Ticket 41 has the same choice to make for the vehicles still listed after a blind spot.
- **An `ago` upstream leaves out counts as 0** where two are compared.
- **An entry with no plate or no position is left out, and the rest of the poll is written.** The user should know this one too.
  - Such a plate gets no listing, and the poll is one without it. The review set this against "every plate upstream lists is logged". The other way is a `lat` and `lng` that can be empty, which everything reading a fix then has to expect.
  - Any other field that isn't what it should be is stored empty.
  - Of two entries with one plate in one answer, the later is kept.
- **The notification goes out on the channel `read_now`**, one for each poll that wrote anything, in the write's transaction. README names the channel. The nightly run can send on the same one.
- **A poll with nothing to write doesn't touch Postgres**, so it is successful while Postgres is down. Ticket 41 changes that, as it keeps the time of the last successful poll in Postgres.
- **A poll that can't be written leaves the logger as it was after the last poll it wrote.**
  - The next poll's fixes are compared with that one. The lost poll isn't one of the 10, and a listing it would have closed is closed by the next poll without the plate, with the same last poll.
  - postgres.js waits longer before each new try while Postgres is away, up to 20 s. That is turned off (`backoff: false`): with it, the first poll after 12 lost ones took over 5 s to write.
  - **Not handled: a Postgres that takes the connection and then says nothing.** The poll under way waits, and no other poll starts until it ends. postgres.js gives up connecting after 30 s, and a statement has no limit. The tests only cut the connection and refuse new ones.
- **One poll at a time.** A second that comes while a poll is under way has no poll of its own.
- **Upstream has 5 s to answer**, then the poll is a failed one. Node's fetch would wait 5 min. The number isn't the spec's.
- **`UPSTREAM_URL` is new and optional**: where the logger polls, upstream itself when it is left out. The test that starts the logger as a process needs it. `.env.example` has it.
- **`main.ts` prints a line when polls start failing, with what stopped them, and a line when they are successful again.** The spec leaves logging out of v1, so the two lines can go if they aren't wanted.
- **Node 26's fetch waits 2 s before it asks again over a connection that a Node HTTP server kept open.** The test's made-up upstream got its polls 0, 1.9 and 3.0 s in. It now closes each connection.
  - Real upstream doesn't show it: 120 polls with nothing in between were 999 to 1,002 ms apart, and took 28 to 381 ms each.
  - README asks for Node 24 and this machine has 26.7.0. Node 24 wasn't tried.
- **Run against upstream on 2026-10-08, 19:27 to 19:34**, through a proxy that saved every answer.
  - 418 polls, each answered with 200 and one vehicle, `06 DV 5326`, its `ago` between 0 and 1.2.
  - 21 new fixes were served and 21 observations written, every field the same. A row's `timestamp` is 1 to 31 ms after the proxy had the answer.
  - One listing, opened at the first poll and still open at the end. No listing closed during the run, so only the tests show a closing.
  - 416 of the 417 gaps between polls were 955 to 1,004 ms. The other was 1,999 ms: upstream took 1.7 s over one answer, so the next second had no poll.
- **Tests**: 28 in `apps/logger/src/`.
  - 27 feed made-up answers and a clock through `createLogger` into a test database.
  - 1 starts `src/main.ts` as a process against a made-up upstream over HTTP: three polls a second apart, the rows, and exit code 0 within 0.5 s of the stop signal while a poll waits for its answer.
  - Postgres stopping is a TCP proxy in front of the test database, which the test cuts and mends.
  - The whole suite passes, 151 tests, against a throwaway Postgres in Docker.
- **The review** found no rule broken. From it: the two "user should know" notes above, the index taken out, a poll's result checked in the tests, and a test for a closing that couldn't be written.
- **The legacy database was read**, read-only: the columns of `ring_history` and `ring_archive`, how many rows have an empty position or plate, the highest id, and the two newest rows.
