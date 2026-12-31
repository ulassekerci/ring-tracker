# Ring Tracker v1

The spec for v1, to build from. Each part says what v1 does and ends with the tickets that hold its reasons and measurements. The route there is the [map](map.md).

- **Words** are `GLOSSARY.md`'s. Two more are used here:
  - **Leave-event**: the detection behind a start. A fix over 150 m from a line's first stop, straight-line, whose previous fix in the same listing was within 150 m of it. Across a blind spot, the previous fix is the last one in the vehicle's listing that the blind spot closed.
  - **Scored trip**: a tracked trip the replay could score (part 5).
- **Upstream** is described in `docs/upstream.md`.
- **Times** are Europe/Istanbul. Files and the page use HH:MM, code uses service time.
- **Distances** are straight-line unless they say "along the route".

## 1. What v1 is

A public, mobile-first web map of METU's lines at `ringnerede.com`. It shows tracked vehicles where they are, ghost buses where they probably are, and arrival estimates at stops for both.

- **The logger** polls upstream every second and writes the record: observations, listings and blind spots (part 3).
- **The nightly run** derives trips and stop passages from the record, then replays the predictor over the last 365 days (parts 4 and 5).
- **The backend** is the live side and the API together. It rebuilds today from the record, decides every state and estimate, and serves them to the page (parts 6 and 7).
- **The page** draws the map, the stop sheets and the vehicle sheets (part 7).
- **A one-time import** brings the legacy logs into the record, so the predictor has a year of history on the first day (part 4).

Out of scope:

- User-facing history: travel-time stats, line reliability, day replays. History only feeds the predictor.
- Predicting holiday service.
- Turkish copy, dark mode, visitor analytics, campus tiles bundled with the page, native apps.
- Logging and monitoring, including whatever reports a stopped logger.
- An editing screen for timetables.

## 2. `data/`

What the code reads about the ring service: lines, stops, paths, vehicles, semesters and timetables. It stays at the repo root and is built into the backend's image. The logger reads none of it.

### The files

- **`lines.json`**: each line has an `id`, a `name` and `sections`. Each section has a `name`, a `color`, a `geojson` file and its ordered `stops`.
  - A section that passes a stop twice also has `headsigns`: stop ids, listed in order and ending with its last stop. Only the two Gri sections need them: `doguYurtlar`, then `a2Metro`. A row shows the stop's name.
  - No departures and no stop minutes.
- **`stops.json`**: stop id → `name`, `lat`, `lng`, `address`.
- **`vehicles.json`**: `plate`, `doors`, `brand`, `model`.
- **`semesters.json`**: each semester's `name`, `start_date` and `end_date`.
- **`schedule.json`**:
  - **`default`**: `weekdays` and `weekends` blocks, each mapping a line id to its HH:MM departures. A line missing from a block doesn't run on those days.
  - **`temporary`**: entries sorted by start, never overlapping, each one of:
    - `{ name, start, end, weekdays, weekends }`: a timetable that fully replaces the default;
    - `{ name, start, end, unknown: true }`: service ran on a timetable nobody has;
    - `{ name, start, end, default: true }`: the default schedule runs over the range.
  - **`holidays`**: entries sorted by start, never overlapping, each one of:
    - `{ name, start, end }`: a holiday whose timetable isn't entered;
    - `{ name, start, end, departures }`: a timetable that fully replaces any other, one block mapping a line id to its departures on every day of the holiday.
    - An arife is folded into its holiday's entry until the two have different timetables. Then each gets its own entry.
- **`geojson/`**: one path per section, and `polygons/campus.geojson` and `polygons/garage.geojson`.
- **`README.md`**: what each file holds, its fields and how to change it, written for people. It carries the rules for entering a timetable and ends with the steps: run the check, commit to `main`, push. One line in `CLAUDE.md` points to it.

To add when the loader is built: the `headsigns`, the readme, and a `default: true` entry for 2026-06-20..06-30 in `schedule.json`.

### Which timetable a service day has

- A service day runs from 06:00 to 06:00 and is named after the date it starts on. All dates in `data/` are service days, and both `start` and `end` count.
- A service day is a weekday or a weekend day by the date it starts on. Mor Ring's Friday-night 00:30 is a weekday departure.
- **In semester**: its holiday first, then a temporary schedule, then the default.
- **Out of semester**: its holiday first, then a temporary schedule. With neither, the day is treated as if an `unknown` entry covered it. A day after the last semester in `semesters.json` is out of semester.
- **A day with no timetable** is a holiday whose timetable isn't entered, a day an `unknown` entry covers, or an out-of-semester day with no entry. It has no departures: no trips are derived for it, and the map shows live buses only (part 6).

### First stops and windows

A line's first stop and 3rd stop are read from `lines.json`: the first and third stops of the line. The table shows today's.

| line | first stop | 3rd stop |
|---|---|---|
| Sarı-Kırmızı | `a2Metro` | `boteOutbound` |
| Gri Sabah, Gri Akşam | `a2Metro` | `boteOutbound` |
| Kahverengi | `a1Kapisi` | `rektorluk` |
| Mor | `a1Kapisi` | `rektorluk` |
| Lacivert | `doguYurtlar` | `kkm` |

A departure's **window** is the stretch a start can be matched to it in. The loader works it out from the timetable. No line has a window of its own, in `data/` or in code.

- **It opens** 5 min before the departure time.
- **It closes** half the line's shortest gap after the departure time, and 20 min after it at most. The gap is the shortest time between two of the line's departures.
  - It is taken within one timetable and one day type, so a line's window can differ between the default schedule and a temporary one.
  - One gap sets every window of the line there. Sarı-Kırmızı departs 20, 25 and 30 min apart on the default schedule, and each of its windows closes 10 min after its departure time.
  - A line with one departure there has no gap, and its window closes 20 min after.
- **The 20 min** is one fixed number for every line. How late a start is doesn't grow with the gap: on the lines that depart 40 min or more apart, the latest start of the logged year was 8.2 min after its departure time ([01](issues/01-trip-departure-matching.md)). A longer window would match no more starts, and would let a stray leave-event pass as one.
- **The 5 min** is one fixed number for every line too. It was 3 min until 13 Oct 2026. That fall Sarı-Kırmızı's 17:05 departed 3.1 to 4.4 min early on 6 of its first 12 weekdays, and each time it was a ghost bus behind its own bus. Over the record 5 min starts those 6 and one 17:35 too, and makes about 5 more starts a year that are taken back, each a bus that drove to the garage and back before its departure time. [65](issues/65-after-the-switch.md) checks whether it is enough, or too much.

Today's timetables give:

| line | default schedule | Semester Break 2026, Summer School 2026 |
|---|---|---|
| Sarı-Kırmızı | −5 to +10 min | −5 to +15 min |
| Kahverengi | −5 to +10 min | doesn't run |
| Lacivert | −5 to +15 min | doesn't run |
| Mor | −5 to +20 min | −5 to +20 min |
| Gri Sabah, Gri Akşam | −5 to +20 min | −5 to +20 min |

### The loader's check

`pnpm check-data` runs the code that reads `data/` by itself. The backend runs the same code at start-up and refuses to start on a file it can't load. It rejects:

- temporary entries that overlap or aren't sorted by start;
- a timetable where lines sharing a first stop have departure windows that overlap, compared by service time, not by clock string;
- a headsign that isn't one of its section's stops;
- a stop a section passes twice that would get the same headsign, or none, on both its stop passages;
- a line whose stops can't be placed in order along its path (part 4).

Detail: [What shape should the schedule file have?](issues/04-schedule-file-shape.md), [How does the user find out the map is on the wrong timetable?](issues/28-unannounced-schedule.md), [How does the user change a timetable without disrupting service?](issues/35-timetable-editing.md), [Which stops and passages get an arrival row?](issues/25-arrival-estimate-stops.md), [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md).

## 3. The record

What the logger writes as it happens. It is kept forever. Observations and blind spots are never rewritten or removed, and a listing's row is completed once, when it closes.

