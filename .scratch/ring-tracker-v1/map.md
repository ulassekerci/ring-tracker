# Ring Tracker v1

Label: wayfinder:map

## Destination

A spec, ready to build from, at `.scratch/ring-tracker-v1/spec.md` for v1: a public, mobile-first web map of METU rings showing tracked vehicles, ghost buses and arrival estimates at stops. It is fed by a new logger (plus a one-time import of the legacy logs) and a ghost-bus predictor chosen by replaying those logs.

## Notes

- **Domain**: use the vocabulary in `CONTEXT.md` (Line, Section, Stop, Out-and-back, Departure, Trip, Stop passage, Service day, Service time, Default schedule, Temporary schedule, Holiday, Semester, Vehicle, Tracker, Upstream, Listing, Assigned bus, Continuing bus, Expected vehicle, Unmatched vehicle, Ghost bus, Positioning run, Fix, Observation, Blind spot, Arrival estimate).
- **Skills**: grilling tickets call `grilling` and `domain-modeling`; research tickets call `research`; prototype tickets call `prototype`.
- **Stack**: TypeScript, Hono, pnpm, luxon, turf, postgres.js, Postgres. Deployed with Dokploy on the user's Oracle server.
- **Settled while charting**
  - Departures are never cancelled: the schedule is sparse but reliable. Any departure in progress with no tracked trip is a ghost bus.
    - Mor Ring's 00:30 runs every weekday night, but upstream never lists it, so it is a ghost bus every time.
  - A trip almost always has either full tracking or no data at all. Losing tracking mid-trip is rare.
  - Holidays get reduced service, announced by email and different every time.
    - On holidays show live data only: no ghost buses, no arrival estimates.
    - The same applies to days an `unknown` temporary schedule covers.
  - The default schedule hasn't changed over the logged year.
    - Temporary schedules (summer school, semester breaks) fully replace it for a date range.
    - Not every break gets an announcement (unknown schedule).
  - The stop minutes that used to be in `lines.json` were the user's guesses, so stop timing has to come from the logs.
  - Gri Ring Sabah and Gri Ring Akşam share `#737373` but are separated by schedule. The upstream color itself is unreliable, though:
    - On summer weekends gray trips carried Sarı-Kırmızı or Mor colors (see [How accurately does the timetable alone place a bus?](issues/03-timetable-baseline-accuracy.md)).
    - On 2026-02-12 Mor trips carried Lacivert's color.
    - In Nov 2025–Jan 2026 a ring bus on a temporary extra service with its own route carried Sarı-Kırmızı's color (see [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](issues/09-sari-kirmizi-1705-winter.md)).
    - On 2026-05-08, 05-13 and 06-01 Kahverengi and Mor buses at A1 Kapısı carried Lacivert's color on default weekdays, where Lacivert does run, so the color rule threw them out as mid-route passes. This is the only pattern where a wrong color changed a decision (see [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md)).
  - v1 includes arrival estimates at stops: they come almost free from the predictor.
- **Static data**: `data/` holds everything the code reads:
  - `lines.json` (route data), `schedule.json`, `stops.json`, `vehicles.json`, `semesters.json`, and `geojson/` for section paths and the campus and garage polygons.
  - It moves into the monorepo when pnpm is set up.
- **Upstream**: `docs/upstream.md`.
- **Legacy logs**: read-only, never write. Connection string is in `.env` as `LEGACY_DATABASE_URL`.
  - `ring_history` (about 856K rows, 2025-09-25 onward, still logging) holds trips. A daily cleaner moves unusual trips to `ring_archive` (about 106K rows); its rules are in [legacy-cleaner.ts](assets/legacy-cleaner.ts).
  - Some rows were deleted outright. On 2026-01-28 the user re-segmented the trips (the old trip detection was bad) and deleted odd ones with a script. Broken trips were also fixed or deleted by hand at times. Apart from that script, ids are missing only on 2025-09-25..26 and 2026-02-08..16 ([deleted_rows.py](assets/jan-18-backup/deleted_rows.py) → [output](assets/jan-18-backup/out/deleted_rows.txt)).
  - A 2026-01-18 backup is restored at `RESTORED_DATABASE_URL`, also read-only: `ring_history` only, 2025-09-25 to 2026-01-17, with the old trip_ids. It has 57K rows the tables no longer do, including every garage and off-campus row of those months.
  - One `trip_id` is one trip by one vehicle. `service_time` is seconds since 06:00 Europe/Istanbul. `timestamp` is poll time in UTC. `fix_ts` exists only from 2026-08-03. `lat`/`lng` are strings.
  - Stale fixes aren't a concern: upstream drops a dead tracker within a few minutes.

