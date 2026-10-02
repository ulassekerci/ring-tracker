# How do the legacy logs get into the new schema?

Type: grilling
Status: resolved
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

- **The new schema.** The logger stores observations, listings and blind spots. Trips and stop passages are derived from those by the nightly code, which also runs over any date range.
- **Observations** have an autoincrement `id`, `timestamp` (poll time), `plate`, `lat`, `lng`, `addr`, `dir`, `sp`, `clr`, `ago` and `key`, one row per new fix.
  - Legacy rows are already one per new fix.
  - Legacy `address`, `color` and `state` map to `addr`, `clr` and `key`.
  - Legacy has no `dir` or `sp`, and no `ago`: only `fix_ts`, from 2026-08-03.
- **Listings and blind spots don't exist in the legacy logs, but derivation needs both.**
  - Listings are `plate`, `listed_at` and `unlisted_at`. A trip is lost when its listing closes.
  - A blind spot is a stretch no successful poll covers. A departure that overlaps one is blind.
  - Parked trackers report at least every 300 s, so a gap under that between a vehicle's legacy rows doesn't mean it was unlisted.
- **Days with no known timetable get no trips**, imported or not. Their observations can still be imported.

From [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md):

- **Legacy rows aren't one per fix.** This corrects the comment above ([fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md)).
  - 27% of `ring_history` rows repeat the previous row's position.
  - Checked against `fix_ts`, 99.8% of those repeats are the same fix served again, its age growing up to 300 s. In Nov–Jan the same fix was rewritten every 11 s.
  - Merge repeats into one fix, timed at its first row, before deriving anything. Otherwise fix gaps look shorter than they are.
