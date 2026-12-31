# Ring Tracker v1

Label: wayfinder:map

## Destination

A spec, ready to build from, at `.scratch/ring-tracker-v1/spec.md` for v1: a public, mobile-first web map of METU rings showing tracked vehicles, ghost buses and arrival estimates at stops. It is fed by a new logger (plus a one-time import of the legacy logs) and a ghost-bus predictor chosen by replaying those logs.

## Notes

- **Domain**: use the vocabulary in `GLOSSARY.md` (Line, Section, Stop, Out-and-back, Departure, Trip, Start, Stop passage, Headsign, Service day, Service time, Default schedule, Temporary schedule, Holiday, Semester, Vehicle, Tracker, Upstream, Listing, Assigned bus, Continuing bus, Expected vehicle, Unmatched vehicle, Ghost bus, Positioning run, Fix, Observation, Blind spot, Arrival estimate).
- **Skills**: grilling tickets call `grilling` and `domain-modeling`; research tickets call `research`; prototype tickets call `prototype`.
- **Stack**: TypeScript, Hono, pnpm, luxon, turf, postgres.js, Postgres. Deployed with Dokploy on the user's Oracle server.
  - The page: React, Vite, Tailwind 4 and MapLibre GL 6 through react-map-gl, on Cloudflare Pages.
