# How do the legacy logs get into the new schema?

Type: grilling
Status: open
Blocked by: 05, 13, 18

## Question

How is the legacy year of data brought into the new logger's schema so the predictor can learn from it?

- Re-derive trips from raw rows, or keep legacy `trip_id`s? Legacy trip boundaries are unreliable: a garage fragment starts 8 minutes before each departure, and some trips stay open while the bus idles.
- Assign each legacy trip's line from route geometry and schedule rather than the logged upstream color? The color was wrong on summer weekends.
- Include `ring_archive` or not, and with what flag?
- How are rows without `fix_ts` (everything before 2026-08-03) marked?
- A one-off script, or something that can be re-run while the legacy logger keeps running?

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **Days with no known timetable.** The logged year includes holidays and 2026-07-01 to 07-12, an `unknown` temporary schedule. How are trips on those days imported when there's no departure to match them to?
- **The semester break.** Logged days in Semester Break 2026 (02-08 to 02-15, after the logger downtime) match against that temporary schedule, not the default.
- **Changed schedule data.** Past dates resolve through `data/schedule.json`. If an entry is added or corrected later, can the import be re-run over those dates?

From [What should the new logger store?](05-logger-storage.md):

- **The new schema.** The logger stores observations, listings and coverage. Trips and stop passages are derived from those by the nightly code, which also runs over any date range.
- **Observations** have an autoincrement `id`, `timestamp` (poll time), `plate`, `lat`, `lng`, `addr`, `dir`, `sp`, `clr`, `ago` and `key`, one row per new fix.
  - Legacy rows are already one per new fix.
  - Legacy `address`, `color` and `state` map to `addr`, `clr` and `key`.
  - Legacy has no `dir` or `sp`, and no `ago`: only `fix_ts`, from 2026-08-03.
- **Listings and coverage don't exist in the legacy logs, but derivation needs both.**
  - Listings are `plate`, `listed_at` and `unlisted_at`. A trip is lost when its listing closes.
  - Coverage is the intervals of successful polls, plus gaps. A departure is uncovered when it overlaps a gap.
  - Parked trackers report at least every 300 s, so a gap under that between a vehicle's legacy rows doesn't mean it was unlisted.
- **Days with no known timetable get no trips**, imported or not. Their observations can still be imported.

From [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md):

- **Legacy rows aren't one per fix.** This corrects the comment above ([fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md)).
  - 27% of `ring_history` rows repeat the previous row's position.
  - Checked against `fix_ts`, 99.8% of those repeats are the same fix served again, its age growing up to 300 s. In Nov–Jan the same fix was rewritten every 11 s.
  - Merge repeats into one fix, timed at its first row, before deriving anything. Otherwise fix gaps look shorter than they are.
- **Stop passages from imported trips follow the predictor's rules.** Drop a passage whose fix gap is over 60 s after merging, and take the last stop from the trip's arrival.
- **`ring_history` trips start already past their line's first stop**, so a "left first stop" passage can't be derived for them.
- **Off-route fixes.** Many Sarı-Kırmızı fixes near `isBank` and `havacilik` sit about 190 m off the route: [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md).

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **Sep 2025–Jan 2026 starts.** Ticket 01's 350 m allowance lets in 17 of the extra service's runs, one of them matched to the 17:05 on 2025-12-12. Requiring a fix within 150 m of the first stop rejects them. It also rejects 334 real trips on the legacy tables' rows, but only 3 with the 2026-01-18 backup's rows added.
  - How the import handles that waits on [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md).
- **Rows deleted from the legacy tables are in the 2026-01-18 backup** (`RESTORED_DATABASE_URL`), including Sep 2025–Jan 2026's garage and off-campus rows and 12 more runs of the extra service. Its trip_ids are from before the 2026-01-28 re-segmentation.

From checking what legacy rows hold before a trip leaves its first stop, with the 2026-01-18 backup's rows added ([pre_departure.py](../assets/pre-departure-rows/pre_departure.py) → [output](../assets/pre-departure-rows/out/pre_departure.txt), [garage_and_fragments.py](../assets/pre-departure-rows/garage_and_fragments.py) → [output](../assets/pre-departure-rows/out/garage_and_fragments.txt)):

- **Before Feb 2026 the approach survives only in the backup.** Counted over driven `ring_history` trips from `a2Metro` that don't follow another trip by the same vehicle within 20 min: 899 in Sep 2025–Jan 2026, 1,667 in Feb–Aug 2026.
  - Before Feb, 97–100% have an approach fragment before them, in the backup. It covers a median 2.5–3.8 min before leaving, and 8–18% of trips have a garage fix.
  - 97–100% have a poll within 150 m of `a2Metro` before leaving, 61–84% in their own `trip_id`.
- **From 2026-02-08 the approach stays in the tables.** About 99.5% of trips have an approach fragment before them, in `ring_archive`. It usually starts in the garage (84–96% of trips have a garage fix) and covers a median 9.0 min before leaving.
  - The poll near `a2Metro` is often in that fragment, not the trip: 67–79% of trips have one in their own `trip_id`, 99–100% counting the fragment. Starts have to come from all of a vehicle's rows, not from one `trip_id`.
- **`a1Kapisi` and `doguYurtlar` trips differ less.** Before Feb, nearly all of the 119 such trips have an approach fragment before them, in `ring_archive` or the backup, covering a median 7–9 min before leaving. 0–7% have a garage fix, against 24–56% from Feb.