## Decisions so far

<!-- the index: one line per closed ticket, enough to judge relevance, then zoom the link for the detail the ticket holds -->

- [How reliably can a logged trip be matched to its departure?](issues/01-trip-departure-matching.md): reliably (0.38% unmatched) by detecting when a vehicle leaves the first stop and pairing in order with departures, not by legacy trip ids. Gray trips never overlap, but gray must be recognised from the schedule, not the color.
- [How common are ghost buses, and are they whole days or scattered trips?](issues/02-ghost-bus-frequency.md): common, 31% of departures. They come as one vehicle's dead tracker for a shift or a whole day, and mid-trip loss is rare. The logger was down 2026-01-18 to 02-07.
- [How accurately does the timetable alone place a bus?](issues/03-timetable-baseline-accuracy.md): p90 about 2 km and 6.4 min, growing through the trip. The timetable runs too slow and does much worse outside semesters. A historical profile from a matching period cuts Sarı-Kırmızı error by about a third.
- [What shape should the schedule file have?](issues/04-schedule-file-shape.md): route data (`data/lines.json`) is kept apart from `data/schedule.json`. The schedule file holds:
  - a default and non-overlapping temporary schedules, each with weekday and weekend blocks of HH:MM departures by line id
  - holidays as date ranges, with each arife counted as a whole day

  A holiday beats a temporary schedule, which beats the default. An `unknown` temporary schedule marks service that ran on a timetable nobody has.
