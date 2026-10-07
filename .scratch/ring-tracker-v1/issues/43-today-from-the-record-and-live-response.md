# 43: Today from the record, and the live response

Status: ready-for-agent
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

- [ ] The backend starts in order: `data/`, then today rebuilt from the record from 06:00. A `data/` file that can't be loaded stops the start.
- [ ] Listings already open at 06:00 are read too.
- [ ] Until today is rebuilt it answers "not ready". `/health` is healthy only once today is rebuilt.
- [ ] One read takes every row after the last one it read from observations, listings and blind spots, asks which of the listings it holds open have closed, and takes the time of the last successful poll.
- [ ] The read runs on each Postgres notification and every 3 s regardless. A row whose notification was lost is picked up by the 3 s read.
- [ ] A row from before today's 06:00 is skipped.
- [ ] At 06:00 the service day rolls over and today starts empty.
- [ ] A decision the clock makes is decided on a rebuild as it was at that moment. Stopped and started mid-day, the backend serves the same response as one that ran all day.
- [ ] The backend never writes to the record.
- [ ] How long the rebuild takes on a full day's record is measured and reported. About a second is expected.

What the response holds:

- [ ] Each vehicle shown: its plate, where its latest fix is and when it was listed. A vehicle is shown while upstream lists it, it is outside the garage and it is inside the campus polygon.
- [ ] A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon.
- [ ] Every plate upstream lists is handled, also one `vehicles.json` doesn't have.
- [ ] Once the last successful poll is 10 s old, the backend treats every listing as closed, without waiting for the logger's row. No vehicle is shown, and the response says that upstream can't be reached. That field is sent only while it is true.
- [ ] It holds times, never values that depend on the clock: no fix age.
- [ ] Its types live in `packages/types`.

How it is served:

- [ ] The backend rebuilds and compresses the response at most once a second, only when something changed, and serves that copy from memory.
- [ ] It changes only on a new fix or a state change, the clock's included.
- [ ] An unchanged answer comes back with no body. The ETag is a weak one in double quotes, and the backend matches it ignoring the `W/` prefix.
- [ ] Every answer carries the backend's time in the `Date` header, an unchanged one too.
- [ ] The backend allows the origin `https://ringnerede.com` and exposes `Date`. A poll with no request header of the page's own needs no permission request first.
- [ ] Tests write made-up record rows into a local Postgres and read the response: a vehicle listed, moving, entering the garage, leaving the campus, unlisted; a blind spot; the roll-over at 06:00; a restart mid-day.
