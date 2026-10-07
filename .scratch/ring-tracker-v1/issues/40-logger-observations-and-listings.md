# 40: Logger: observations and listings

Status: ready-for-agent
Blocked by: 37

## What to build

The logger polls upstream once a second and writes what it sees as it happens: one observation each time a vehicle has a new fix, and one row for each listing. After each write the map can show, it tells Postgres.

- It is its own app and shares no code with the backend.
- It reads nothing from `data/`.

Blind spots come with [41](41-logger-blind-spots-and-restarts.md).

Rules and numbers: [part 3](../spec.md#3-the-record), Polling, Observations, Listings, Notifications, Stopping and failing. Upstream is described in `docs/upstream.md`. Detail: [What should the new logger store?](05-logger-storage.md).

## Acceptance criteria

- [ ] New SQL files create the observations and listings tables with the columns the spec lists, `legacy_id` included. Numeric fields are stored as numbers, and `stops` isn't stored.
- [ ] Upstream is polled once a second. An empty body is a successful poll with no vehicles.
- [ ] A non-200 answer, a connection failure, or a body that is neither empty nor a JSON array is a failed poll, and nothing is written for it.
- [ ] One observation is written each time a vehicle has a new fix: its `ago` dropped, or another field changed, since its previous poll. A vehicle served again unchanged while its `ago` climbs writes nothing.
- [ ] `timestamp` is the poll time and `plate` is upstream's `id`. `clr`, `key`, `addr` and `dir` are stored raw.
- [ ] Every plate upstream lists is logged, also one `vehicles.json` doesn't have.
- [ ] A listing's row is written at the first poll showing the plate, with `unlisted_at` empty. After 10 successful polls without the plate it is completed, with the last poll that showed it.
- [ ] A vehicle that upstream drops and lists again has two listings.
- [ ] A Postgres notification that carries nothing goes out after a new fix, a listing opening and a listing closing.
- [ ] The logger exits at once on the stop signal.
- [ ] A poll that can't be written to Postgres is lost. The logger holds nothing to write later, keeps polling, and reconnects by itself.
- [ ] Tests feed made-up upstream answers through the logger into a local Postgres: the new-fix rule, an empty body, a listing closing on the 10th poll, and a vehicle listed again.
- [ ] Run locally against upstream while buses are listed, its rows match what upstream served.