- [What should the new logger store?](issues/05-logger-storage.md): observations (one row per new fix, in upstream's fields, polled every second), listings and blind spots, all kept forever. Trips (one per departure: tracked, ghost bus or blind) and stop passages are derived from them nightly. Assigned buses are live only.
- [Which ghost-bus predictor, and what accuracy is good enough?](issues/06-ghost-bus-predictor.md): one predictor for tracked trips, ghost buses and departures not yet started. It learns stop-to-stop times from past tracked trips of the same line, semester status and time of day, and gives the map an estimate, a p10–p90 range and a trip count. A departure with no expected vehicle is a ghost bus from its departure time. A walk-forward replay decides, per line and semester status, whether ghost-bus estimates show (arrival p90 ≤ 4 min, position p90 ≤ 1.5 km) and how far ahead tracked ones do (≤ 2 min up to 10 min ahead, ≤ 4 min beyond; otherwise stops left).
- [How should ghost buses and arrival estimates look on the map?](issues/07-ghost-bus-map-ux.md): a full-screen map of stop dots and vehicle pins, no route lines, no labels. A tracked bus is a pin in its section colour, a ghost bus is a pin at its section color with a ghost icon at its likely spot, a waiting bus is a ⏱ at the garage, an unmatched vehicle is a grey "?" while it is outside the garage on campus. A stop opens a sheet of its next buses: tracked shows one number with "usually 2–3 min", a ghost bus leads with the range and "probably between A and B", every remaining departure of the day is listed. A pin opens a sheet about that bus (plate, make, doors; "Unknown Ring" for an unmatched vehicle; for a ghost bus "p10–p90 ±1.4 min") and draws what is left of its route. Words, not percentiles; "departed", never "left". Prototype on branch `prototype/ghost-bus-map-ux`.
- [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](issues/09-sari-kirmizi-1705-winter.md): no. The ~17:00 starts in Nov 2025–Jan 2026 were runs of a temporary extra service, which flagged as Sarı-Kırmızı and got in through the start rule's 350 m allowance. The default schedule keeps 17:05 and the matching window stays [−3, +10].
- [How often does the expected-vehicle rule get ghost buses wrong?](issues/10-expected-vehicle-accuracy.md): in Spring and Summer School 2026 it called 3.6% of departures ghost buses that a vehicle then started, for about a minute each, and missed 2.7%, mostly for the whole window. Ghost buses show from the departure time. The garage wait stays 3 min. The rule needs no upstream colors. The misleading state is a waiting or continuing bus after its departure time.
- [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](issues/12-sari-kirmizi-geometry.md): no, and `data/geojson/` is unchanged. All five lines draw those roads identically, and the fixes the 80 m filter dropped sit p50 2 m from the path. The projection's forward-only window jumps across the out-and-backs at doguYurtlar and havacilik, then drops every fix on the stretch the bus is really driving: 96.7% of dropped fixes are behind the window, and the true off-route rate is 0.022%, not 2.398%. Gaps over 60 s fall 38% once they are kept. Affects every line, not just Sarı-Kırmızı.
- [Should a trip's start require a fix within 150 m of the first stop?](issues/13-trip-start-near-first-stop.md): yes, and the 350 m first-poll allowance is dropped, live and in the import alike. The garage polygon reaches within 220 m of `a2Metro`, so the old allowance could not tell the first stop from the garage. Strict costs 4 of 3,763 real trips from Feb 2026 and rejects all 17 positioning runs. Live commits a start when the vehicle leaves the 150 m radius; the 60% check stays nightly. The import unions the 2026-01-18 backup's rows, which cuts Sep 2025–Jan 2026 rejections from 334 to 3.
- [How do the legacy logs get into the new schema?](issues/08-legacy-import.md): load the union of the 2026-01-18 backup, `ring_history` and `ring_archive` as observations keyed on the legacy `id`, merged to one per fix (`fix_ts` where it exists, identical position before), then let the nightly derivation do the rest — no legacy-specific trip rules. Listings are inferred with a 330 s split, and stay coarser than live ones. Blind spots come from the id holes left after the union, bracketed by the neighbouring rows' timestamps, plus a hand list in `data/` holding one range (2026-01-18..02-07); deleted rows count as a blind spot with their own reason. After 2026-02-16 the record has no holes. Re-runnable and incremental, stopping where the new logger's record begins.
- [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md): by the departure window, then the vehicle's own open trip, then plain road geometry — no color anywhere. Over the logged year **no start changes line group** against the color rule, invented trips fall from 5 to 1 and 8 more departures are tracked. `doguYurtlar` is the only hard stop: sequencing explains 77 Sarı→Kırmızı section switches and fails 5 times a year, all of which the geometry rejects. Gray never shares a service day with Kahverengi or Mor. An out-of-window leave-event is a positioning run, never a trip. The geometry answers about 4 min after the confirm point, so live runs the schedule and sequencing only, and the nightly derivation and the import add it.
- [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](issues/14-listed-vehicle-not-driving.md): an expected vehicle that hasn't started loses its departure for good at +3 min if it is in the garage or over 1.5 km from the first stop, when it is back in the garage later, when upstream unlists a continuing bus that arrived back, or at window close. A start always wins. No plate lists: a listing that assigns nothing expects nothing. In the garage means from the first fix of a stay of at least 2 min inside the polygon, everywhere the polygon is used. Missed-ghost minutes fall from 1,101 to 520 for 4 more false ghost buses. A listed vehicle on no departure is an unmatched vehicle, a grey "?" titled "Unknown Ring".
- [Should the projection follow a bus through an out-and-back?](issues/17-turnaround-projection.md): yes, with one rule, fix by fix, live and nightly. `s` stays non-decreasing and each fix takes the earliest pass within 15 m, counting only passes heading the way the bus moved when it moved at least 15 m since the previous fix; failing that, the nearest within 80 m. Nothing is marked in `data/`. A stop sits on the first pass that has it on the right-hand side, so havacilik is on the way back on every line. The 60 s rule stays. Good fixes dropped fall from 14,793 to 929, and passages the old rule kept at havacilik and isaInbound had come out a median 52–152 s early.
- [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](issues/15-unexpected-vehicle-drives-departure.md): expect two more kinds of vehicle, without upstream colour.
  - An assigned bus is any listing opened 0–9 min before its departure, not 8 ± 1.
  - A continuing bus that is back from its trip and still listed is expected for the first departure after its return from the first stop it is nearest to, on any line.
  - False ghost buses fall from 178 to 55 and missed ones rise from 132 to 137, 82 + 556 wrong minutes.
  - Vehicles listed long before or after the departure time stay about-a-minute false ghost buses.
  - How a continuing bus that is back, or from another line, reads on the map goes to [How should the map show a waiting or continuing bus once its departure time has passed?](issues/16-waiting-bus-after-departure-time.md).

## Not yet specified

- **Live serving**: how the server polls upstream and pushes positions and estimates to phones; caching; expected client load.
  - Nothing derived is stored during the day, so the live side keeps today's state in memory: trips in progress, assigned buses, departures not yet due. How does it get that back from stored observations and listings after a restart?
  - A live start is committed when the vehicle leaves the 150 m radius, and two nightly-only checks can later decline it: the 60%-of-farthest-distance check and the trajectory geometry that decides a start's line. How the map takes a departure back from tracked to ghost bus mid-window is open.
  - The new logger closes a listing after 10 polls without the plate, but the expected-vehicle replay inferred listings with a 330 s split. A tracker that goes quiet for a few minutes may open a new listing live. Its vehicle can then lose the departure it was expected to drive, or be assigned one due in the next 9 minutes that it won't drive. Should a quick re-listing count as the same listing? The 40-min cap that closes an unfinished trip is tuned on the same 330 s inference. Both are measurable once the new logger runs.
- **Frontend**: framework and map library. The map prototype ran on MapLibre GL with the user's OpenFreeMap style and the user reviewed five rounds on it, but no ticket has chosen either.
- **Deployment**: service layout on Dokploy (logger, API, web, Postgres).
- **Repo layout**: the pnpm monorepo's packages, and where `data/` moves.
- **Losing tracking mid-trip**: how a tracked trip that upstream stops listing hands over to a ghost bus. Rare, but it happens. The predictor can carry on from the trip's latest stop passage. What's open is when the map switches, and how that reads.
- **Arrival estimate scope**: which stops show arrival estimates. How many departures ahead is settled by [How should ghost buses and arrival estimates look on the map?](issues/07-ghost-bus-map-ux.md): every remaining departure of the service day is listed at the stop. The predictor already covers tracked trips, ghost buses and departures that haven't started.
- **Keeping the replay current**: the replay decides per line and semester status which estimates show. History keeps growing, so a line that fails now may pass later. Does the check rerun, how often, and where do its results live for the live side to read?
- **Cutover**: running the new logger alongside the legacy one, then retiring the legacy one. The data boundary is settled ([How do the legacy logs get into the new schema?](issues/08-legacy-import.md)): the import stops at the instant the new logger's own record begins, so the two never write the same period. What's open is the operational side — how long both run, what gets compared while they overlap, and what has to hold before the legacy one is switched off.
- **Holiday experience**: how the map tells riders there are no predictions today, on holidays and on days whose timetable is unknown.
- **Missing temporary schedules**: when a break gets no announcement, the map keeps using the default. It shows ghost buses for departures that aren't driven until the user adds an entry. How does the user notice the drift?
- **Spec assembly**: pulling the decisions into `spec.md`.

## Out of scope

- User-facing history (travel-time stats, line reliability, day replays): v1 uses history only to feed the predictor.
- Predicting holiday service: holiday schedules, traffic and dwell times differ every time.
