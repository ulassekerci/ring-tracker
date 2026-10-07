# What should the new logger store?

Type: grilling
Status: resolved
Blocked by: 01

## Question

What does the new logger record, and in what shape, so that trips, ghost buses and arrival estimates can be derived from it?

- Raw observations per poll: which upstream fields (including `ago` as fix time), and how a vehicle appearing in or disappearing from upstream is recorded.
- How trips are segmented and matched to departures, kept separate from raw observations. The proposed rule is to detect when a vehicle leaves its line's first stop, then pair in order with departures inside per-line windows (see [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md)). Does that work live, when a trip has to be recognised as it starts rather than after the fact?
- What the predictor and arrival estimates need to read, live and historically.
- Retention and volume at 1 poll per second.
- Upstream seems to list a vehicle about 8 minutes before its departure, first as a trip fragment from the garage to the first stop. How is that pre-departure period recorded, and can it tell us which departure a vehicle is about to drive?
- Upstream colors can be wrong: on summer weekends gray buses reported Sarı-Kırmızı or Mor colors. What does the logger trust, the upstream color or the matched departure? Live, how is a gray trip recognised when it arrives in another line's color?

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **Where departures come from.** A service day's departures come from `data/schedule.json`: its holiday first, then a temporary schedule, then the default.
- **Days with nothing to match.** Holidays and days covered by an `unknown` temporary schedule have no departures to match trips against. What does the logger record for trips on those days?
- **Another wrong color.** Upstream colors were also wrong during the 2026 semester break: on 2026-02-12, Mor trips carried Lacivert's color.
- **Mor's 00:30.** Upstream never lists Mor Ring's 00:30 departure, so live matching will never see a trip for it.

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **Start** keeps ticket 01's 350 m first-poll allowance, which counted 17 runs of a temporary extra service as Sarı-Kırmızı starts in Nov 2025–Jan 2026.
  - 16 of the "21 of 5,590" unmatched starts are those runs, and one more was matched to the 17:05.
  - Reopened as [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md).
- **"Only 17:05 is real"** still holds on default weekdays. The winter ~17:00 wasn't a Sarı-Kırmızı departure either.

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **"Enters the garage" means a stay of at least 2 min.** A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon. That is what ends a trip as **lost**, and the same definition applies everywhere else the polygon is used.
  - Without the dwell, 51 of the 60 trips that ended as lost in the garage in Spring and Summer School were stray fixes. They were Sarı-Kırmızı buses on the last stretch toward `a2Metro`, where the road runs 4 m from the polygon. Each had 1–3 fixes at most 4 m past the edge and was out again within 55 s. That turned 1.8% of Sarı-Kırmızı trips from arrived to lost about a minute early, and the predictor lost their last-stop times.
  - The other 9 were real stays, lasting 11 min to over 2 h and reaching 40–99 m past the edge.

## Answer

The logger writes three things as they happen and keeps them forever: observations, listings and blind spots. Trips and stop passages are derived from them by a nightly run, which can also rebuild any date range. Facts, scripts and outputs: [`assets/logger-storage/`](../assets/logger-storage/).

### Written live, kept forever

- **Observations**: one row each time a vehicle has a new fix, meaning its `ago` drops or another field changes since its previous poll.
  - Every plate upstream lists is logged, even one `data/vehicles.json` doesn't know.
  - Columns: an autoincrement `id`, `timestamp` (poll time), `plate` (upstream's `id`, renamed so it can't be confused with the row id), then upstream's `lat`, `lng`, `addr`, `dir`, `sp`, `clr`, `ago` and `key`.
  - Numeric fields are stored as numbers. `ago` is kept instead of a fix time, and `stops` is dropped. A fix's time is `timestamp` minus `ago`, which is in minutes. A row with no `ago`, as in the import before 2026-08-03, is timed by `timestamp` alone.
  - Upstream is polled every second, as the legacy logger did for a year.
- **Listings**: one row per vehicle per listing, with `plate`, `listed_at` (the first poll showing it) and `unlisted_at` (the last poll showing it).
  - A listing closes after 10 successful polls without the plate, or when a blind spot starts. Vehicles still listed after one get new listings.
  - Whether a listing's start or end was cut by a blind spot is read from the blind-spot record. Listings carry no flag.