- **Stop passages from imported trips follow the predictor's rules.** Drop a passage whose fix gap is over 60 s after merging, and take the last stop from the trip's arrival.
- **`ring_history` trips start already past their line's first stop**, so their first-stop passage comes from the vehicle's earlier rows ([What is a trip's stop passage at its first stop?](26-first-stop-passage.md)).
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

## Answer

The import loads legacy rows as **observations**, reconstructs the two things the legacy logger never stored (**listings** and **blind spots**), and then hands the range to ticket 05's nightly derivation. Nothing about trips is legacy-specific: the import runs the same rules as live and nightly, so the predictor never learns from trips admitted by a different rule.

### What it reads

The union of three read-only sources: the 2026-01-18 backup (`RESTORED_DATABASE_URL`), `ring_history` and `ring_archive`.

- **`id` is the key across all three.** It is preserved when the daily cleaner moves a row to `ring_archive`, and it means the same row in the backup: over ids 200000–260000, all 51,182 rows present in both the backup and the live tables had identical `plate`, `timestamp`, `lat` and `lng`. Zero mismatches.
- **The backup is a strict superset for its window** (2025-09-25..2026-01-17): no row in the tables from that window is missing from it. The union is still the rule, for one code path rather than two.
- **`ring_archive` carries no flag and gets no special handling.** The cleaner's verdicts — left campus or parked, unusually long or short, did not leave departure, partial — are trip-level judgements made by rules the new derivation replaces wholesale ([legacy-cleaner.ts](../assets/legacy-cleaner.ts)). Its rows are plain observations. Current sizes: `ring_history` 856,239 rows, `ring_archive` 106,466, backup 511,089.

### Observations

- **One observation per fix, not per row.** 27% of `ring_history` rows are the same fix served again, which does not satisfy the new logger's contract, so the import merges repeats and writes one observation timed at its **first** row.
  - This is nearly lossless: on the 61,604 fixes that carry `fix_ts`, the age at first sighting is **0 s for 94.4%**, ≤30 s for 98.4%, p99 96 s. The first row is the fix.
  - Nothing is destroyed — the legacy databases stay read-only and intact, so a re-import can always go back to the raw rows.
- **What counts as the same fix**: one rule, two implementations of the same identity test. `fix_ts` where it exists (2026-08-03 onward), identical position before it.
  - Ticket 06's 99.8% agreement check *is* this proxy validated against the exact test.
  - Position-identity collapses a stationary vehicle's genuinely distinct fixes into one, which manufactures an apparent fix gap over 60 s and makes the derivation drop that stop passage. Dropped passages are the slow ones, so the proxy biases learned travel times slightly fast; the exact test is used wherever it is available to reduce that.
  - **Accepted caveat**: Summer School 2026 (07-13..09-13) straddles the 08-03 boundary, so that profile cell learns from both implementations. The difference is small in that era — only 3.4% of its fixes repeat at all.
- **Columns**: legacy `address`, `color` and `state` map to `addr`, `clr` and `key`, stored raw and never read to decide a line or a stop. `dir` and `sp` are NULL always — legacy has neither. `ago` is `timestamp − fix_ts` where `fix_ts` exists, NULL otherwise; rows before 2026-08-03 are not marked in any other way.
- **`legacy_id`** holds the legacy row id. It marks legacy origin and is the idempotency key for re-runs.

### Listings

Inferred with a **330 s split** between a vehicle's consecutive rows, as ticket 18's research did, chosen because a parked tracker reports at least every 300 s so a shorter silence proves nothing.

- **Imported listings are systematically coarser than live ones.** The new logger closes a listing after 10 polls without the plate; a legacy trip whose tracker went quiet for 200 s stays tracked where a live one would be lost. Accepted: a shorter split would fabricate listing churn the legacy serving cadence cannot distinguish from a parked tracker.
- Ticket 18 already drew the consequence — real listings will re-list more often, which makes its geometry layer more valuable, not less — and left "what the 40-min sequencing cap becomes under real listings" open. That question belongs to the new logger, not to the import.

### Blind spots

The two ways history goes missing leave **opposite** traces, so blind spots come from two sources.

- **Deletions leave id holes while the logger was up.** These are found mechanically after the union, and bracketed precisely by the timestamps of the rows on either side.
- **Downtime consumes no ids at all**, so it is mechanically invisible and has to be named by hand.

Both are recorded as one concept. Ticket 05's blind spot already records *why*, so `rows deleted` sits alongside `logger down` as another reason. A deleted stretch is not literally a failed poll, but the consequence is identical — the logs cannot speak for it — and nothing downstream asks a different question of the two.

**Id holes over the whole year**, from the union:

| month | id holes | missing ids | span |
|---|---|---|---|
| 2025-09 | 72 | 4,529 | 09-25..09-30 |
| 2025-10 | 1,538 | 4,186 | whole month |
| 2025-11 | 11,686 | 21,428 | whole month |
| 2025-12 | 11,932 | 22,332 | whole month |
| 2026-01 | 3,746 | 9,018 | 01-01..01-17 |
| 2026-02 | 638 | 7,323 | 02-08..02-16 |
| 2026-03 → 2026-09 | **0** | **0** | — |

The backup fills everything through 2026-01-17, so only two permanent holes survive the union: about 4,010 ids on 2025-09-25..26 (the backup's own) and 7,323 on 2026-02-08..16. **After 2026-02-16 the record has no holes at all.**

- **2026-02-08..16 is deletion, not downtime.** The logger was up and consuming ids: daily row counts are 933, 52, 83, 1,582, 95, 135 and 120 against roughly 4,000 on either side, and 02-12 alone jumps id 519,850 → 523,365. The backup ends 01-17, so these are unrecoverable. The id holes produce the blind spots without anyone listing them.
- **2026-01-18..02-07 is downtime.** `2026-01-17 20:09` is id 515112 and the very next row is id **515113**, three weeks later on 2026-02-08. Zero ids consumed across three weeks of wall clock.
- **2026-07-06..07-12 is downtime too.** The last row of 07-05 is id 914296 and the first of 07-13 is id **914297** — the same signature. Service always runs, and buses were listed on 07-01..05 and from 07-13, so a week without a row is the logger down ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)). It sits inside the `unknown` July schedule, so it gets no trips either way.

**The hand list lives in `data/`**, next to `schedule.json`: it is a fact about history in the way `holidays` is, `data/` is already defined as everything the code reads, and re-runs must be reproducible rather than depending on a side effect of an earlier run.

**It holds two ranges: 2026-01-18..02-07 and 2026-07-06..07-12.** No further hunt for outages — the user does not have the dates and the cost of missing one is bounded and reversible:

- A missing range means some departures in it are labelled ghost buses when in truth nobody was watching. The predictor never reads them (it learns from tracked trips only), so it is a blemish on the honesty of history, not something v1 serves to a rider.
- The import is re-runnable, so adding a range later and re-deriving fixes it completely.

### Trips and stop passages

Derived by ticket 05's nightly code over the imported range, with no legacy-specific rules.

- **Starts** use ticket 13's strict 150 m rule, judged on all of a vehicle's rows across the union. That is what cuts Sep 2025–Jan 2026 rejections from 334 to 3 and rejects all 17 positioning runs.
- **Lines** use ticket 18's five steps. The import runs all five, geometry included, since it has no live deadline to meet.
- **The first-stop passage is now derivable.** `ring_history` trips begin already past their first stop, but with the union 97–100% of trips have a poll within 150 m of their first stop before departing, and the vehicle's rows before the trip's hold the departed passage ([What is a trip's stop passage at its first stop?](26-first-stop-passage.md)).
- **Days with no known timetable get no trips**, their observations imported all the same: every holiday, 2026-07-01..07-12 and 2026-09-14 onward, both `unknown` temporary schedules, and the out-of-semester days with no entry, 2025-09-25..09-28 and 2026-01-18.

### Re-running

Re-runnable and incremental, keyed on `legacy_id`, so a re-run only appends and never duplicates. It keeps importing while the legacy logger keeps running, and stops at the instant the new logger's own record begins — for any moment the new logger covers, its observations win, so the two never write the same period. The wider cutover plan is [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md).

### Terminology

**Coverage** was renamed to **blind spot** while resolving this, and the departure status `uncovered` to `blind`. `CONTEXT.md` gains **Fix**, **Observation** and **Blind spot**; tickets 05, 06, 10, 13 and 18 were updated in place.

### What it does not settle

Ticket 18 left open whether a geometrically undecided start may open a sequencing trip, and said it only matters if this ticket sees the same cascade. It is a measurement against a rule rather than a question about getting data into the schema, and it is cheap to run once the import exists: [Can a geometrically undecided start open a sequencing trip?](19-undecided-start-sequencing.md).