- **Polling**: upstream once a second. An empty body is a successful poll with no vehicles.
- **Observations**: one row each time a vehicle has a new fix, meaning its `ago` dropped or another field changed since its previous poll.
  - Columns: an autoincrement `id`, `timestamp` (poll time), `plate` (upstream's `id`), then upstream's `lat`, `lng`, `addr`, `dir`, `sp`, `clr`, `ago` and `key`, and `legacy_id` for imported rows.
  - Numeric fields are stored as numbers. `stops` is dropped.
  - **A fix's time** is `timestamp` minus `ago` where the row has `ago`, and `timestamp` otherwise. `ago` is in minutes. Every rule that times a fix, or takes its age, means this.
  - Every plate upstream lists is logged, even one `vehicles.json` doesn't know.
  - `clr`, `key`, `addr` and `dir` are stored raw. Nothing reads them to decide a line, a stop or a heading.
- **Listings**: one row per vehicle per listing, with `plate`, `listed_at` (the first poll showing it) and `unlisted_at` (the last poll showing it).
  - The row is written when the listing opens, with `unlisted_at` empty, and completed when it closes.
  - A listing closes after 10 successful polls without the plate, or when a blind spot starts. Vehicles still listed after a blind spot get new listings.
  - A vehicle that upstream drops and lists again has two listings. Nothing joins them.
- **Blind spots**: the stretches no successful poll covers, each with why, for debugging. Nothing reads it.
  - It is `logger` when the logger wasn't running: the blind spot had already started when the logger did.
  - Otherwise it is what stopped the first poll in the blind spot: `upstream` when the poll failed, `postgres` when it couldn't be written.
  - One starts after 35 s without a successful poll. It was 10 s at the switch, the comparison raised it to 30 s, and the revisit a month later to 35 s (part 11).
  - Its row is written once, by the first successful poll after it, with its start and its end. The same write completes the listings that were open, at the last successful poll before it.
  - The time of the last successful poll is kept in Postgres as the logger goes. After a crash, the blind spot starts there.
- **Notifications**: the logger sends a Postgres notification after each write the map can show: a new fix, a listing opening or closing, a blind spot's row. It carries nothing.
- **Stopping and failing**:
  - The logger exits at once on Docker's stop signal.
  - A poll that can't be written to Postgres is lost. The logger holds nothing in memory to write later.

Detail: [What should the new logger store?](issues/05-logger-storage.md).

## 4. Derivation

Trips and stop passages are derived from the record. The same rules run live in the backend, in the nightly run and over the imported legacy rows.

### In the garage

A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon. Every rule that mentions the garage means this.

### The projection

It turns a trip's fixes into progress `s` along its line's path, in metres. A line's path draws both directions of an out-and-back, so an out-and-back is plain forward travel and `s` never decreases. Nothing in `data/` marks the out-and-backs.

A trip's projection starts at its vehicle's last fix within 150 m of the first stop. Then, fix by fix in time order, with no lookahead:

1. **Window.** From 50 m behind `s` to max(400 m, 30 m/s × the time since the last kept fix) ahead. The first fix gets 1,500 m ahead, and the window is 3,000 m ahead after 5 off-route fixes in a row.
   - A fix placed up to 50 m behind `s` is kept, and `s` stays where it was. Further behind, it is off-route.
2. **Heading.** If the fix is at least 15 m from the previous fix, only passes whose direction is within 90° of that move count. A smaller move gives no heading. If no pass counts, the heading is ignored.
3. **Pick.** The earliest counting pass within 15 m of the fix. With none, the nearest pass within 80 m. With none, the fix is off-route and doesn't move `s`.

### Where a stop sits on a path

- A stop sits on the first pass after the previous stop that has it on the right-hand side of travel. If no pass does, it sits on the first pass after the previous stop.
- A stop drawn within 1.5 m of the road line counts as on neither side.
- Positions are computed when `data/` loads and aren't stored. Loading fails if a line's stops can't be placed in order.
- So `havacilik` sits on the way back on every line.

### Starts

At a leave-event, the steps run in order and stop at the first one that rules a start out.

1. **Candidates**: the lines with departures that service day whose first stop this is. A departure that already has a start isn't a candidate, unless that start was taken back. No candidate: not a start.
2. **Window**: the candidates with a departure whose window holds the leave-event. None: not a start, with no fallback. More than one line: refuse and flag, since the loader's check should have rejected that timetable. One line: its departure. When two of its departures hold the leave-event, the one whose departure time is nearest, and the earlier one on a tie.
3. **The vehicle's open trip**: a vehicle with an open trip can't start another, so this is that trip passing through.
   - A trip is open until the vehicle comes back within 200 m of its own first stop, is in the garage, its listing ends, or 40 min pass.
   - A trip that resumes is open again. The 40 min still count from its start.
   - The 40 min only decide whether a new leave-event can be a start. They never end a trip on the map.
4. **Road geometry**, only where a line running that day passes within 150 m of this first stop and doesn't start there. It may only reject.
   - Take the plain distance from each following observation to each running line's continuation sections: the sections it drives away from this stop on. At `doguYurtlar` Sarı doesn't count and Kırmızı does. This is distance to the path, not the projection.
   - The first fix within 80 m of exactly one line and over 150 m from every other decides. If that line isn't the candidate, the start is rejected.
   - Scanning stops when the vehicle comes back within 200 m of the first stop.
5. **Confirm**: the vehicle's progress along the line's route passes the line's 3rd stop, within 25 min, and before the vehicle is in the garage or back within 200 m of the first stop.
   - No fix is needed at the stop: with one fix before it and one after, the start confirms on the later fix.
   - It follows a trip across a resume.

The vehicle that starts a departure drives it, whatever upstream expected. A leave-event that isn't a start never makes a trip.

Live and nightly run all five steps. Live shows a start at its leave-event and takes it back on evidence (part 6). The two differ only on a start that never confirms and that live had no evidence to take back: live keeps it, and the nightly run declines it.

### Trips

One row per departure, for each service day with a timetable. A day with no timetable gets none.

- **Status**:
  - **tracked**: a vehicle started it and the start confirmed;
  - **blind**: no vehicle started it, and the time from 8 min before the departure to the end of its window overlaps a blind spot;
  - **ghost bus**: otherwise. A start that loses its listing before it confirms and never resumes isn't a trip, and its departure is a ghost bus.
- **A tracked trip** stores `plate`, `started_at` (the leave-event), `finished_at` and how it ended: arrived or lost.
  - **Arrived**: the first fix back within 200 m of the line's first stop.
  - **Lost**: the listing closes, or the vehicle is in the garage, before it arrives. `finished_at` is empty.
  - **A lost trip resumes** when the same vehicle is listed again within 15 min, on the route ahead and before arriving. The same trip continues, and ends as arrived or lost.
- **Line**: always the departure's line.

### Stop passages

One per trip and position in its line's stop order. A stop the line visits twice gets two, and the stop two sections share is one.

- **Reached** is the moment the bus passes 40 m before the stop along the route, **departed** the moment it passes 40 m after. Both are interpolated in time between the two fixes around them.
- A passage is dropped when the fixes around it are over 60 s apart. The trip's other passages stay.
- **The first stop** has only a departed time: the moment the bus gets 40 m from the stop's point, straight-line.
  1. Take the vehicle's fixes within 150 m of the first stop right before the leave-event.
  2. Pick the last one within 40 m of the stop's point and the fix after it.
  3. Interpolate in time between them. Over 60 s apart, the passage is dropped.
  4. With no fix within 40 m, the trip has no first-stop passage.
- **The last stop** has only a reached time: the trip's arrival.
- A lost trip keeps its passages up to where it was lost.

### The nightly run

- **When**: at 06:05, started by a timer in the backend as its own process. Also by hand for any date range, which derives every day in it whatever its fingerprint.
- **What it derives**: the service day that just ended, and every past service day that was never derived or whose timetable fingerprint no longer matches the files.
  - A fingerprint is what the day was derived with: holiday, unknown, or that day's departure list.
  - So a late edit to a temporary schedule, a holiday or the semester dates fixes its days the next night, and a failed night is made up by the next.
  - A changed path, stop, polygon or rule changes no fingerprint, so past days stay as they were derived. After such a change the nightly run is run by hand over all history.
- **What it writes**, in one transaction: the trips and stop passages of the days it derived, replacing what was there; each day's fingerprint; the replay's results (part 5); and a row saying the run finished and when. It never touches observations, listings or blind spots.
- It sends a Postgres notification when it finishes.
- Nothing derived is written during the day.

### The legacy import

It loads legacy rows as observations, rebuilds the listings the legacy logger never stored, and hands the range to the nightly run's derivation. No trip rule is legacy-specific.

- **Sources**, all read-only: the 2026-01-18 backup (`RESTORED_DATABASE_URL`), and `ring_history` and `ring_archive` (`LEGACY_DATABASE_URL`). Their union, keyed on the legacy `id`. `ring_archive` rows get no flag.
- **Observations**: one per fix, with its first row's `timestamp`.
  - Rows are the same fix when they have identical position and, where they have `fix_ts`, their `fix_ts` are within 6 s. `fix_ts` exists from the evening of 2026-08-02, and before that identical position decides alone.
  - Legacy `address`, `color` and `state` become `addr`, `clr` and `key`. `dir` and `sp` are empty. `ago` is `timestamp − fix_ts` in minutes where `fix_ts` exists, and empty otherwise. So a fix's time is its first row's `fix_ts` where that exists, and its first row's time otherwise.
  - `legacy_id` holds the legacy row id.
- **Listings**: a vehicle's rows split wherever two consecutive ones are over 330 s apart.
- **Blind spots**: it writes none. In the imported range a departure no vehicle started is stored as a ghost bus, also where legacy rows are missing. Nothing in v1 reads the difference: the predictor and the replay learn from tracked trips only.
- **Re-running**: it only appends, keyed on `legacy_id`, and stops at the moment the new logger's record begins.

Detail: [How reliably can a logged trip be matched to its departure?](issues/01-trip-departure-matching.md), [Should a trip's start require a fix within 150 m of the first stop?](issues/13-trip-start-near-first-stop.md), [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](issues/12-sari-kirmizi-geometry.md), [Should the projection follow a bus through an out-and-back?](issues/17-turnaround-projection.md), [How is a start's line decided without upstream colors?](issues/18-start-line-without-colors.md), [Can a geometrically undecided start open a sequencing trip?](issues/19-undecided-start-sequencing.md), [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](issues/24-live-start-declined.md), [What is a trip's stop passage at its first stop?](issues/26-first-stop-passage.md), [What should the new logger store?](issues/05-logger-storage.md), [How do the legacy logs get into the new schema?](issues/08-legacy-import.md).

## 5. The predictor

One predictor for tracked buses, ghost buses and departures that haven't started. It learns stop-to-stop times from past tracked trips. Tracked and ghost-bus estimates come with a range.

### What it learns from

- Tracked trips only, through their stop passages. Ghost buses and blind departures teach it nothing.
- Days with no timetable have no trips, so they are never learned from.
- In semester and out of semester are learned apart, by `semesters.json`.

### The profile

For one departure, the past trips that count:

1. Tracked trips of the same line and semester status from the last 182 calendar days. If fewer than 8 of them exist, all of the line's history in that status counts.
2. Of those, the trips whose departure is within ±30 min of this one's service time.
3. With fewer than 8, the window widens to the 8 trips nearest in service time, with trips tied at the edge included.

With no past trips in that status, the departure has no profile. It gets no estimate and the replay doesn't score it.

The profile is, for each stop passage, how long after the departure time those trips got there. It runs from the departure time, not from the start, so it includes the usual late start. Its median is the estimate, and between stops it is read along the route.

### Estimates

- **A departure no vehicle has started** is counted from its departure time, before that time and once it is a ghost bus: the departure time plus the profile's median time to the stop.
- **While it is due**, it is counted as if the bus departed now: the time now plus the profile's median time from the first stop to the stop. The page does this sum, from the stop times it holds (part 7).
- **A tracked bus** is counted from its latest fix: `t_f + pace × (O[stop] − O(s_f))`, where `t_f` and `s_f` are the fix's time and progress along the route and `O` is the profile's median.
- **Departed times**: every stop but the first and the last also gets when it is likely departed, 40 m past it, by the same formula with the profile's median time to that mark. A tracked bus's pace so stretches the time it waits at a stop as well as its driving. Departed times have no range: they only move the pin (part 7).
- **A bus waiting at a stop** departs it by how long past trips that had already waited as long went on waiting. A tracked bus's latest fix shows it waiting when its speed (`sp`) is exactly 0 and it is inside the 80 m of a stop but the first and the last, along the path as the stop passage's marks are measured, before where the stop is departed. A fix with no speed isn't waiting.
  - It has been there since its own reached time at the stop, or since the fix where it has none yet. Of the departure's profile trips, those whose 80 m at the stop took longer than that count. Its departed time is its reached time plus their 70th percentile, which the pace doesn't stretch.
  - With fewer than 5 of them, its pin departs 10 s past the fix, from where it waits (part 7): the departed time is when such a pin is 40 m past the stop, at the speed of the stretch after, and never earlier than the formula above has it.
  - Every reached and departed time after the stop moves by as much as its departed time did. Ranges are built outward from their estimates, so each moves with its own, unchanged in width: its factors stay those of the horizon the formula above puts it in. It still never starts before now.
  - Only the latest fix does this, and the next fix decides afresh. A ghost bus that lost its tracking keeps its last fix's times, this included.
  - The replay doesn't: `trip_fixes` keeps no speeds, and the range factors are fitted without it. They still hold 80.0% and 79.9% of arrivals under it ([74](issues/74-a-waiting-bus-sets-its-departed-time.md)).
- **A ghost bus's position** is where the profile's median puts it along the route at this moment.
- No estimate is adjusted by other vehicles' trips that day.

### The pace

How fast this vehicle is driving against the profile. It stretches a tracked bus's remaining profile.

- **What it reads**: this trip's stop passages so far, and the stop passages of the vehicle's earlier trips that service day, on any line.
- **Pairs**: each pair of consecutive stop passages took `o` seconds against `p` in its own trip's profile. `o` is clipped to between `p/3` and `3p`.
- **Weights**: each pair counts `w = 2^(−age / 30 min)`.
- **Pace**: `(Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`.
- **Prior**: the vehicle's pace on this line over the 7 service days before, from pairs within ±60 min of the departure's service time: `(Σ o + 30 min) / (Σ p + 30 min)`.
- It applies when at least 5 min of profile time has been read, from today or from the 7 days before. Otherwise the pace is 1.

### The range

Built from the same past trips as the median, read trip by trip.

- **A departure that is not departed or due** gets no range.
- **Ghost bus**: over those trips, the p10, p50 and p90 of the time from the departure time to the stop. The range runs from the estimate minus `f_low × (p50 − p10)` to the estimate plus `f_high × (p90 − p50)`.
- **Tracked bus**: over those trips, the p10, p50 and p90 of the time from the latest known stop passage to the stop. The range runs from the estimate minus `pace × f_low × (p50 − p10)` to the estimate plus `pace × f_high × (p90 − p50)`.
- **A range takes at least 5 of those trips.** At a stop where fewer have the times its percentiles are read from, the estimate has no range, and the factors aren't fitted on it.
- **A ghost bus's position range** is the stretch of route between the last stop whose range has ended and the first stop whose range hasn't begun. The page reads it from the stop ranges it holds (part 7).
- A range never starts before now or ends before the estimate.
- Both formulas build the range outward from the estimate, so a ghost pin is always inside its position range.
- **Factors** are fitted so that each end misses 10% of arrivals, per line, semester status and horizon (up to 10 min ahead, and beyond), for tracked buses and for ghost buses. A line and status with under 30 trips in a horizon gets the pooled factors. The horizon is taken from the estimate the map shows. A ghost bus that never started counts it from its departure time, not from now: a stop the profile puts 15 min into the trip is beyond 10 min for the whole trip.

### The replay

- **When**: every night after the derivation, from scratch, over the last 365 days. Its results apply by themselves from the morning.
- **How**: it walks forward through the record, predicting each day from earlier days only.
  - As a ghost bus: each tracked trip is scored as if its tracker died at departure, on arrival error at each stop.
  - As a tracked bus: on arrival error at each stop ahead, with the pace, and without the departed time of a bus waiting at a stop.
- **What it produces**, in one Postgres table:
  - per line and semester status, the count of scored trips and whether estimates show;
  - the range's factors, refitted on the same 365 days.
- **When estimates show**: a line and semester status starts showing estimates at 30 scored trips and stops only under 20. Without them it shows no estimates, ghost or tracked (part 7).
- **Nothing hides or marks an estimate**: v1 has no accuracy bars.
- One ntfy message goes out when a line and semester status starts or stops showing estimates, with its trip count.

Detail: [Which ghost-bus predictor, and what accuracy is good enough?](issues/06-ghost-bus-predictor.md), [Do today's tracked trips improve ghost-bus estimates?](issues/11-same-day-adjustment.md), [Does a tracked bus's own pace improve its arrival estimates?](issues/20-own-vehicle-pace.md), [What window, trip minimum and range should the predictor's profile use?](issues/21-profile-tuning.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](issues/22-split-ghost-bus-bar.md), [When does the replay rerun, and how does a line near a bar stay put?](issues/29-replay-reruns.md).

## 6. Live rules

The backend holds today in memory and decides every state the map shows. It saves no copy of today: a restart rebuilds it from the record.

### Start-up and reading the record

- **Start-up**, in order:
  1. `data/`. A file that can't be loaded stops the start.
  2. History and the replay's results, from the last finished nightly run.
  3. Today, rebuilt from the record from 06:00. Listings already open at 06:00 are read too. A decision the clock makes is decided as it was at that moment.
- Until all three are done the backend answers "not ready". `/health` is healthy only once today is rebuilt.
- **Reading the record**: one read, on each Postgres notification and every 3 s regardless. It takes every row after the last one it read, and asks whether any listing it holds open has closed.
  - A row from before today's 06:00 is skipped, so the history an import adds never reaches today. Rows it adds for today itself are read like any others, later than they happened. A restart puts today back in time order (part 10).
- **History in memory**: the stop passages of past tracked trips with their line, departure, service day and plate, for the last 189 days: the profile's 182 and 7 more for the pace's prior. A line and semester status with under 8 trips in 182 days gets all its history. The backend builds every profile itself.
- **A newer finished nightly run** makes the backend reload history and the replay's results without restarting. A restart never starts a nightly run.
- **After a failed run** the backend keeps what it has. With no finished run at all, no line shows estimates.

### A departure's states

- **Not departed**: its departure time hasn't come and no vehicle has started it.
- **Due**: its departure time has passed, no vehicle has started it, and a vehicle is expected to drive it. At most 3 min.
- **Ghost bus**: no vehicle has started it, and
  - no vehicle is expected for it at its departure time: from the departure time;
  - its last expected vehicle is lost before +3 min: from that moment;
  - otherwise: from +3 min.

  It is placed as if it departed on time.

  It is finished once even the late end of its range has the bus at its last stop. The backend works that range out on every line with a profile. On a line whose estimates don't show, it is used for this only. With no profile, the ghost bus is finished when its window closes.
  - Where the last stop has no range, for too few past trips (part 5), the profile's median time there stands in for the late end.
  - It is never finished while the range at a stop before the last is still open: the latest late end of all counts. So no row is cut short.
  - A line the replay has no result for has no factors, so its ghost buses are finished when their windows close.
  - The window's close plays no part: the late end is usually long after it. Where it comes before it, the ghost bus is finished then all the same.
- **Tracked**: a vehicle started it. A start always wins: it turns a not-departed, due or ghost-bus departure into a tracked one, whichever vehicle it is.

The 3 min is one fixed number for every line. Only the user changes it, after measuring by hand the delay within which 19 in 20 tracked trips started.

### Expected vehicles

A vehicle is expected for at most one departure at a time. A departure can have several expected vehicles.

- **Assigned bus**: a listing makes its vehicle expected for the departure due 0 to 9 min after the listing opened.
  - With two departures in that stretch, it gets the one due closest to 8 min after the listing opened. Of two as close, the earlier. At the same time, the one whose first stop is nearest the vehicle, by its first fix after the listing opened.
  - A listing that assigns nothing makes its vehicle expected for nothing until the vehicle finishes a trip.
  - **A new listing decides afresh**, also for a vehicle that was expected for a departure or had lost one. From then the vehicle is expected for the departure the new listing assigns, or for nothing. That can be a departure it lost. Being replaced this way is not a loss. Two exceptions: the listing that opens after a blind spot assigns nothing by itself (below), and neither does one that opens while its vehicle is on a trip (below).
- **Continuing bus**: a vehicle that is back from a trip, meaning its trip arrived and upstream still lists it. On each fix it is expected for the first departure after that fix from the first stop it is nearest to then, whatever the line. A trip that ended lost is not "back".
  - A departure whose time has passed is never chosen. With none to choose, the vehicle is expected for nothing.
  - The choice is fixed at the departure's time. One departure only: the vehicle starts it or loses it.
  - A change of choice before then is not a loss.
- **A vehicle on a trip is expected for nothing.** Nothing upstream says whether it will drive its line's next departure or another vehicle will. Counting its return from how long the line's trips take named the vehicle that then started the departure 59% of the time in the record, which is too often wrong to show a rider ([Continuing buses](issues/60-continuing-buses.md)).
  - Starting a trip drops any departure a listing assigned the vehicle, which is not a loss.
  - A listing that opens during the trip assigns nothing while the trip goes on, which the listing's first fix says. If the trip is over by then, the listing decides afresh.
  - A start that is taken back was no trip. The vehicle is expected for what it was before the start, unless another vehicle has started that since.
- **Losing a departure**. An expected vehicle that hasn't started its departure loses it at the first of:
  - 3 min after the departure time;
  - another vehicle starting the departure;
  - upstream unlisting it. A listing that a blind spot closes isn't unlisted (below);
  - its start being taken back because it went into the garage or step 4 rejected it.
- **After a loss** the vehicle is expected for nothing until it next finishes a trip or a new listing assigns it a departure. That can be the departure it lost. Unless it is on a trip, it is an unmatched vehicle meanwhile, and it can still start the departure it lost.

### A start, and a start taken back

- **Live shows a start at its leave-event**, once steps 1–3 of the start rule name a departure (part 4). The departure is tracked from then and reads "departed". Live opens the vehicle's trip there too, so a later leave-event is that trip passing through.
- **Live takes the start back** only on one of these:
  - before it confirms, the vehicle is in the garage, which is known 2 min after it goes in, by the backend's clock;
  - before it confirms, the vehicle comes back within 200 m of the first stop;
  - step 4 rejects it, whenever that comes. It answers about 9 min after the leave-event, long after the start has confirmed.
- **Then** the vehicle's trip is closed, its tracked pin goes, and the departure is unstarted again: due while a vehicle is still expected and it isn't +3 yet, a ghost bus placed as if on time otherwise.
  - **In the garage**: the vehicle has lost the departure and isn't shown.
  - **Back at the first stop**: the vehicle hasn't lost the departure. It reads as a waiting bus again, and from +3 as an unmatched vehicle.
  - **Rejected by step 4**: the vehicle has lost the departure and is an unmatched vehicle.
- **Not taken back**:
  - a listing that ends before the start confirms. The lost-tracking rules apply. If it never resumes, the nightly run stores the departure as a ghost bus.
  - 25 min without confirming, while listed and out of the garage. Live does nothing. The nightly run declines the start.
- **A tracked trip on the map ends** on arrival, under the lost-tracking rules, or when its vehicle starts another trip.

### Lost tracking

- **A tracked departure becomes a ghost bus** once its latest fix is over 60 s old or its listing closes.
- **It reads exactly like a ghost bus**: no plate and no "last seen".
- **Its estimates** are the tracked estimates made at its last fix, counted down since then, each with its range at that horizon. On a line whose estimates don't show, the bus disappears from the map at the switch. Its estimates are still made there, only to say when it goes.
- **Its vehicle isn't shown** while it is a ghost bus, listed or not: its stale fix would be a "last seen".
- **It ends**:
  - a new fix while still listed: tracked again;
  - listed again within 15 min of the unlisting, on the route ahead and before arriving: the trip resumes, tracked;
  - listed anywhere else: the trip is over and the ghost bus goes;
  - once even the late end of its range has the bus at its last stop, the ghost bus goes.

### Unmatched vehicles

- **Which**: a listed vehicle that is on no trip and expected for no departure.
- **Shown** only while it is outside the garage and inside the campus polygon.
- It has no line and no arrival estimate, and nothing reads upstream's colour for it.
- **The garage polygon** runs 4 m from the road by `garajlar` and `kolej`. It must not grow toward that road, and the 150 m start radius must not grow toward the garage.

### A day with no timetable

- No departures, so no expected vehicles, no starts, no ghost buses and no estimates.
- Every listed vehicle outside the garage and inside the campus polygon is an unmatched vehicle.
- The response carries the day's holiday name or that the timetable is unavailable, the date the timetable is back and each line's first departure that day. With no later day with a timetable entered, the date and the first departures are left out. On the eve of such a day it carries the same kind and name for tomorrow (part 7).
- The live side never drops or changes a timetable by what the buses do.

### Across a blind spot

A blind spot closes every listing, so every tracked bus becomes a ghost bus carried on from its last fix. The backend acts on it once the last successful poll is 35 s old, before the logger has written its row (part 3).

- **A vehicle listed before and after** keeps the departure it was expected for. Its trip goes on by the rule for a resume: listed again within 15 min, on the route ahead and before arriving. Its new listing assigns nothing by itself.
- **A vehicle first seen after** is expected for nothing.
- **A start inside the blind spot** counts: the leave-event pairs the vehicle's last fix before the blind spot with its first one after.
- **A departure nobody started** is a ghost bus on the map. The nightly run stores it as blind (part 4).

Detail: [What does the live side load at start-up and after each nightly run?](issues/31-live-side-loading.md), [How often does the expected-vehicle rule get ghost buses wrong?](issues/10-expected-vehicle-accuracy.md), [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](issues/14-listed-vehicle-not-driving.md), [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](issues/15-unexpected-vehicle-drives-departure.md), [How should the map show a waiting or continuing bus once its departure time has passed?](issues/16-waiting-bus-after-departure-time.md), [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](issues/24-live-start-declined.md), [How should the map show a tracked bus that loses its tracking mid-trip?](issues/23-tracking-lost-mid-trip.md), [What does the map show on a holiday or a day with no known timetable?](issues/27-no-timetable-day.md).

## 7. The two responses and the page

The backend serves two responses at `api.ringnerede.com`, both for the map's own page only. Their shape can change with any deploy.

### Who does what

- **The backend decides every state and estimate**, once per fix, with the code the replay scores. The page never changes a state by itself.
- **The page does what follows from its clock**: it counts minutes down, moves pins, says which stops a ghost bus is between and counts a due departure from now.
- **How a row reads is the page's**: its wording and its rounding to minutes.

### The live response

- **The page asks every 3 s while it is visible.** It stops while hidden, asks at once when it comes back, and keeps asking through failures.
  - A request with no answer after 3 s is abandoned and counts as no answer. That is the poll interval, so requests can't pile up.
- **One response holds the whole network**, the same bytes for every phone. A stop sheet opens from what the page already holds.
- **The backend rebuilds and compresses it at most once a second**, only when something changed, and serves that copy from memory.
- **It changes only on a new fix or a state change.** Some state changes come from the backend's clock: a departure time passing, the 3 min ending, a fix turning 60 s old, the service day rolling over at 06:00.
- **It holds times, never values that depend on the clock**: no minutes to a stop, no fix age, no position of a gliding pin.
- **An unchanged answer comes back with no body.** The ETag is a weak one in double quotes, and the backend matches it ignoring the `W/` prefix.
- **The page sets no request header of its own.** The browser's cache sends the ETag, so a poll needs no permission request first.
- **The backend's time travels in the `Date` header**, which an unchanged answer carries too. The page counts down from it, not from the phone's clock. The backend allows the origin `https://ringnerede.com` and exposes `Date`.
- **A field that is rarely true is sent only while it is true.**
- **Until today is rebuilt the backend answers "not ready"**, which the page treats as no answer.

What it holds:

- **Each vehicle shown**: its plate. Only a vehicle upstream lists is shown.
  - What a vehicle is isn't sent. A tracked departure's vehicle is tracked, an expected vehicle on no trip is waiting, and a vehicle no departure names is unmatched.
  - A waiting or unmatched vehicle adds where its latest fix is and when it was listed.
  - A waiting bus also says where its latest fix is: inside the garage polygon, within 150 m of its departure's first stop, or anywhere else. One fix inside the polygon is enough here, with no 2-min stay. The page holds no garage outline.
  - An unmatched vehicle that lost a departure names it, while that departure's window is open. Meanwhile it also says where its latest fix is, as a waiting bus does.
- **Each departure of the service day that hasn't finished**: line, departure time, state (not departed, due, tracked or ghost bus), its vehicle or the listed vehicles expected for it, and the likely time at every stop passage a rider can board and at the trip's last stop.
  - Expected vehicles come nearest the departure's first stop first, by their latest fix. An expected vehicle upstream doesn't list isn't named.
  - The last stop gets no row. Its time moves the pin.
  - A tracked or ghost-bus departure adds the range at each of those stop passages. One that hasn't departed doesn't.
  - A departure that hasn't started gives its stop times as whole seconds after its departure time, one for each stop of its line's stop order.
  - A tracked departure gives its stop times the same way, counted from its latest fix. A stop the trip is past has the fix's time.
  - With its stop times, a departure gives its departed times the same way, one for each stop but the first and the last (part 5): a tracked departure, a ghost bus that lost its tracking (those of its last fix), and a departure no vehicle has started, whatever its state. They have no range, and rows don't read them.
  - A tracked bus whose latest fix shows it waiting at a stop sends that stop's departed time from past trips, and every reached and departed time after it moved by as much, their ranges with them (part 5). A ghost bus that lost its tracking at such a fix keeps them.
  - A range is its two ends, on the same clock, as it is at the fix. A stop has none when it isn't ahead of the trip's latest known stop passage, and when too few past trips have its times (part 5).
  - A ghost bus that never started gives its ranges as they are at its departure time, so they are the same in every response. The page takes a range as ended once its late end has passed, and reads an end that has passed as 0.
  - A due departure keeps its stop times as counted from its departure time. The page moves them so that the first stop's is now (part 5).
  - A tracked departure adds the point its estimates count from, a place along the path and a time: its latest fix. The place is in whole metres from the path's start, as a stop's is in the route data. The time is to the nearest second, as a stop time is. A ghost bus that lost its tracking keeps its last fix there and names no vehicle. A ghost bus that never started counts from its departure time.
  - A tracked departure adds when it started.
  - On a line whose estimates don't show, a departure has no stop times. A ghost bus there leaves the response when it is finished (part 6).
- **A line, only when there is something to say**:
  - that its estimates don't show;
  - once it has no departure left today, its next first departure and the service day that is on. Before a day with no timetable this is left out. A line with no departure at all today says nothing.
- **The day, only when today or tomorrow has no timetable**:
  - today: the holiday's name or that the timetable is unavailable, and, when a later day with a timetable is entered, the date the timetable is back and each line's first departure that day;
  - tomorrow: the same kind and name.
- **That upstream can't be reached**, only while that is so.

### Route data

- **A second response**: stops, lines, paths, where each stop sits along its path, and each vehicle's make and doors. The page fetches it once per load.
- **It has no version.** A page open across a route change holds the old data until it is reloaded.
- **The backend works out where each stop sits** (part 4). The page only places a point at a distance along a path.
- **A vehicle `vehicles.json` doesn't have** is logged, tracked and estimated like any other. Its sheet leaves out the Bus and Doors rows.

### The map

A full-screen map that stays quiet until touched: stop signs and vehicle pins, nothing else.

- **A stop sign** for every stop: a teal square with a white D, as on Turkey's bus stop signs ("Durak"), centred on the stop. Below zoom 15.5 it is a small teal square with no D. Its finger-sized target grows and shrinks with it. The selected stop's sign is a size up, always has its D, and has a teal ring outside its white edge. Pins are over signs, and a sign a pin covers stays where it is. The look is on branch `prototype/stop-pins`.
- **The basemap's own bus stops are left out**, so every bus stop on the map is one of ours. Its other transit, such as the metro, stays.
- **A selected stop is brought clear of the sheet or the column**, in one of two ways.
  - **Tapped on its sign**: where the stop closest to it is under 48 px away on screen, the map centres it and zooms in until that stop is 48 px away, up to the map's own most, zoom 18. Gıda's two stops, 8 m apart, are still about 41 px apart at 18. Otherwise the map moves only if the stop is under 48 px from the sheet, the column or the map's edge, and only until it is 48 px clear. A wide screen's whole column counts, however short its card. Banners, the map's buttons and the search box don't count.
  - **Chosen from the stop finder, or brought back by a reload**: centred, at the zoom the map is at. A list leaves no stop to mistake for its neighbour, and the selected stop's sign is over its neighbour's.
  - The map never zooms out by itself, and stays where it is when the sheet closes. It doesn't follow the sheet's height after it opened, as when a vehicle sheet takes the stop sheet's place.
- **Pins carry no labels.**
  - **Tracked bus**: a pin in its section's colour with a heading notch.
  - **Ghost bus**: a pin in its section's colour at its most likely spot, with the ghost icon.
  - **Waiting bus**: a ⏱ pin where the bus is, at the garage or anywhere else, until it starts its departure or loses it. It has no pin during a blind spot, while its listing is closed.
  - **Unmatched vehicle**: a dark fill, a dotted ring and a pale "?", never Gri Ring's grey.
- **Pins glide, tracked and ghost alike.** A pin sits where its estimate puts the bus now, along the path, all the way to the trip's last stop. A new fix that corrects a pin moves it there in about a second, backwards included, so the pin always agrees with the rows.
  - A tracked pin drives at a steady speed from its latest fix to where each stop ahead is reached, 40 m before the stop along the path, at that stop's time, and through where each is departed, 40 m past it, at its departed time. It stays where the last stop is reached.
  - **It waits at a stop for as long as buses usually do.** From where the stop is reached it drives on to the stop at the speed of the stretch before, waits there, and leaves in time to be where the stop is departed at its departed time, at the speed of the stretch after. Where the two times leave no time to wait, it drives the 80 m at a steady speed from one to the other: a stop reached at 10:00:00 and departed at 10:00:07, where each 40 m takes 5 s at those speeds, is driven through in 7 s. A latest fix at the stop has the pin wait where the fix is, and a fix before the stop drives on to it at the speed of the stretch after.
  - A pin never holds on for a fix: it goes by its times alone. A bus that departs a stop sends its next fix a while later, so a pin that held on until that fix would wait too long and then jump ahead. A bus that waits longer than usual gets later times from a fix that shows it waiting (part 5), so its pin stays at the stop and the rows after it move later.
  - A ghost pin drives and waits the same way, from its line's first stop at its departure time. The first stop's time is when it is departed (part 5), so the pin is 40 m past that stop then.
- **On a line whose estimates don't show**, a tracked pin sits on its latest fix and a ghost bus has no pin.
- **Two pins for one bus stay**: a ghost bus and the "?" of the vehicle that lost its departure, with no rule to hide either.
- **The stop finder**: a search box while no sheet is open: at the bottom of a phone's map, 270 px wide, and at the top left of a wide screen. It reads "Search stops", as does the search's own field. Typed search, Turkish-insensitive.
- **No route lines**, except what a vehicle sheet draws.

### The stop sheet

Opened by a stop sign or the stop finder. One row per arrival, in time order. A row with no arrival time is placed by its departure time.

- **Which stop passages get a row**: every stop passage a rider can board, for tracked buses, ghost buses and unstarted departures alike.
  - A trip's end gets no row. A line's first stop shows only its departures.
  - A stop a trip passes twice gets two rows. `doguYurtlar` on Sarı-Kırmızı is one stop passage and one row.
  - An out-and-back adds no row: `havacilik`'s row is timed to its stop passage on the way back.
  - A bus's rows end with its trip. Its vehicle's next trip shows as that departure's rows.
- **A row is named by the section the bus departs the stop on**: "Kırmızı Ring", not "Sarı-Kırmızı Ring". At `doguYurtlar` that is "Kırmızı Ring".
- **Kırmızı rows name the departure by its first section**: "departs 17:05 as Sarı Ring", "Departed 16:40 as Sarı Ring", "Departure 17:05 as Sarı Ring."
- **At a stop its section passes twice, a row says "to <headsign>"**: the first of the section's headsigns after that stop passage. "to Doğu Yurtlar", then "to A2 Metro Çıkışı". Rows at other stops carry no headsign.

How each row reads:

- **Tracked**: one number, "2 min", with "usually 2–3 min" under it, and "Departed 16:40" under its name. The row doesn't say how many stops away the bus is: the minutes say it better. The row reads "now" while the bus is at the stop and drops at its departed stop passage.
  - "Departed 16:40" is the departure time, not the start's time. A start a few minutes after it is the usual one: half of the logged year's started 1.1 min or more after, and 1 in 20 2.5 min or more.
    - "Departed 16:43" with nothing next to it would pass for the departure time.
  - A late start reads its own time and how late it was: "Departed 20:35 (5 min late)", and on a Kırmızı row "Departed 20:35 (5 min late) as Sarı Ring". A start is late when it reads a minute 5 or more after its departure time's, by the minutes between the two. 0.9% of the logged year's were.
    - The brackets follow the time, so that they read as how late the start was and not as how late the bus is now.
  - "now" starts where the bus's estimate puts it 40 m before the stop along the path: where the pin is. On a line whose estimates don't show, where its latest fix is.
  - The row drops once a fix has the bus more than 40 m past the stop along the path. Where the estimate puts the bus never drops a row, so the pin can be past the stop while the row still reads "now".
    - The estimate has the bus drive at a steady speed, so it puts a bus that stands at the stop past it too early, and the next fix would bring the row back. Dropped by the estimate, 55% of the record's rows came back ([58](issues/58-estimates-for-tracked-buses.md)).
  - "now" has no range under it: the row reads "now" and "Departed 16:40".
  - A range whose two ends read the same minute reads "usually 2 min". An end that has passed reads 0.
- **Ghost bus**: its range leads, "10–13 min", with "no signal" under it, and under its name it reads "Departure 17:05." The row drops once the late end of its range has passed.
  - **No row with a range shows its likely time**, and no sheet shows one at all. A guess that can be ten minutes out read as sharply as a tracked bus's number, and that time varies too much to plan by: the range is what a rider can act on.
  - The row doesn't say where the bus probably is, and neither does its vehicle sheet: its pin on the map shows that, more easily than two stop names do.
  - The range reads as it does under a tracked row: two ends that read the same minute are read once, "3 min", and an end that has passed reads 0, "0–2 min". It is always minutes, never "~19:06".
  - Once both ends read 0, in the last half-minute before the row drops, the row reads "now", with "no signal" still under it. A lone "0 min" reads nowhere on the page.
  - At a stop with no range the likely time leads alone, "12 min", over "no signal", and the row drops once it has passed.
  - A row is still placed by its likely time, so the number a ghost row leads with can read lower than the one of the tracked row above it.
- **Waiting**: minutes to the stop with "departs 20:30", and where the bus is:
  - "Bus is at the garage, departs A1 Kapısı at 20:30.", only while its latest fix is inside the garage;
  - "Bus is waiting at A2 Metro Çıkışı, departs at 15:30.", within 150 m of the first stop;
  - "Bus is on its way to A1 Kapısı, departs at 18:20.", anywhere else.
- **Due**: minutes to the stop as if the bus departed now, with "due 20:30" under them, and where the bus is, as in "Bus is waiting at A1 Kapısı, due to depart now."
- **Not departed yet**: every remaining departure of the service day, under a "Not departed yet" heading. Minutes when within an hour, "~22:05" when later, with "departs 21:10" under them.
  - A continuing bus reads like a waiting bus, by where it is. Another line's departure time is never shown.
- **Which bus a waiting, due or not-departed row describes**: the first expected vehicle the response names, the one nearest the departure's first stop. Every expected vehicle that is waiting has its own ⏱ pin. When the response names none, because the only expected vehicle isn't listed, the row says nothing about a bus: a due row reads its minutes and "due 20:30".
- **Minutes are to the nearest minute**, and a bus under half a minute from the stop reads "now". "~22:05" is to the nearest minute too.
- **On a line whose estimates don't show**: a tracked row reads "N stops away", and "now" while the bus is at the stop, a ghost row "running · position unknown", with nothing in it saying "no signal", both with "Estimates for Lacivert Ring aren't reliable enough to show." The ghost row stays at every stop until the ghost bus is finished (part 6), since the page holds no range to drop it by. A departure that is not departed or due has no stop times, so its row shows no minutes: "Departs Doğu Yurtlar at 19:00", naming the line's first stop, with the same sentence.
- **A line finished for today**: "Mor Ring finished for today · first tomorrow 20:30", naming the service day its next first departure is on. Only a line that had a departure today reads this. A line that doesn't run today isn't mentioned in the sheet.
- **At a first stop**, a departure's row drops at its start and comes back if the start is taken back.
- **Unmatched vehicles** appear in no stop sheet.

Words, not percentiles, in every row: "usually", "no signal". No trip counts. No percentiles on the page. "Departed" and "departs" everywhere.

### The vehicle sheet

Opened by a pin. The pin gets a ring, and the map draws what is left of the section that bus is on, from the bus to the section's end, in the section's colour. The sections after it aren't drawn: a bus on Sarı Ring has a yellow line to where Kırmızı Ring begins, and a red one once it is on Kırmızı Ring. A waiting bus gets the whole of its departure's first section.

- **Title**: section swatch and section name, with no icon. Under it a line of status: "Tracked · departed 16:40", and after a late start "Tracked · departed 20:35 (5 min late)", as a stop sheet's row reads the two.
- **Tracked or waiting**: Departure, Plate, Bus (make and model), Doors. A waiting bus adds Listed at.
  - A waiting bus's status reads where it is and when it departs, naming the first stop once: "At the garage · departs A1 Kapısı at 20:30", "Waiting at A1 Kapısı · departs at 20:30" or "On its way to A1 Kapısı · departs at 20:30".
  - A due bus's status reads "Not departed · due 20:30, departs now · waiting at A1 Kapısı".
- **Ghost bus**: Departure, and Confidence as "±1.4 min". A bus that lost its tracking reads the same: no plate and no "last seen".
  - A tracked bus's open sheet goes on as the ghost bus's when it loses its tracking, and as the tracked bus's again when it is back. Its pin is the same pin throughout.
  - The sheet is named by the section the pin is on, and its status reads "Ghost bus · no signal".
  - **Confidence** is half the time between the two ends of the range at the next stop, as the response holds them. The next stop is the first stop a rider can board whose likely time hasn't passed, or the last such stop once none is left.
- **Unmatched vehicle**: titled "Unknown Ring". Departure "Unknown", Plate, Bus, Doors, Listed at, then "No arrival estimate."
  - One that lost a departure, while that departure's window is open: "No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed." The departure is named by its first section, as a Kırmızı row names it. Its status reads "Listed, waiting at A1 Kapısı" within 150 m of that departure's first stop, and "Listed" anywhere else.
- **×** returns to the stop sheet the pin was tapped from, or to the bare map.

### A day with no timetable

- **A banner on the map**. The stop finder stays at the bottom:
  - on a holiday: "**Cumhuriyet Bayramı** · no timetable today. Buses are shown live, without their line or arrival times.";
  - otherwise: "**Timetable unavailable** today. Buses are shown live, without their line or arrival times."
- **Every pin is an unmatched vehicle's.** Its sheet: "Unknown Ring", "Line unknown · Cumhuriyet Bayramı" or "Line unknown · timetable unavailable", then "No timetable today, so no line and no arrival estimate."
- **The stop sheet lists no buses**: "No timetable today, so no arrival times here.", then when the timetable is back and each line's first departure at this stop, such as "Timetable back Mon 28 Sept: Sarı-Kırmızı Ring first 09:00 …". If no line stops there, it says so. With no later timetable entered, the sheet stops after its first sentence.
- **On the eve**, a finished line reads only "Sarı-Kırmızı Ring finished for today". One line under the finished lines reads "No timetable tomorrow (Cumhuriyet Bayramı)" or "Timetable unavailable tomorrow".

### Losing contact

- **With the backend.** Once the newest answer is 10 s old, everything stops and turns grey: pins and rows. At 60 s old, pins and rows are removed. The stop signs stay. The next answer brings everything back.
  - A banner reads "No connection · last updated 16:52:10" once the newest answer is 10 s old and the page has been visible for the last 10 s. Time while the page was hidden doesn't count, so a page that comes back and gets an answer shows no banner.
  - "Not ready", a Cloudflare error page and a request abandoned after 3 s count as no answer.
  - A page opened while the backend is down shows a basemap and "No connection", with no time and no stop signs.
- **With upstream, while the backend is fine.** A banner reads "Live positions unavailable right now. Showing estimates." On a day with no timetable it reads only "Live positions unavailable right now.", under the day's banner. It appears 35–38 s after the last successful poll, when the blind spot starts, and a stopped logger or a stopped Postgres shows it too.

### The page

- **Stack**: React, Vite and TypeScript, Tailwind 4 with the `cn` helper (clsx and tailwind-merge), lucide-react for icons, luxon for times. If the page needs animation or state management, it uses Motion and zustand, not code written from scratch. Motion is the `motion` package, imported from `motion/react`: the library that was framer-motion. No router and no data library.
- **The map**: MapLibre GL 6 through react-map-gl (`react-map-gl/maplibre`).
  - A gliding pin is moved through the marker the component hands out by ref, not through React props.
  - The user's style, `basemap-style.json`, ships with the page. It is on the prototype branches today.
  - Tiles, map fonts and map icons come from OpenFreeMap's public servers. When they can't be reached the basemap is blank, and stop signs, pins and sheets still work.
  - The map's credits are on the welcome card's About page, which only the ? opens, each a link: OpenFreeMap, © OpenMapTiles, and Data from OpenStreetMap contributors, to OpenStreetMap's copyright page. The map has no ⓘ.
  - The rider's own location: MapLibre's location button, under the zoom buttons. The position never leaves the phone.
  - The zoom and location buttons are round, 40 px, in the search box's look: white, the line colour's edge, the sheet's shadow. Zoom in and out share one pill, with a short line between them; the location button is a pill of its own. Their icons are Lucide's plus, minus and locate-fixed, in the buttons' ink, drawn in the stylesheet. The location button's centre fills in, in the accent colour, while the map follows the rider, and turns the warning colour when locating fails; while it waits for a position it pulses. No grey on hover, since on a phone it would stay after a tap; keyboard focus shows as an accent outline. The look is on branch `prototype/onboarding`.
  - A **?** under the location button, one of the map's own buttons in their look, on a phone and a wide screen alike, opens the welcome card again at its first page, with all three pages. Its icon is Lucide's question mark.
- **On a phone, a sheet lies over the bottom of the map**, at most 58% of the page, and the map keeps its height. Its title and × stay at the top as its rows scroll, and × is the one way to close it: it has no handle and isn't pulled. The stop finder's search covers the page.
- **On a wide screen**, 768 px wide and up, the map takes the whole screen. A column 380 px wide at its left holds the banners and under them the search box, the stop finder's search or a sheet, as a card. The map stays there to tap while the search is open. A selected stop is brought clear of the column (The map). The look is variant A on branch `prototype/desktop-sheets`.
- **The welcome card**: a first visit opens it over the dimmed map, a sheet at a phone's bottom and a card in a wide screen's middle. The look is on branch `prototype/onboarding`. A first visit shows its first two pages, and the ? all three, so a first visit gets to the map sooner. The card is as tall as the tallest page it shows, so its buttons don't move between its pages; under them are a dot per page it shows, which goes to that page, Back from the second page on, and Next, or Got it on the last page it shows.
  - **Reading the map**: what a tracked bus's and a ghost bus's pins mean, each beside its pin in Mor Ring's colour, and that a stop's sign, beside it, is tapped or searched for to see when the next buses arrive. An unmatched vehicle's pin isn't on it: a day with no timetable has its banner.
  - **Not on the map**: Turuncu and Turkuaz Ring, which upstream never lists, beside their two faded pins with a ⊘; their colours live with the card, since `data/` has neither line. And Kahverengi Ring before 18:20, when EGO drives its route with its own buses, beside the EGO bus drawing. 18:20 is written into the copy, not read from the timetable.
  - **About RingNerede**, only when the ? opens the card: that it is unofficial, not affiliated with or endorsed by METU or EGO, that arrival times and ghost buses are estimated, and at its foot the map's credits.
  - **Got it is the only way out**: no ×, and neither Escape nor a tap outside closes it. It is remembered as one flag on the phone, with no version, so the card doesn't open by itself again on a reload, in a new tab or after it changes. A phone that can't store it gets the card on every visit.
- **Sheets spring as they open, close and change height**, on Material 3's springs: the default spatial spring (stiffness 700, damping ratio 0.9) for what moves or grows, and the effects spring (stiffness 1600, damping ratio 1) for every fade. The look is on branch `prototype/sheet-motion`.
  - On a phone, a stop or vehicle sheet comes up from the bottom edge and goes back down there. From one sheet to the next it stays up, and its top edge springs to its new height.
  - A phone's stop finder only fades: a search box that moves as it takes focus has the phone scroll after it.
  - On a wide screen, a card, the search included, grows a little from its top as it fades in, and shrinks back as it fades out, over the search box, which is back at once. Its foot springs when it changes height.
  - With reduced motion asked for, sheets and cards only fade, height changes jump, and so do the map's moves.
- **Look and copy**: Inter, bundled with the page, with fixed-width digits for plates and times. Light only. English only, with all rider copy in one file. Times show in 24-hour Europe/Istanbul time, whatever the phone is set to.
- **Back does what × does.** Opening a sheet from the bare map adds one history entry, and going from one stop to another replaces it. × goes back in history too. Back goes: vehicle sheet, the stop sheet it was opened from, the bare map, out of the site.
- **Nothing about the open sheet is in the URL.**
- **A reload brings back the open sheet**, from the tab's history entry, as when a phone throws a tab in the background away. A vehicle sheet reloaded this way goes back to what was under it. A new tab opens on the bare map: nothing about the open sheet is stored on the phone, since a rider opens the page wherever they are. The welcome card's flag is the one thing stored.
- **No manifest and no service worker.**
- **Old phones**: the build targets iOS 15, which nobody has run it on. A map that fails to start doesn't take the page down: the stop finder and the stop sheets need no map. No check and no message for a phone that can't run the page.
- **Old tabs**: nothing detects a tab older than the backend. It shows wrong or empty rows until the rider reloads it.

Detail: [How do phones get live positions and estimates from the server?](issues/30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](issues/07-ghost-bus-map-ux.md), [Which stops and passages get an arrival row?](issues/25-arrival-estimate-stops.md), [How should the map show a waiting or continuing bus once its departure time has passed?](issues/16-waiting-bus-after-departure-time.md), [How should the map show a tracked bus that loses its tracking mid-trip?](issues/23-tracking-lost-mid-trip.md), [What does the map show on a holiday or a day with no known timetable?](issues/27-no-timetable-day.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](issues/22-split-ghost-bus-bar.md), [Which frontend framework and map library does the map use?](issues/32-frontend-stack.md).

## 8. Processes, tables and deploys

Two always-on processes on the Oracle server, each with its own image: the logger and the backend. They share one Postgres and no code. Cloudflare Pages builds and serves the page. The server's address and host name are never written in the repo.

### The pieces

| Piece | What it does | Where it runs |
|---|---|---|
| Logger | polls upstream every second, writes the record | its own image, always on |
| Backend | holds today's state and answers phones | its own image, always on |
| Nightly run | derives trips and stop passages, reruns the replay | a command the backend starts at 06:05 |
| 09:00 check | sends the ntfy reminders | a command the backend starts at 09:00 |
| Legacy import | brings the legacy logs in | a command run by hand |
| Page | the map | Cloudflare Pages |

- **The commands live in the backend's image**: the nightly run, the 09:00 check, the legacy import and the loader's check.
- **Two timers in the backend** start the nightly run and the 09:00 check, each as its own process. The backend keeps answering phones meanwhile, and a crash in a run can't take it down.
  - A timer fires at its hour only. A backend that is restarting at 06:05 skips that night's run, and the next run makes it up.
  - A run cut off by a redeploy writes nothing.
- **A run by hand** is the same command, typed in the backend container's terminal, in Dokploy's panel or over SSH. A nightly run for a date range and the import are started this way.

### Folders

```
apps/logger       its own image: polls upstream, writes the record
apps/backend      its own image: live state, the two responses, the timers, the commands
apps/web          the page, with basemap-style.json
packages/types    the two responses' types, used by apps/backend and apps/web
packages/db       numbered SQL files and the command that applies them
data/             at the repo root, copied into the backend's image
```

- **One pnpm workspace**: `pnpm-workspace.yaml` lists `apps/*` and `packages/*`, with one lockfile. `apps/backend` and `apps/web` depend on `packages/types` as `workspace:*`. Each Dockerfile installs only its own app's dependencies.
- **Stack**: TypeScript, Hono, luxon, turf and postgres.js on the server side.
- **No shared rules package.** Schedule loading, the projection, the start and expected-vehicle rules, the predictor and the derivation are folders inside `apps/backend`.
- **The logger and the backend share no code, only the tables.**

### How the logger and the backend talk

- **Only through Postgres.** Neither calls the other, and the logger doesn't need the backend to be up.
- **The backend has one read**: everything after the last row it read, from observations, listings and blind spots, along with which of its open listings have closed, the time of the last successful poll and the newest finished nightly run. A row from before today's 06:00, such as an imported one, is skipped. It runs on each Postgres notification and every 3 s regardless (part 6).
- **A notification carries nothing. It means "read now".** One sent while the backend's listening connection is down is lost, and the 3 s read picks the row up.
- **Upstream going quiet writes nothing, so nothing notifies.** The backend sees it on the 3 s read, once the last successful poll's time is 35 s old.

### When something stops

- **The backend.** The record is untouched. Phones show "No connection" (part 7). Docker restarts a crashed container by itself.
- **The logger, or upstream.** The two look the same to the backend: the time of the last successful poll stops moving. The upstream banner shows, and every tracked bus becomes a ghost bus carried on from its last fix. The first poll back writes, notifies, and the map recovers at once.
  - Under 35 s without a successful poll, nothing is recorded and listings carry on.
  - From 35 s it is a blind spot. The first poll back writes its row (part 3).
- **Postgres.** Polls can't be written and are lost, so the stretch is a blind spot. The backend keeps answering phones from memory and shows the upstream banner. Both processes reconnect by themselves.
- **Nothing tells the user that the logger has stopped.**
- **What can cut the record**: the logger's own restarts, Postgres stopping and the server rebooting. A backend restart, a nightly run, a page deploy and a timetable push can't.

### Tables

- **Numbered SQL files in `packages/db`, applied by hand with `pnpm db:setup`.** A table remembers which files were applied, and the command applies the rest. Nothing is applied at start-up. The same command sets up a local database.
- **Run the command, then push.** The version still running has to work with the changed tables meanwhile, so a change may only add a table or a column. Removing one takes two pushes: first the code stops using it, later the command drops it.
- **It runs from the user's laptop**: directly from the user's home address, through SSH from anywhere else.
- **What the tables hold**:
  - the record: observations, listings, blind spots and the time of the last successful poll (part 3);
  - derived: trips, stop passages, each service day's fingerprint, the replay's results and the finished-run rows (parts 4 and 5).

### Deploys

A push to `main` redeploys a piece only when it touches that piece's folders: Dokploy's Watch Paths for the two images, Pages' build watch paths for the page.

| Piece | Redeploys when a push touches |
|---|---|
| Logger | `apps/logger` |
| Backend | `apps/backend`, `packages/types`, `data` |
| Page | `apps/web`, `packages/types` |

- A push that touches only tickets, docs or `packages/db` deploys nothing. Neither does a change to the lockfile alone: Deploy in Dokploy's panel does that by hand.
- **Backend: the new one starts first.** Dokploy stops the old container only once the new one is healthy, with a health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"`.
  - `/health` says healthy only once today is rebuilt. Docker asks every 5 s.
  - A version that can't load `data/`, or can't read a table it needs, never turns healthy, and the old one keeps running. Only Dokploy's panel shows the failed deploy.
  - While both run, a phone may be answered by either. Both rebuilt today from the same record, so they agree.
  - A swap under way at exactly 06:05 or 09:00 fires both backends' timers. Nothing guards against it.
- **Logger: the old one stops, then the new one starts.**
  - The logger handles Docker's stop signal and exits at once.
  - A starting logger reads the open listings and the last successful poll's time from Postgres, and carries on from there.
  - Under 35 s without polls leaves no trace in the record.
  - A new logger that crashes at start leaves no logger running until the user notices.
- **Builds.** Dokploy builds each image on the server, from that app's own Dockerfile, while the old version keeps running. Pages builds `apps/web` with pnpm through its git integration.
- **Nothing orders the page's deploy and the backend's.** Both start from one push and finish minutes apart.

### Dokploy

- **Two applications**, the logger and the backend, each deploying from the GitHub repo on a push to `main` that matches its Watch Paths.
- **Postgres**: a new database run by Dokploy on the same server, apart from the legacy ones.
  - Reachable from outside only from the user's home address, since 13 Oct 2026 (part 11).
  - Dumped to Cloudflare R2 every night at 06:30, keeping the last 14. If Dokploy's backup form has no keep-count, an R2 lifecycle rule deletes dumps older than 14 days.
- **Environment variables, set in Dokploy**: the Postgres address for both applications. For the backend also the ntfy address with its topic, and the two legacy databases' addresses.

### Cloudflare

- **`ringnerede.com` is the page**, on Pages. `www.ringnerede.com` redirects to it.
- **`api.ringnerede.com` is the backend**: a proxied record to the server, a Let's Encrypt certificate on Traefik, and Cloudflare on Full (strict). It works as a firewall, and the live response doesn't rely on its cache.
- **Ports 80 and 443 stay open to everyone.** The protection is that the server's address isn't published, so every project on the server stays proxied.
- **Off for `ringnerede.com`**: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries. They can remove an ETag.
- **Pages makes browsers re-check every file on each load**, so a reload always gets the newest page.
- **To test once live**:
  - that an unchanged answer comes back through Cloudflare with no body;
  - in Safari and Chrome, that an unchanged answer still gives the page a fresh `Date`;
  - whether Cloudflare Free honours a cache time of a few seconds set by the backend's own headers.

Detail: [How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md), [What does the live side load at start-up and after each nightly run?](issues/31-live-side-loading.md), [How do phones get live positions and estimates from the server?](issues/30-serving-phones.md), [Which frontend framework and map library does the map use?](issues/32-frontend-stack.md).

## 9. Timetable edits and reminders

### Editing `data/`

- **All of `data/` is files in git**, built into the backend's image. A running backend never sees its files change. v1 has no editing screen.
- **The user edits from the phone by telling Claude.** Claude makes the edit, runs `pnpm check-data`, commits to `main` and pushes.
- **The push deploys at once, at any hour**, and redeploys only the backend.
- **Today is redone from 06:00 under the new files**: the new backend rebuilds today with them. Buses already on a trip get their line and estimates at once.
- **Past days** are re-derived by the next nightly run when their timetable changed, through each day's fingerprint. After a change to a path, a stop or a polygon, the nightly run is run by hand over all history (part 4).
- **A bad edit that gets pushed**: the new backend refuses to start, never turns healthy, and the old one keeps running on the old files. Nothing tells the user. There is no check in the build and no Dokploy message to ntfy.

### The ntfy messages

Three kinds, all to the address and topic in the backend's environment.

- **No timetable.** The 09:00 check looks at today and tomorrow. If either is out of semester with no holiday and no temporary entry, it sends one message naming the uncovered stretch, which ends the day before the next semester or temporary entry starts:

  > No timetable for Sat 20 Jun – Sun 12 Jul. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only.

  - It first comes the morning before the stretch, then every morning inside it, and stops once an entry covers the stretch. Past days never remind.
  - It also comes when next year's semester dates are missing, since those days count as out of semester.
  - When nothing later is entered, the stretch has no end and the message begins "No timetable from Sun 20 Jun on."
  - It carries no link.
- **The nightly run didn't finish.** When no nightly run has finished since 06:00, the 09:00 check sends, every morning until one finishes:

  > The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.

- **A line starts or stops showing estimates.** The nightly run sends one message for each line and semester status that does, with its trip count (part 5).

Detail: [How does the user change a timetable without disrupting service?](issues/35-timetable-editing.md), [How does the user find out the map is on the wrong timetable?](issues/28-unannounced-schedule.md), [What does the live side load at start-up and after each nightly run?](issues/31-live-side-loading.md), [When does the replay rerun, and how does a line near a bar stay put?](issues/29-replay-reruns.md).

## 10. The switch

One sitting, once everything is built, straight onto the real host names. Today `ringnerede.com` is a prototype page on Cloudflare Pages and `api.ringnerede.com` is an Express app on the server, which is also the legacy logger. Nobody uses either. There is no trial address and no way back to the old site.

1. `pnpm db:setup` creates the tables.
2. The logger starts. Its record begins here.
3. The backend starts on `api.ringnerede.com`. The Express app loses that name and keeps running, only as the legacy logger.
4. The import, by hand in the backend's container. It stops where step 2 began. The running backend skips its rows from before today's 06:00 (part 6).
5. The backend is restarted. The import also added today's rows from before step 2, and the running backend read them after the newer rows it already held. The restart rebuilds today from the record in time order.
6. A nightly run by hand over all history. The backend learns of it and reloads history without a restart. Lines with 30 scored trips then show estimates.
7. The new page gets its own Pages project and takes `ringnerede.com`. The old Pages project is deleted. `www.ringnerede.com` gets its record and its redirect.

- Between steps 3 and 7 the old page shows nothing.
- The legacy databases stay where they are, untouched and read-only to v1. The import can be rerun from them.

Detail: [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](issues/34-cutover.md).

## 11. After the switch

- **Both loggers run for a couple of weeks.** No fixed length, and no condition that code checks. Upstream gets two polls a second for that time.
- **While the legacy logger runs, the new record can be started again without a hole**: the logger is fixed, the rows it wrote are deleted and it starts again. The import is rerun and fills that stretch from the legacy rows, the nightly run is rerun by hand, and the backend is restarted, so it rebuilds today from the new record.
- **Live rules use listings as the new logger records them.** The 40-min cap on an open trip stays, unmeasured.

### The comparison

v1 ships no script for it. A couple of weeks after the switch, the user asks a Claude session to work through this list:

1. **Legacy fixes missing from the new record**, per service day. Both loggers poll the same upstream every second, so a legacy fix should be in the new record with the same plate and position at the same time.
2. **Whether redeploying the logger once leaves a blind spot.** Press Deploy on the logger and look at the blind-spot table.
   - No row: the gap was under 10 s, which is all that matters.
   - A new blind spot: the logger's stop and start need fixing, since every later logger deploy would leave one.
3. **How often blind spots start, how long each lasts, and how many listings each one closed.** If upstream or the network often drops for a little over 10 s, the user raises the 10 s, and the lengths say to what.
4. **How often upstream dropped a bus and listed it again within 330 s.** For information only.

Trips aren't compared.

### What follows

- **If the records agree**, the Express app is deleted, and its daily cleaner goes with it. From then on a fault in the new logger is a blind spot for good.
- **If they don't**, the new record is started again, as above.
- **The comparison of 21 Oct 2026 raised the 10 s before a blind spot starts to 30 s, and kept the window's 5 min.**
- **The revisit of 22 Nov 2026 raised the 30 s to 35 s, and kept the 5 min** ([Revisit the 30 s and the 5 min after a month](issues/67-revisit-after-a-month.md)). 25 of the 30 blind spots of its first 28 days were 31–34 s long, and no early departure was missed.
- **Release is the day the user first tells people about the map.** Nothing technical waits on it. Postgres was closed from outside but for the user's home address on 13 Oct 2026, which cut the legacy logger off. The laptop reaches it directly from home and through SSH from anywhere else, `pnpm db:setup` and the comparison included.

Detail: [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](issues/34-cutover.md), [How is v1 split into processes and packages, and deployed on Dokploy?](issues/33-processes-and-packages.md).