- **Settled while charting**
  - Departures are never cancelled: the schedule is sparse but reliable. Any departure in progress with no tracked trip is a ghost bus.
    - Mor Ring's 00:30 runs every weekday night, but upstream never lists it, so it is a ghost bus every time.
  - A trip almost always has either full tracking or no data at all. Losing tracking mid-trip is rare: 1–6% of tracked trips per line, except Gri Akşam at 22% (see [Do today's tracked trips improve ghost-bus estimates?](issues/11-same-day-adjustment.md)).
  - Holidays get reduced service, announced by email and different every time.
    - Until a holiday's timetable is entered, show live data only: no ghost buses, no arrival estimates.
    - The same applies to days an `unknown` temporary schedule covers, and to out-of-semester days that no temporary schedule covers.
  - The default schedule hasn't changed over the logged year.
    - Temporary schedules (summer school, semester breaks) fully replace it for a date range.
    - Not every break gets an announcement (unknown schedule).
  - The stop minutes that used to be in `lines.json` were the user's guesses, so stop timing has to come from the logs.
  - Gri Ring Sabah and Gri Ring Akşam share `#737373` but are separated by schedule. The upstream color itself is unreliable, though:
    - On summer weekends gray trips carried Sarı-Kırmızı or Mor colors (see [How accurately does the timetable alone place a bus?](issues/03-timetable-baseline-accuracy.md)).
      - In Summer School 2026 every Gri Akşam row carried Mor's color, and upstream ended each listing at `a1Kapisi` (see [How should the map show a tracked bus that loses its tracking mid-trip?](issues/23-tracking-lost-mid-trip.md)).
    - On 2026-02-12 Mor trips carried Lacivert's color.
    - In Nov 2025–Jan 2026 a ring bus on a temporary extra service with its own route carried Sarı-Kırmızı's color (see [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](issues/09-sari-kirmizi-1705-winter.md)).
    - On 2026-05-08, 05-13 and 06-01 Kahverengi and Mor buses at A1 Kapısı carried Lacivert's color on default weekdays, where Lacivert does run, so the color rule threw them out as mid-route passes. This is the only pattern where a wrong color changed a decision (see [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md)).
  - v1 includes arrival estimates at stops: they come almost free from the predictor.
- **Static data**: `data/` holds what the code reads about the ring service:
  - `lines.json` (route data), `schedule.json`, `stops.json`, `vehicles.json`, `semesters.json`, and `geojson/` for section paths and the campus and garage polygons.
  - It stays at the repo root and is copied into the backend's image.
- **Upstream**: `docs/upstream.md`.
- **Legacy logs**: read-only, never write. Connection string is in `.env` as `LEGACY_DATABASE_URL`.
  - `ring_history` (about 856K rows, 2025-09-25 onward, still logging) holds trips. A daily cleaner moves unusual trips to `ring_archive` (about 106K rows); its rules are in [legacy-cleaner.ts](assets/legacy-cleaner.ts).
  - Some rows were deleted outright. On 2026-01-28 the user re-segmented the trips (the old trip detection was bad) and deleted odd ones with a script. Broken trips were also fixed or deleted by hand at times. Apart from that script, ids are missing only on 2025-09-25..26 and 2026-02-08..16 ([deleted_rows.py](assets/jan-18-backup/deleted_rows.py) → [output](assets/jan-18-backup/out/deleted_rows.txt)).
  - A 2026-01-18 backup is restored at `RESTORED_DATABASE_URL`, also read-only: `ring_history` only, 2025-09-25 to 2026-01-17, with the old trip_ids. It has 57K rows the tables no longer do, including every garage and off-campus row of those months.
  - One `trip_id` is one trip by one vehicle. `service_time` is seconds since 06:00 Europe/Istanbul. `timestamp` is poll time in UTC. `fix_ts` exists only from the evening of 2026-08-02. `lat`/`lng` are strings.
  - Upstream keeps serving a dead tracker's last fix for 2–5 min before it drops the bus (see [How should the map show a tracked bus that loses its tracking mid-trip?](issues/23-tracking-lost-mid-trip.md)).

## Decisions so far

<!-- the index: one line per closed ticket, enough to judge relevance, then zoom the link for the detail the ticket holds -->

- [How reliably can a logged trip be matched to its departure?](issues/01-trip-departure-matching.md): reliably (0.38% unmatched) by detecting when a vehicle leaves the first stop and pairing in order with departures, not by legacy trip ids. Gray trips never overlap, but gray must be recognised from the schedule, not the color.
- [How common are ghost buses, and are they whole days or scattered trips?](issues/02-ghost-bus-frequency.md): common, 31% of departures. They come as one vehicle's dead tracker for a shift or a whole day, and mid-trip loss is rare. The legacy logs have no rows for 2026-01-18 to 02-07.
- [How accurately does the timetable alone place a bus?](issues/03-timetable-baseline-accuracy.md): p90 about 2 km and 6.4 min, growing through the trip. The timetable runs too slow and does much worse outside semesters. A historical profile from a matching period cuts Sarı-Kırmızı error by about a third.
- [What shape should the schedule file have?](issues/04-schedule-file-shape.md): route data (`data/lines.json`) is kept apart from `data/schedule.json`. The schedule file holds:
  - a default and non-overlapping temporary schedules, each with weekday and weekend blocks of HH:MM departures by line id
  - non-overlapping holidays as date ranges, each with one block of departures once its timetable is known, and an arife in its own entry once its timetable differs

  A holiday beats a temporary schedule, which beats the default. An `unknown` temporary schedule marks service that ran on a timetable nobody has, and a `default: true` one says the default runs. Out of semester the default applies only through such an entry.
- [What should the new logger store?](issues/05-logger-storage.md): observations (one row per new fix, in upstream's fields, polled every second), listings and blind spots, all kept forever. A fix is timed at its poll time minus `ago`, where the row has `ago`. Trips (one per departure: tracked, ghost bus or blind) and stop passages are derived from them nightly. Assigned buses are live only.
- [Which ghost-bus predictor, and what accuracy is good enough?](issues/06-ghost-bus-predictor.md): one predictor for tracked trips, ghost buses and departures not yet started. It learns stop-to-stop times from past tracked trips of the same line, semester status and time of day, and gives the map an estimate and, for tracked and ghost buses, a range. A departure no vehicle has started is a ghost bus once its departure time has passed, or up to 3 min later while a vehicle is expected. Estimates show for every line and semester status with at least 30 scored trips in a walk-forward replay; with fewer, a ghost bus has no pin and a tracked bus shows stops left.
- [How should ghost buses and arrival estimates look on the map?](issues/07-ghost-bus-map-ux.md): a full-screen map of stop dots and vehicle pins, no route lines, no labels. A tracked bus is a pin in its section colour, a ghost bus is a pin at its section color with a ghost icon at its likely spot, a bus waiting to depart is a ⏱ where it is, an unmatched vehicle is a dark "?" while it is outside the garage on campus. A stop opens a sheet of its next buses: tracked shows one number with "usually 2–3 min", a ghost bus leads with the range and "probably between A and B", every remaining departure of the day is listed. A pin opens a sheet about that bus (plate, make, doors; "Unknown Ring" for an unmatched vehicle; for a ghost bus "p10–p90 ±1.4 min") and draws what is left of its route. Words, not percentiles; "departed", never "left". Prototype on branch `prototype/ghost-bus-map-ux`.
- [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](issues/09-sari-kirmizi-1705-winter.md): no. The ~17:00 starts in Nov 2025–Jan 2026 were runs of a temporary extra service, which flagged as Sarı-Kırmızı and got in through the start rule's 350 m allowance. The default schedule keeps 17:05 and the matching window stays [−3, +10].
- [How often does the expected-vehicle rule get ghost buses wrong?](issues/10-expected-vehicle-accuracy.md): in Spring and Summer School 2026 it called 3.6% of departures ghost buses that a vehicle then started, for about a minute each, and missed 2.7%, mostly for the whole window. The garage wait stays 3 min. The rule needs no upstream colors. The misleading state is a waiting or continuing bus after its departure time.
- [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](issues/12-sari-kirmizi-geometry.md): no, and `data/geojson/` is unchanged. All five lines draw those roads identically, and the fixes the 80 m filter dropped sit p50 2 m from the path. The projection's forward-only window jumps across the out-and-backs at doguYurtlar and havacilik, then drops every fix on the stretch the bus is really driving: 96.7% of dropped fixes are behind the window, and the true off-route rate is 0.022%, not 2.398%. Gaps over 60 s fall 38% once they are kept. Affects every line, not just Sarı-Kırmızı.
- [Should a trip's start require a fix within 150 m of the first stop?](issues/13-trip-start-near-first-stop.md): yes, and the 350 m first-poll allowance is dropped, live and in the import alike. The garage polygon reaches within 220 m of `a2Metro`, so the old allowance could not tell the first stop from the garage. Strict costs 4 of 3,763 real trips from Feb 2026 and rejects all 17 positioning runs. Live shows a start when the vehicle leaves the 150 m radius. The import unions the 2026-01-18 backup's rows, which cuts Sep 2025–Jan 2026 rejections from 334 to 3.
- [How do the legacy logs get into the new schema?](issues/08-legacy-import.md): load the union of the 2026-01-18 backup, `ring_history` and `ring_archive` as observations keyed on the legacy `id`, merged to one per fix (identical position, and `fix_ts` within 6 s where it exists), then let the nightly derivation do the rest — no legacy-specific trip rules. Listings are inferred with a 330 s split, and stay coarser than live ones. The import writes no blind spots: in the imported range a departure no vehicle started is stored as a ghost bus, also where legacy rows are missing (2026-01-18..02-07 and 2026-07-06..07-12 have none), and nothing in v1 reads the difference. After 2026-02-16 the legacy rows have no id holes. Re-runnable and incremental, stopping where the new logger's record begins.
- [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md): by the departure window, then the vehicle's own open trip, then plain road geometry — no color anywhere. Over the logged year **no start changes line group** against the color rule, invented trips fall from 5 to 1 and 8 more departures are tracked. `doguYurtlar` is the only hard stop: on the import, sequencing refuses 87 leave-events a year there, all but one of them Sarı→Kırmızı section switches, and fails once a year live, which the geometry rejects. Gray never shares a service day with Kahverengi or Mor. An out-of-window leave-event is not a start, and never makes a trip.
- [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](issues/14-listed-vehicle-not-driving.md): an expected vehicle that hasn't started loses its departure at +3 min if it is in the garage or over 1.5 km from the first stop, when it is back in the garage later, when upstream unlists it unless it is a continuing bus still on its trip, or at window close. A start always wins. No plate lists: a listing that assigns nothing expects nothing, and every new listing decides afresh, also about a departure its vehicle lost. In the garage means from the first fix of a stay of at least 2 min inside the polygon, everywhere the polygon is used. Missed-ghost minutes fall from 1,101 to 520 for 4 more false ghost buses. A listed vehicle on no departure is an unmatched vehicle, a dark "?" titled "Unknown Ring".
- [Should the projection follow a bus through an out-and-back?](issues/17-turnaround-projection.md): yes, with one rule, fix by fix, live and nightly. `s` stays non-decreasing and each fix takes the earliest pass within 15 m, counting only passes heading the way the bus moved when it moved at least 15 m since the previous fix; failing that, the nearest within 80 m. Nothing is marked in `data/`. A stop sits on the first pass that has it on the right-hand side, so havacilik is on the way back on every line. The 60 s rule stays. Good fixes dropped fall from 14,793 to 929, and passages the old rule kept at havacilik and isaInbound had come out a median 52–152 s early.
- [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](issues/15-unexpected-vehicle-drives-departure.md): expect two more kinds of vehicle, without upstream colour.
  - An assigned bus is any listing opened 0–9 min before its departure, not 8 ± 1.
  - A continuing bus that is back from its trip and still listed is expected for the first departure after its return from the first stop it is nearest to, on any line.
  - False ghost buses fall from 178 to 55 and missed ones rise from 132 to 137, 82 + 556 wrong minutes.
  - Vehicles listed long before or after the departure time stay about-a-minute false ghost buses.
  - How a continuing bus that is back, or from another line, reads on the map goes to [How should the map show a waiting or continuing bus once its departure time has passed?](issues/16-waiting-bus-after-departure-time.md).
- [Do today's tracked trips improve ghost-bus estimates?](issues/11-same-day-adjustment.md): no, and v1 has no same-day adjustment. A trip's pace follows its vehicle, not the day: other vehicles' trips that day correlate with it at 0.22 at most, and the best tuned adjustment makes test-week ghost-bus arrival p90 4% worse. Ticket 06's replay, run for the first time, gives a ghost-bus arrival p90 of 3.4 min overall and 5.5 min for Gri Sabah out of semester, the worst. The vehicle's own pace goes to [Does a tracked bus's own pace improve its arrival estimates?](issues/20-own-vehicle-pace.md).
- [Can a geometrically undecided start open a sequencing trip?](issues/19-undecided-start-sequencing.md): no. A Lacivert start opens no sequencing trip, live or nightly, because Lacivert's path lies on Mor's and the geometry can never confirm one. On the import this changes nothing nightly (6,387 of 10,061 departures tracked, 0 invented trips) and tracks one more departure a year live. The 2025-11-21 cascade doesn't happen once the backup is in and the geometry reads observations, not rows. **Taken out on 2026-10-10**: with step 4 run live as well, the rule changes no departure in the imported range ([49's comments](issues/49-rejecting-and-confirming-a-start.md)).
- [Does a tracked bus's own pace improve its arrival estimates?](issues/20-own-vehicle-pace.md): yes. A tracked bus's remaining profile is stretched by its vehicle's own pace: this trip so far and the vehicle's earlier trips that service day, on any line, shrunk towards its last 7 days. Arrival p90 falls 17% up to 10 min ahead and 19% beyond across all lines. No line gets worse, though 6 of 16 gain less than 15%. Ticket 06's tracked-bus replay, run for the first time, gives 1.19 min up to 10 min ahead and 3.33 min beyond; the worst, Gri Sabah out of semester beyond 10 min, goes from 5.71 to 4.36 min with the pace.
- [What window, trip minimum and range should the predictor's profile use?](issues/21-profile-tuning.md): ±30 min and 8 trips stay. Only the last 182 days count, and a short window widens to the 8 nearest trips instead of falling back to the whole status.
  - Gri Sabah out of semester's ghost-bus arrival p90 then falls from 5.5 to 3.7 min. Its September 2025 trips were 4–10 min slower than later ones and filled its fallback pools. No other line and status with at least 30 trips gets more than 4% worse on test weeks.
  - The range is the past trips' p10–p90, stretched by the pace and scaled per line, status and horizon. It holds 79–80% of arrivals on test weeks.
  - Tracked estimates count from the latest fix, 1–2% better.
- [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](issues/22-split-ghost-bus-bar.md): no split. A ghost bus's pin, rows and sheet show together, and position error decides nothing.
  - Position error is arrival error times speed. For its size every line misses by about a tenth of its trip, and Gri Sabah is furthest off in metres only because it is the longest. More history wouldn't help: its profile is already at the limit of the trips it has.
  - A line and semester status needs at least 30 scored trips, or it shows no estimates, ghost or tracked. Today that hides Kahverengi, Lacivert and Gri Akşam out of semester.
- [How should the map show a waiting or continuing bus once its departure time has passed?](issues/16-waiting-bus-after-departure-time.md): a departure no vehicle has started is due while a vehicle is expected to drive it, for at most 3 min past the departure time, and a ghost bus otherwise. The same 3 min apply to every line.
  - While due, the row reads "due 20:30" and the expected bus keeps its ⏱ where it is. From +3 that bus loses the departure and, if still listed on campus, shows as a dark "?" beside the ghost bus. A late start turns it back into a tracked bus.
  - 2.8% of departures show a ghost bus that a start then replaces, for about a minute each. No ghost bus is missed after +3. The expected-vehicle rule decides what rows say, and whether an unstarted departure is due or a ghost bus, only up to +3.
  - Rows say where the expected bus is and never name another line's departure. With several expected, a row describes the one nearest the first stop. An expected bus upstream doesn't list has no pin and no sentence. Kırmızı rows read "departs 17:05 as Sarı Ring". Two pins for one bus stay.
  - Prototype on branch `prototype/waiting-bus-after-departure`.
- [How should the map show a tracked bus that loses its tracking mid-trip?](issues/23-tracking-lost-mid-trip.md): as a ghost bus like any other, carried on from its last fix, once that fix is over 60 s old or the listing closes. Tracked pins glide between fixes.
  - Its estimate is the tracked one made at the last fix. Where a line shows no ghost buses, with under 30 scored trips, it disappears: Summer School Gri Akşam buses vanish at `a1Kapisi`.
  - A new fix, or being listed again on the route ahead within 15 min, makes it tracked again. Listed anywhere else, the trip is over.
  - A standing or briefly silent bus shows as a ghost for a minute or two, then tracked again. Prototype on branch `prototype/tracking-lost-mid-trip`.
- [What is a trip's stop passage at its first stop?](issues/26-first-stop-passage.md): a departed passage only, the moment the bus gets 40 m from the stop's point straight-line, interpolated between fixes and dropped over 60 s like any other. Bracketed on 98–99% of trips, about 40 s before the leave-event; live, nightly and the import place it the same way. Tracked-bus arrival p90 gains 0.7% through a cleaner first pace step. The 40 m rests on where buses stand today (within 16 m), which `waits.py` re-measures.
- [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](issues/24-live-start-declined.md): live runs all five steps of the start rule, says "departed" at the leave-event, and takes the start back only on evidence.
  - Evidence: the bus enters the garage or comes back to the first stop before the start confirms, or the geometry rejects it. That is 13 a year, known within 9 min. A start whose listing ends is left to the lost-tracking rules; nightly it becomes a ghost bus if it never resumes.
  - Step 5 confirms when the bus's progress along the route passes the line's 3rd stop, not at 60% in a straight line. That tracks 5 more departures a year, and starts confirm at p50 1.6 min.
  - After a take-back the departure is unstarted again: due while a vehicle is still expected, a ghost bus otherwise. A departure can't be started twice. The 40-min cap never ends a trip on the map.
- [Which stops and passages get an arrival row?](issues/25-arrival-estimate-stops.md): every stop passage a rider can board, up to the end of its bus's trip.
  - No row for a trip's end. Two rows where a trip passes a stop twice. One at `doguYurtlar`, and one at `havacilik`, timed to the way back.
  - A row is named by the section the bus departs the stop on, so `doguYurtlar` reads "Kırmızı Ring … departed 16:40 as Sarı Ring".
  - Where one section passes a stop twice (Gri), rows add a headsign from the section's `headsigns` in `lines.json`: "to Doğu Yurtlar", then "to A2 Metro Çıkışı".
  - Tracked rows drop at the departed stop passage, ghost rows at their p90 arrival.
- [What does the map show on a holiday or a day with no known timetable?](issues/27-no-timetable-day.md): live buses only, every one a dark "?", never in Gri Ring's grey. No line comes from upstream's color or from the route: naming lines without a timetable would take a system nothing else needs.
  - A banner on the map names the holiday, or says "Timetable unavailable today".
  - The stop sheet says there are no arrival times, then when the timetable is back and each line's first departure, when a later timetable is entered.
  - On the eve, a finished line reads only "finished for today", and one line under them says there is no timetable tomorrow.
  - Prototype on branch `prototype/no-timetable-day`.
- [How does the user find out the map is on the wrong timetable?](issues/28-unannounced-schedule.md): it can't happen any more. Reduced service comes only on holidays and out of semester, so out of semester a day with no entry in `schedule.json` is treated as unknown, and nothing is detected from the buses.
  - A `{ name, start, end, default: true }` entry says the default runs. 2026-06-20..06-30 gets one; 2025-09-25..09-28 and 2026-01-18 are unknown.
  - A reminder goes out through ntfy at 09:00, from the morning before an uncovered stretch and every morning inside it, until an entry covers it. It also catches missing semester dates.
  - Each derived day keeps a fingerprint of its timetable, and the nightly run re-derives past days whose timetable changed. After a changed path, stop, polygon or rule, it is run by hand over all history.
  - 2026-07-06..07-12 has no rows in the legacy logs.
  - Why not alerts from the bus data: the two patterns that separate the wrong days fire no earlier than 10:22; one rests on operator habits, the other missed July.
- [When does the replay rerun, and how does a line near a bar stay put?](issues/29-replay-reruns.md): every night after the derivation, by itself, over the last 365 days. v1 has no accuracy bars.
  - A line and semester status shows estimates from 30 scored trips and stops only under 20. A range more than 6 min wide gets a "!" next to it, in stop-sheet rows and on the ghost sheet.
  - The range factors are refitted every night on the same 365 days.
  - The 3-min wait applies only while a vehicle is expected; a departure nobody is expected for is a ghost bus from its departure time. The wait is a fixed number that only the user changes.
  - Results go to one Postgres table. One ntfy message goes out when a line starts or stops showing estimates.
- [How do phones get live positions and estimates from the server?](issues/30-serving-phones.md): the page polls one address every 3 s and gets the whole network in one response, the same bytes for every phone. The server decides every state and estimate.
  - The response changes only on a new fix or a state change and holds times, never clock-dependent values. An ETag skips the body when nothing changed. It is rebuilt and compressed at most once a second and served from memory.
  - The page counts minutes down, glides tracked and ghost pins along the path, and eases a pin to a corrected place, backwards included.
  - Stops, lines, paths and each bus's make and doors come as a second response, fetched once per page load.
  - Newest answer 10 s old: everything freezes and turns grey, and "No connection · last updated 16:52:10" shows once the page has also been visible for 10 s. At 60 s pins and rows are removed. A request with no answer after 3 s is abandoned.
  - While upstream can't be reached, a banner says live positions are unavailable.
  - 500 to 1,000 phones at the busiest minute, the user's guess. Cloudflare sits in front as a firewall; its caching is tested once the map is live.
- [Which frontend framework and map library does the map use?](issues/32-frontend-stack.md): React, Vite and Tailwind 4, with MapLibre GL 6 through react-map-gl, served from Cloudflare Pages on a different host from the server.
  - The user's style ships with the page, and tiles come from OpenFreeMap's public servers. Inter is bundled.
  - English and light only. Back does what × does, a stop has no address, and a reload brings back the open sheet but a new tab opens on the bare map ([No remembered sheet on a new tab](issues/70-no-remembered-sheet-on-a-new-tab.md)).
  - No home-screen install, nothing offline, and nothing detects a tab older than the server.
  - The build targets iOS 15, which nobody has tried. A map that fails to start leaves the stop finder and stop sheets working.
- [How does the user change a timetable without disrupting service?](issues/35-timetable-editing.md): timetables stay files in git, built into the image, and a change is a push to `main`, which deploys at once. v1 has no editing screen.
  - The user edits from the phone by telling Claude, which runs the loader's check before it commits. Nothing else guards against a bad edit.
  - A restart mid-day redoes today from 06:00 under the new files. A timetable-only push redeploys only the backend.
  - `data/README.md` describes every file under `data/` for people, and `CLAUDE.md` points to it.
  - Dokploy starts the new backend before it stops the old one ([How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md)).
- [What does the live side load at start-up and after each nightly run?](issues/31-live-side-loading.md): nothing about today is stored. After a restart the backend rebuilds today from 06:00 out of the record, and it holds history in memory, reloaded whenever a nightly run finishes.
  - The backend is the live side and the API together. The user wants it split from the logger.
  - A restart gets no rule of its own. Across a blind spot, a vehicle listed before and after keeps the departure it was expected for, and its trip if it is listed again within 15 min on the route ahead; one first seen after is expected for nothing.
  - History is the stop passages of the last 182 days' tracked trips, and the 7 service days before them for the pace. The backend builds every profile itself and reads the replay's results along with them.
  - A nightly run writes everything in one transaction. A failed one is made up by the next, and the 09:00 check tells the user.
  - With no finished run at all, no line shows estimates.
  - It learns that a run finished from a Postgres notification, and from a read every 3 s ([How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md)).
- [How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md): two always-on processes with an image each, the logger and the backend, sharing one Postgres and no code. Cloudflare Pages builds and serves the page.
  - The backend learns of new rows and closed listings by one read, run on a Postgres notification and every 3 s regardless. It skips rows from before today's 06:00, such as imported ones. Its two timers start the nightly run at 06:05 and the 09:00 check, each as its own process.
  - Each piece redeploys only when its own folders change: `apps/logger`; `apps/backend`, `packages/types` and `data`; `apps/web` and `packages/types`. A ticket or docs push deploys nothing.
  - A new backend starts first and is healthy only once today is rebuilt. The logger stops, then starts: 2–5 s without polls expected, unmeasured.
  - A stopped logger, upstream or Postgres shows "Live positions unavailable" after 10–13 s. Nothing reports a stopped logger.
  - Tables are numbered SQL files in `packages/db`, applied by hand with `pnpm db:setup` before a push. The loader's check is `pnpm check-data`.
  - A new Postgres on the same server, open from outside until release, dumped to R2 at 06:30. `ringnerede.com` is the page, and `api.ringnerede.com` a proxied record with Let's Encrypt.
- [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](issues/34-cutover.md): v1 goes live in one sitting on the real host names, with no trial. Today's page and the Express app's API are a prototype nobody uses.
  - The order: tables, logger, backend on `api.ringnerede.com`, import, a backend restart so today is rebuilt in time order, a nightly run by hand, then the page on its own Pages project.
  - The Express app is also the legacy logger. It keeps running for a couple of weeks, and upstream gets two polls a second meanwhile.
  - A Claude session then compares the two records from a list in the ticket: missing fixes, a logger redeploy, blind spots, and buses dropped and listed again within minutes. v1 ships no script for it.
  - If they agree the Express app is deleted. If not, the new logger's rows are deleted, the record is started again, the import fills up to its new beginning and the backend is restarted. Both legacy databases stay, untouched.
  - Live rules use listings as the logger records them, the 40-min cap stays, and nothing is measured before the switch. The 10 s before a blind spot starts may be raised after the comparison.
  - Release is the day the user first tells people, and Postgres is closed from outside that day.
- [Assemble the v1 spec from the decisions](issues/36-spec-assembly.md): [`spec.md`](spec.md) is written, in eleven parts, each ending with the tickets that hold its detail. The destination is reached.
  - The search box sits at the bottom of the map, on a day with no timetable too.
  - On a line whose estimates don't show, a departure that hasn't started keeps its row without minutes: "departs Doğu Yurtlar at 19:00".
  - The import writes no blind spots, and `data/` holds facts about the ring service only.
- [Comparing ways to predict how long a bus waits at a stop](issues/73-comparing-ways-to-predict-waits-at-stops.md): ticket 72 alone is not enough. A fix at speed 0 inside a stop's 80 m, along the path, sets the departed time: the reached time plus the 70th percentile of the profile's trips that waited longer than this bus has so far, or 10 s past the fix with fewer than 5. The stops after move by the same amount, ranges with them.
  - Pins fall from 42 to 32 m off on average, and go back from 33% to 21% of fixes. From a waiting fix 72's pin goes back 60% of the time, this one 27%.
  - Speeds exist only from 2026-10-13, never missing, exactly 0 while waiting. The nightly replay, its range factors and `trip_fixes` stay as they are.

## Not yet specified

## Out of scope

- User-facing history (travel-time stats, line reliability, day replays): v1 uses history only to feed the predictor.
- Predicting holiday service: holiday schedules, traffic and dwell times differ every time.
- Turkish copy, dark mode, visitor analytics, campus tiles bundled with the page, and native apps: after v1 ([Which frontend framework and map library does the map use?](issues/32-frontend-stack.md)).
- Logging and monitoring, including whatever reports a stopped logger: shortly after v1 ([How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md)).
- An editing screen for timetables: after v1. About six edits a year don't pay for a login and forms ([How does the user change a timetable without disrupting service?](issues/35-timetable-editing.md)).
- A longer wait before a tracked bus standing at a stop becomes a ghost bus: after v1. A bus standing at a stop often gets no new fix for 60–120 s, and reads "no signal" meanwhile. 120 s while the last fix is at a stop and 60 s elsewhere would cut that from 3.3 to 0.5 times a semester day, but would show a bus that went quiet driving off a stop as tracked for up to a minute longer, 0.5 times a day. The user would rather have the flicker than possibly wrong information, so v1 keeps 60 s everywhere ([Lost tracking and blind spots on the map](issues/61-lost-tracking-and-blind-spots-on-the-map.md)).