- **Blind spots**: the stretches no successful poll covers, an empty body counting as a success. One starts after 10 s without a successful poll, and records why, for debugging. The why is `logger` when the logger wasn't running: the blind spot had already started when the logger did. Otherwise it is what stopped the first poll in it: `upstream` when the poll failed, `postgres` when it couldn't be written. Its row is written once, by the first successful poll after it, with its start and its end. The same write completes the listings that were open, at the last successful poll before it.

### Derived nightly

- **Trips**: one row per departure, for each service day with a known timetable. Every departure is driven, so departures and trips share one table.
  - Holidays and days an `unknown` temporary schedule covers get no rows. The derivation can add them later if the predictor wants them.
  - **Status**: tracked, ghost bus or blind. Blind means no vehicle started the departure and the time from 8 min before it to the end of its window overlaps a blind spot, so the logs can't speak for it. Mor Ring's 00:30 is a ghost bus every night.
  - Tracked trips store `plate`, `started_at`, `finished_at` and an end: arrived or lost. `finished_at` is empty for lost trips.
  - **Start**: the rule from [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md). The vehicle that starts a departure drives it, whatever upstream expected.
  - **Arrived**: the first fix back within 200 m of the line's first stop, at all three first stops. At 100 m, 43% of spring trips back at `a2Metro` would count as lost, because upstream drops a vehicle heading to the garage 125–200 m before the stop ([arrival.py](../assets/logger-storage/arrival.py)).
  - **Lost**: the listing closes, or the vehicle enters the garage, before it arrives.
  - **Resumed**: if the same vehicle is listed again within 15 min, on the line's route and before arriving, the same trip continues.
  - **Line**: always the departure's line. `clr`, `key` and `addr` are stored raw and never used to decide a line or a stop.
  - A start that matches no departure isn't stored as a trip (21 of 5,590 default-schedule legacy trips). Its observations are.
