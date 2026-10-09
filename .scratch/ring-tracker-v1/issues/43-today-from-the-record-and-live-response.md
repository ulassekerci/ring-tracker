# 43: Today from the record, and the live response

Status: resolved
Blocked by: 38, 41

## What to build

The backend holds today in memory and serves it as the live response.

- **At start-up** it loads `data/`, then rebuilds today from the record from 06:00.
- **While it runs** it reads the record on each Postgres notification and every 3 s regardless.
- **It saves no copy of today.** A restart rebuilds the same state from the record.
- **The live response** is one copy of the whole network, the same bytes for every phone.

Until departures and trips exist, every listed vehicle is an unmatched vehicle. So the response holds the vehicles shown and whether upstream can't be reached. Later tickets add departures, lines and the day to the same response, and history to the start-up.

Rules and numbers: [part 6](../spec.md#6-live-rules), Start-up and reading the record, Unmatched vehicles, and the first lines of Across a blind spot; [part 7](../spec.md#7-the-two-responses-and-the-page), Who does what and The live response; [part 4](../spec.md#4-derivation), In the garage; [part 8](../spec.md#8-processes-tables-and-deploys), How the logger and the backend talk. Detail: [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

Start-up and reading:

- [x] The backend starts in order: `data/`, then today rebuilt from the record from 06:00. A `data/` file that can't be loaded stops the start.
- [x] Listings already open at 06:00 are read too.
- [x] Until today is rebuilt it answers "not ready". `/health` is healthy only once today is rebuilt.
- [x] One read takes every row after the last one it read from observations, listings and blind spots, asks which of the listings it holds open have closed, and takes the time of the last successful poll.
- [x] The read runs on each Postgres notification and every 3 s regardless. A row whose notification was lost is picked up by the 3 s read.
- [x] A row from before today's 06:00 is skipped.
- [x] At 06:00 the service day rolls over and today starts empty.
- [x] A decision the clock makes is decided on a rebuild as it was at that moment. Stopped and started mid-day, the backend serves the same response as one that ran all day.
- [x] The backend never writes to the record.
- [x] How long the rebuild takes on a full day's record is measured and reported. About a second is expected.

What the response holds:

- [x] Each vehicle shown: its plate, where its latest fix is and when it was listed. A vehicle is shown while upstream lists it, it is outside the garage and it is inside the campus polygon.
- [x] A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon.
- [x] Every plate upstream lists is handled, also one `vehicles.json` doesn't have.
- [x] Once the last successful poll is 10 s old, the backend treats every listing as closed, without waiting for the logger's row. No vehicle is shown, and the response says that upstream can't be reached. That field is sent only while it is true.
- [x] It holds times, never values that depend on the clock: no fix age.
- [x] Its types live in `packages/types`.

How it is served:

- [x] The backend rebuilds and compresses the response at most once a second, only when something changed, and serves that copy from memory.
- [x] It changes only on a new fix or a state change, the clock's included.
- [x] An unchanged answer comes back with no body. The ETag is a weak one in double quotes, and the backend matches it ignoring the `W/` prefix.
- [x] Every answer carries the backend's time in the `Date` header, an unchanged one too.
- [x] The backend allows the origin `https://ringnerede.com` and exposes `Date`. A poll with no request header of the page's own needs no permission request first.
- [x] Tests write made-up record rows into a local Postgres and read the response: a vehicle listed, moving, entering the garage, leaving the campus, unlisted; a blind spot; the roll-over at 06:00; a restart mid-day.

## Comments

- **The live response is `GET /live`.** Its types are `LiveResponse`, `LiveVehicle` and `LiveTime` in `packages/types/src/index.ts`.
  - `vehicles` holds each vehicle shown: `plate`, the `lat` and `lng` of its latest fix, and `listedAt`. They come in the order of their plates, so the same today always makes the same bytes.
  - **A time is ISO 8601 with Turkey's offset from UTC, to the whole second**: `2026-10-08T09:00:00+03:00`. The user asked for it on 2026-10-09, so that a response reads as a clock on campus does.
    - It was whole seconds since 1970 before. The spec doesn't say how a time is written, and ticket 44's page reads this.
  - `upstreamUnreachable` is `true` while upstream can't be reached, and is not sent otherwise.
  - With seven vehicles it is 770 bytes, and 262 gzipped. With times as seconds it was 651 and 243.
- **"Not ready" is status 503 with the text `not ready`, on every path**, `/network` too, until the first successful read of the record. The page already asks for the route data again every 3 s on such an answer.
- **The route data is `GET /network`.** It was `/route-data` until 2026-10-09, when the user asked for the new name. Its types and the files keep the words route data.
- **`main.ts` needs `DATABASE_URL`** and stops without it. It loads `data/`, starts answering "not ready", and reads the record.
  - A backend that can't reach Postgres keeps running and stays not ready. It tries again every 3 s and says so in its log once.
- **One read is one read-only transaction**, so its five queries see the record at one time: a listing and the fix written with it come together.
  - It keeps the id of the last row it read from each table. The first read takes every row from 06:00 on.
  - **Observations come in the order of their polls' times**, so a rebuild takes the day in time order, also where an import wrote a row later than it happened.
  - **A running backend misses a row committed after a row with a higher id was read**, until a restart. The user should know this one. The logger can't write such a row, as it has one connection. The import can, and the switch restarts the backend after it.
  - **A read has a time limit of 3 s.** While Postgres is starting, postgres.js keeps a query waiting without a word. A late read counts as failed, and the next read waits for the same answer, so no row is read twice or passed over.
  - A lost connection is tried again after 1 s. The connection that listens does that by itself, and the 3 s read has the rows of the notifications lost meanwhile.
  - **The backend's connections are read-only**: Postgres refuses a write on them. A test compares the record's rows before and after.
- **`431_observations_timestamp.sql` is new**: an index on the observations' poll time, for the rebuild. The user should know this one.
  - An existing database needs `pnpm db:setup` once. Without the index the backend works, and the rebuild is slower.
- **The rebuild took 280 to 295 ms** over five starts, as the backend's log says it: `backend: today rebuilt from 11159 rows of the record in 282 ms`. From the start of the process it was 730 to 775 ms.
  - The record was made up: 11,000 observations of today, on top of 400 days of history with 2,200,000 observations and 60,000 listings.
  - Without the index it took 435 to 464 ms.
  - It was measured on this machine, with 4 cores, Node 26.7 and Postgres 17 in Docker. It wasn't measured on the server.
  - The log's time is counted from the first read's start, so a rebuild slower than the 3 s limit is still timed whole.
  - A later read's query for the observations after the last one takes under 1 ms in Postgres.
- **Whether upstream can be reached is decided at each read**, also one that failed: the backend's clock against the last successful poll's time. The user should know this one.
  - The once-a-second refresh doesn't decide it. Between two reads the poll time the backend holds is up to 3 s old, and it would say "can't be reached" too early.
  - So the field turns true 10 to 13 s after the last successful poll.
  - With no row in `last_successful_poll` upstream can't be reached.
  - **A backend that can't read the record says the same after 10 s**, and shows no vehicle. The page can't tell the two apart.
  - Today's listings stay as the record has them. Once a poll is successful again the same vehicles show, until the logger's rows close their listings.
- **A stay in the garage** is a run of a vehicle's fixes inside the garage polygon, one after another. A listing that closes doesn't end it.
  - **A vehicle that drives in is shown for 2 more min**, at its fix in the garage. The user should know this one. Only then is the stay 2 min long.
  - The 2 min run on the clock, from the first fix's own time: its poll's time minus its `ago`. A parked vehicle needs no second fix.
  - A rebuild counts from the same fix, so it decides as the running backend did.
- **At 06:00 today drops every fix and every stay.** The open listings stay open.
  - A vehicle with an open listing shows again at its first fix of the new day.
  - **A vehicle parked in the garage over 06:00 is shown for 2 min from that fix.** The user should know this one. A restarted backend shows the same.
  - A read asked for before 06:00 and answered after it is taken into the new day: the clock is read when the answer is back.
  - A clock set back over 06:00 doesn't bring the day before back.
- **Blind spots are read, and nothing uses them yet.** The listings the logger closes at a blind spot's start and opens at its end are all the response needs.
- **`main.ts` refreshes the response every second.** It makes the JSON from today and the clock, and compresses it only when it differs from the copy served. The user should know this one.
  - So the JSON is made every second, and the compressing and the new ETag happen only on a change. A state the clock changes, such as the 2 min in the garage, is found by making it.
  - The first successful read refreshes at once.
  - A row is on a phone's next answer at most 1 s after it was read.
- **The ETag is made of the response's bytes.** Two backends with the same today serve the same ETag, so a phone answered by either during a deploy gets "unchanged".
- **Not asked for**: `Cache-Control: no-cache` and `Vary: Accept-Encoding` on the live response, and a plain copy for a client that doesn't take gzip.
- **Not done**:
  - The backend doesn't handle Docker's stop signal. The spec asks that of the logger only.
  - No test starts the process on a `data/` file that can't be loaded. That code is from before this ticket, unchanged.
  - No test asks as a browser does. That a poll needs no permission request follows from the page setting no header of its own.
- **`Today`, a stay, the live response and "not ready" are not in `GLOSSARY.md`.** They are the spec's words.
- **Tests**: 32 in `apps/backend/src/backend.test.ts` and 2 in `main.test.ts`. The whole suite passes, 236 tests, against a throwaway Postgres in Docker.
  - The 32 write made-up rows into a test database and read the response through the app. The backend's clock, its reads and its refreshes are driven by hand.
  - One closes the test database to new connections, as a stopped Postgres does, and opens it again.
  - The 2 start `src/main.ts` as a process on the real clock. Four notified fixes are each served within 1.5 s, and one with no notification within 4.5 s. With the notifications ignored, that test fails.
- **Checked by hand on 2026-10-09**, with curl against the backend started on the made-up record:
  - `/live` gave the seven vehicles, with `Date`, the weak ETag, and the allowed origin with `Date` exposed.
  - The ETag sent back without its `W/` got a 304 with no body, with `Date` and the same headers.
  - With `Accept-Encoding: gzip` the answer was the gzip copy, and unpacked to the same JSON.
  - `/health` and the route data answered 200 once today was rebuilt.
  - After the two changes the user asked for: `/live` gave `"listedAt":"2026-10-09T09:45:26+03:00"`, `/network` answered 200 and `/route-data` 404.
- **The review** found no rule broken. Against the spec it found three faults, each now a test:
  - The rebuild read the record in the order of its ids, where the spec has a restart put today back in time order.
  - A fix polled after 06:00 was lost when its read was asked for before 06:00.
  - The route data was answered before today was rebuilt.
  - Also from it: the garage uses the projection's `Fix`, `Today.from` and `Today.noteRead` are renamed, and the log's time is counted from the first read.
  - Left as it is: `gzip;q=0` counts as taking gzip. Both the reader and today keep which listings are open, each for its own use.
