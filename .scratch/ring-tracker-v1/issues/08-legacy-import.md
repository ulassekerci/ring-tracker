# How do the legacy logs get into the new schema?

Type: grilling
Status: open
Blocked by: 05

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