- **Stop passages**: one per trip and position in the line's stop sequence, so Sarı-Kırmızı's repeated stops stay apart.
  - Each stores when the vehicle reached and departed the stop, interpolated along the route geometry between fixes, using `data/stops.json`. Upstream's stop detection is never trusted.
  - The first stop's passage is departed only: when the bus gets 40 m from the stop's point, straight-line ([What is a trip's stop passage at its first stop?](26-first-stop-passage.md)).
  - While driving, fixes are about 160 m and 19 s apart, and 9–15% of stop visits have no fix within 50 m ([passages.py](../assets/logger-storage/passages.py)).
- **When it runs**: nightly after 06:00 for the service day that just ended, and by hand for any date range (after a `schedule.json` edit, a rule change or the legacy import).
  - A missed night is made up by the next run, which derives every past service day that was never derived ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
  - A run replaces that range's trips and stop passages and never touches observations, listings or blind spots.
  - Nothing derived is written during the day or when the logger starts.
- **Loading `schedule.json`** rejects a timetable whose departure windows overlap for lines sharing a first stop. None do today.

### Live only, not stored

- **Assigned buses** help the live map but aren't the logger's concern. Their draft rules went to [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) and [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).
- Departure states in progress (not due yet, bus waiting, driving) are live state, and so is getting them back after a restart: [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md).

### Facts behind it

- **One row per new fix.** A 1 s poll sees each fix many times: consecutive legacy fixes of one vehicle are p50 16 s and p90 30 s apart, and only 49 of 53,278 consecutive rows share a fix time. `ring_history` holds about 845K such rows since 2025-09-25 in 197 MB, so keeping everything is cheap.
- **Listings are upstream's doing, not the logger's.**
  - Upstream lists a vehicle about 8 min before the departure it expects it to drive: 85–96% of fresh listings fall 7.5–8.5 min ahead, per line.
  - The vehicle is usually still in the garage (983 of 1,186 in spring), and its tracker was already reporting (median fix age at first sighting 114 s in Summer School).
  - After a listing's last trip arrives, the vehicle stays listed p50 0.2 min, p90 0.5 min.
  - Back-to-back trips share a listing: 1,020 of 2,277 matched spring trips ([presence.py](../assets/logger-storage/presence.py)).
- **Upstream's timetable is wrong at 17:00.** On default weekdays it expects Sarı-Kırmızı at both 17:00 and 17:05, but only 17:05 is real. Across 47 spring weekdays, the bus it listed at about 16:52 never left `a2Metro` on 21, sometimes sitting listed in the garage for about 50 min. It drove the 17:05 on 18 days and the 17:35 on 8. In Summer School the 17:00 is real ([check_1700.py](../assets/logger-storage/check_1700.py)).
- **Colors**: in Summer School, gray-day vehicles were listed in yellow (41) or purple (7), and gray-night in purple (19).

From [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md):

- **Start is amended.** A start needs a fix within 150 m of the line's first stop before the vehicle leaves. The 350 m first-poll allowance in ticket 01's rule is dropped. The garage polygon reaches within 220 m of `a2Metro`, so the allowance could not tell the first stop from the garage.
- **Live and nightly split on confirmation.** Live commits a start when the vehicle leaves the 150 m radius; the 60%-of-farthest-distance check runs nightly and can decline it afterwards.

From [How is a start's line decided without upstream colors?](18-start-line-without-colors.md):

- **Nothing reads `clr` any more.** A start's line group is decided by the departure window, then by whether the vehicle already has an open trip, then — nightly and in the import only — by plain distance from the following fixes to each running group's continuation sections. Live runs the first two and the 60% confirm; the geometry answers about 4 min too late to help live, and they differ on 6 starts a year.
- **An out-of-window leave-event is not a start**, and never makes a trip. There is no fallback to "the only line that starts here".
- **The loader guard needs one fix**: compare departure windows by *service* time, not by clock string. Mor runs 20:30 → 00:30, which string order renders as 00:30..23:50 and turns a 17-minute gap into a fake overlap. The guard is otherwise confirmed necessary and sufficient — 0 ambiguous starts in 354 days, tightest same-stop gap 17.0 min (Kahverengi 20:00 against Mor 20:30).

From [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md):

- **Start is amended again.** Step 5 confirms a start when its progress along the line's route passes the line's 3rd stop, within 25 min, and before it enters the garage or comes back within 200 m. It follows a trip across a resume.
- **A start that loses tracking before it confirms, and never resumes, isn't a trip.** Its departure is stored as a ghost bus.
- **Live runs every step of the start rule.** Live shows a start at the leave-event and takes it back on evidence. The two differ only on a start that never confirms and that live had no evidence to take back: live keeps it, and the nightly run declines it.

From [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md):

- **Each derived service day keeps a fingerprint of the timetable it was derived with**: holiday, unknown, or that day's departure list. The nightly run re-derives any past day whose fingerprint no longer matches the files, so a late edit to a temporary schedule, a holiday or the semester dates fixes its days the next night. A changed path, stop, polygon or rule changes no fingerprint: after one, the nightly run is run by hand over all history.

From [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md):

- **A listing's row is written when the listing opens**, with `unlisted_at` empty, and completed when it closes. After a restart the backend rebuilds today from the record, and has to know who was listed when the logger stopped.
- **The time of the last successful poll is kept in Postgres as the logger goes.** After a crash, the blind spot starts there.
- **A nightly run writes everything in one transaction**: trips, stop passages, each day's timetable fingerprint, the replay's results, and a row saying that the run finished and when.

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **The logger sends a Postgres notification after each write the map can show**: a new fix, a listing opening or closing, a blind spot's row. The nightly run sends one when it finishes. The notification carries nothing.
- **The logger exits at once on Docker's stop signal.** Otherwise Docker waits 10 s before killing it, and every restart would be a blind spot.
- **A poll that can't be written to Postgres is lost.** The logger holds nothing in memory to write later, so a Postgres stop of 10 s or more is a blind spot.
- **The logger is its own image and shares no code with the backend.** It redeploys only on a push that touches `apps/logger`.
- **The nightly run starts at 06:05 Europe/Istanbul**, from a timer in the backend.

From [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md):

- **The 10 s before a blind spot starts may be raised.** A couple of weeks after the switch, a comparison counts how often blind spots start, how long each lasts and how many listings each closed. If upstream or the network often drops for a little over 10 s, the user raises it.
- **Listings stay as recorded.** A bus that upstream drops and lists again within minutes has two listings, and no live rule joins them.
