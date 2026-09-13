# Ghost-bus frequency: how common, whole days or scattered?

Ticket: `issues/02-ghost-bus-frequency.md`. Data: legacy `ring_history` + `ring_archive` (extract taken 2026-09-13 ~17:00 local), `docs/ring-data/` schedules and calendar.

All scripts and their saved outputs are in `research/ghost-bus-frequency/`. Paths below are relative to that folder.

- `extract.sh` pulls three local extracts through `q.sh`, a read-only psql wrapper (`default_transaction_read_only=on`): `extract-trips.sql` (one row per trip), `extract-minutes.sql` (rows per minute) and `extract-holes.sql` (polling holes over 3 min). The `data/` folder is not committed.
- `common.py` holds the schedule, holiday and service-day rules.
- `explore.py` produces `explore.txt`: start offsets, off-schedule days, silence gaps.
- `analyze.py` produces `results.txt`, the main numbers. `vehicles.py` produces `vehicles.txt`.
- `route-check.sql` produces `route-check.txt`. `gap-boundaries.sql` produces `gap-boundaries.txt`.

## Answer in brief

- **Ghost buses are common: about 3 in 10 departures.** This covers non-holiday service days on which the logger recorded something. Mor's 00:30 departure and the logger-down periods are excluded. **30.8%** of departures have no logged trip: 2,852 of 9,261. Counting the ambiguous weekend zero-row days as ghost buses gives **33.0%**.
- **They come in two patterns.** Neither is random scatter.
  - Single-vehicle lines (Kahverengi, Lacivert, Mor, gray) are mostly all-or-nothing per day.
  - Sarı-Kırmızı loses **every other departure**, which is one vehicle of its two-vehicle rotation.
  - Both patterns point to one vehicle's tracker being dead for a shift or a whole day.
- **Logger downtime is separable and concentrated.** The big stretch is 2026-01-18..2026-02-07, followed by a restart week to 02-15. There is also a clean 7-day blank on 2026-07-06..12.
- **Losing tracking mid-trip is rare:** 1.3% to 3.8% of tracked departures.
- **Mor 00:30 is essentially never logged:** 1 of 193 nights. This needs a decision (see the end).

## Matching heuristic

A departure D of line L counts as **tracked** when some trip of L on the same service day meets all of these:
- it starts in **[D−9 min, D+7 min)**;
- it is still logged at D+2 min;
- it is not a trip that starts and ends at ODTU Garaj.

Both tables count. Service days run 06:00 to 06:00 local.

Why this window (`explore.txt`, first section):
- History trips start at D+0..2 min. For Sarı-Kırmızı, 3,496 of 3,795 start in the +0 and +1 minute bins, with a thin tail to +7.
- The logs open a garage-to-first-stop fragment at **exactly D−8 min** (1,526 Sarı-Kırmızı archive trips in the −8 bin). These fragments mostly land in `ring_archive`.
- At the tightest headway (20 min), the window can't reach the next departure's D−8 fragment, which sits at D+12.

Sanity check: only **92 of 6,628** trips of 10 min or longer were left unassigned (`results.txt` "heuristic check"). 63 of them are Sarı-Kırmızı trips starting 7 min or more late. The heuristic moves the Sarı-Kırmızı rate by at most about 1.2 points.

Expected departures come from `lines.json`, using the weekend flag, or `temporary-schedule.json` for 2026-07-13..09-13. Holidays are excluded as whole days: every date in `holidays.md`, arife days included, plus the 2026-05-23..31 bridge. That removes 699 departures. The range is 2025-09-26..2026-09-12; the first and last days are partial and dropped.

The line comes from the color (gray split at 19:05). One exception: on temporary-schedule weekends, Sarı-Kırmızı- and Mor-colored trips are treated as gray. See "Off-schedule running" below for why.

## 1. Share of departures with no logged trip (`results.txt` §1, §1b)

| set | scheduled | untracked | share |
|---|---|---|---|
| A. all non-holiday | 10,852 | 4,427 | 40.8% |
| Mor 00:30 alone | 193 | 192 | 99.5% |
| B. A without Mor 00:30 | 10,659 | 4,235 | 39.7% |
| C. B without multi-line zero-row runs and global outages | 9,569 | 3,160 | 33.0% |
| **D. C without weekend zero-row days** (used below) | 9,261 | 2,852 | **30.8%** |
| E. D without the 2026-02-08..15 restart week | 9,084 | 2,684 | 29.5% |

Untracked departures in B, by kind:
- 25.4% fall on multi-line zero-row runs or global outages.
- 7.3% fall on weekend zero-row days.
- 24.8% are on days the line was absent all day while other lines were logged.
- 42.6% are on days the line was logged but this departure was missing.

**By line (set D):**

| line | Sarı-Kırmızı | Kahverengi | Lacivert | Mor | Gri Sabah | Gri Akşam |
|---|---|---|---|---|---|---|
| untracked | 25.1% | 38.6% | 35.3% | 37.8% | 40.5% | 40.5% |

- Counting weekend zero-row days (set C), both gray lines rise to 55.0%.
- Temporary schedule: Sarı-Kırmızı 25.8%, Mor 29.5%, Gri Gündüz 31.9%, Gri Gece 44.4%.

**By hour:**
- 09–16: 22–31%.
- 17: 35%. Sarı-Kırmızı 17:05 is 31% and 17:35 is 38%, the worst Sarı-Kırmızı departures.
- 18–23: 36–41%.
- 08 (Gri Sabah 08:30): 46%.
- The worst single departures are Gri Sabah 08:30 and Gri Akşam 23:30, at 50.9% each.

**By weekday:** Mon 27.3%, Tue 27.5%, Wed 30.4%, Thu 31.4%, Fri 31.8%, Sat 42.7%, Sun 37.6%.

**By month:**

| 2025-09* | 10 | 11 | 12 | 2026-01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 | 09* |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 52.8% | 24.0% | 31.6% | 31.5% | 49.5% | 39.7% | 31.5% | 23.0% | 26.3% | 23.2% | 42.9% | 25.1% | 33.3% |

\* partial month.

**By period:**
- Fall semester: 32.6%.
- Spring semester: 24.6%.
- Summer before the temporary schedule (06-20..07-12): 43.7%.
- Temporary schedule: 27.6%.
- Semester break: only 177 departures remain after exclusions, 94.9% untracked.

## 2. Clustering: whole days and whole vehicles, not scatter (`results.txt` §2, `vehicles.txt`)

**Line-days by share tracked (set D):**

| line | line-days | 0% (line absent) | under 50% | 50 to under 80% | 80 to under 100% | 100% |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | 215 | 2 | 25 | 79 | 85 | 24 |
| Kahverengi | 171 | 59 | 4 | 6 | 6 | 96 |
| Lacivert | 171 | 50 | 7 | 5 | 15 | 94 |
| Mor | 215 | 58 | 11 | 24 | 23 | 99 |
| Gri Sabah | 65 | 5 | 22 | 5 | 22 | 11 |
| Gri Akşam | 65 | 18 | 6 | 8 | 7 | 26 |

- The evening single-vehicle lines are all-or-nothing.
- Sarı-Kırmızı almost always runs, but a median of **5 of its 26** departures are untracked.
- 36.8% of untracked departures fall on days the line was absent all day.

**Sarı-Kırmızı alternates vehicles.** Tracked departures i and i+1 share a plate 0.9% of the time. Departures i and i+2 share a plate 47.8% of the time (i+3: 2.2%). Given departure i is untracked:

| next untracked departure | i+1 | i+2 | i+3 |
|---|---|---|---|
| probability | 31.5% | **55.8%** | 35.2% |

The base rate is 25.0%. A dead Sarı-Kırmızı tracker therefore shows up as every other departure missing.

**Mor and Gri Sabah are one vehicle per evening or day.** Consecutive departures share a plate 96% (Mor) and 94% (Gri Sabah) of the time. Once one departure is untracked, the next is untracked 64.7% (Mor) and 71.3% (Gri Sabah) of the time.

**Shifts chain across lines.**
- A plate's day (tracked weekdays) runs as follows:
  - Sarı-Kırmızı only: 59.9%.
  - Sarı-Kırmızı then Lacivert: 10.7%.
  - Sarı-Kırmızı then Mor: 8.1%.
  - Sarı-Kırmızı, Kahverengi, then Mor: 6.4%.
  - Sarı-Kırmızı then Kahverengi: 6.0%.
- Line absences on the same weekday are correlated. P(Mor absent | Kahverengi absent) is 55.9% against a 28.1% base, and P(Lacivert absent | Kahverengi absent) is 39.0% against 29.2%.
- Weekdays by number of evening lines absent: none 77, one 43, two 39, all three 12.

**Absences don't last long.** Whole-day absences come in runs of 1–5 days, mostly 1–2:
- Kahverengi: runs of {1: 21, 2: 10, 3: 3, 4: 2}.
- Mor: runs of {1: 18, 2: 13, 3: 2, 5: 1}.

## 3. Logger downtime versus ghost buses (`results.txt` §1 and §3, `gap-boundaries.txt`, `explore.txt`)

Zero-row non-holiday service days group into runs.

**Runs that include weekdays** (every line silent), which I treat as downtime or no service:

1. **2026-01-18 (Sun) .. 2026-02-07 (Sat)**, 21 days. **This is logger downtime.** The evidence:
   - The last row before the gap is 2026-01-17 23:33:02, only 2.5 minutes into the 23:30 Gri Akşam trip (06 DN 6789).
   - Rows resume 2026-02-08 18:47:00, mid-trip at Doğu Yurtlar, with 704 rows in 12 minutes (about 1 row per second).
   - Row ids are consecutive across the gap (515112 → 515113).
   - Poll cadence changed: 8.7–8.9 s/row in 2025-W45..2026-W03, then about 19–20 s/row from 2026-W08.
   - On 02-08 there is a hand-made-looking trip id, `EkOAeeg9XsecE7uqItest`.
   - The following week (02-08..02-15) is sparse and fragmented. 02-09 and 02-10 are empty, 02-11 and 02-13 have Mor only, and 02-14..15 have gray only.
   - So the logger was stopped, then redeployed and tested. The ticket's "01-19 to 02-15" is really an empty stretch from 01-18 to 02-08 18:47, followed by a shaky restart week.
   - Whether buses ran during the semester break can't be told from these logs.
2. **2026-02-09..10**: part of the same restart.
3. **2026-07-06 (Mon) .. 07-12 (Sun)**, between the Spring semester end and summer school. The edges are clean:
   - The last trip ends normally at ODTU Garaj at 00:14 on 07-06.
   - Rows resume 07-13 at 08:52:02, the normal D−8 fragment of the first temporary-schedule departure.
   - Ids are consecutive, and the cadence is unchanged (W27 19.8 s, W29 18.6 s).
   - This is the signature of an empty feed (no service, or every tracker off), not a logger crash.

**Weekend-only zero-row days (20):** 2025-11-23, 12-21, 12-28; 2026-02-28..03-01, 03-14..15, 03-28..29, 04-12, 05-02..03, 05-09, 06-07, 06-14, 06-20..21, 07-18, 08-09, 08-16, 09-06.
- On these days only the one gray vehicle is scheduled, so a dead tracker and a dead logger look identical.
- Friday and Monday on either side were logged normally, which leans toward ghost buses. This can't be proven.

**Within a day there are no signs of logger crashes.**
- Only 6 global outages exist (every vehicle vanishes in the same minute and at least 2 reappear together): 2–4 minutes around 19:55 on four October 2025 days, plus 2026-06-15 17:14–17:27.
- 31 of 171 weekdays have a stretch of 60 minutes or more with zero rows during 09:00–18:15, but none of them starts as a simultaneous cutoff.
- In set D, 1,316 untracked departures had no rows from any line during [D−8, D+duration]. Most are Mor (425), Gri Sabah (251) and Sarı-Kırmızı (232). When a single vehicle is on duty, this is exactly what a ghost bus looks like, so the logs can't separate these cases further.

## 4. Losing tracking mid-trip (`results.txt` §4)

Base: 6,409 tracked departures in set D. Coverage is the vehicle's last row after D divided by the scheduled duration. The 5% quantile is 0.71 and the median 0.99.

- **Stops before 60% of the scheduled duration: 160 (2.5%).**
  - In 67 of these, the same plate is logged again later that day: the tracker came back.
  - 27 are temporary-schedule weekend gray trips ending at ODTU A1 Kapısı. These look like trip-cutting artifacts (they were colored Mor, whose last stop is A1), not real losses.
- **Polling holes of 3 minutes or more:**
  - Parked at the same stop: 327 mid-trip and 285 at the end. This matches upstream's 300 s reporting when stationary, so it is not a loss.
  - The vehicle moved during the hole: 27.
  - Gap of more than 3 minutes between trip ids of the same vehicle: 59.
  - Departures with a moving hole or a trip-id gap: 83 (1.3%).
- **Union of the two measures: 242 (3.8%) at most.**
  - By line: Sarı-Kırmızı 4.5%, Kahverengi 0.3%, Lacivert 2.0%, Mor 1.5%, Gri Sabah 5.1%, Gri Akşam 12.8%. Gri Akşam is inflated by the artifact above.
- This **confirms the map Note** that mid-trip loss is rare.

## 5. Which vehicle is the ghost? (`results.txt` §5, `vehicles.txt`)

**There is a clear day-level signal.** Fewer plates logged means more ghost buses. Mean untracked departures (out of 43) on default weekdays:

| plates logged | 3 | 4 | 5 | 6 |
|---|---|---|---|---|
| weekdays | 18 | 50 | 63 | 24 |
| mean untracked | 23.2 | 13.6 | 10.9 | 5.5 |

**Naming the vehicle is weak.**
- A "regular" plate is one logged on at least 50% of weekdays within ±14 days.
- A regular plate is absent all day on 81.0% of weekdays with 4 or more untracked departures, but also on 47.6–61.5% of weekdays with 0–3.
- Rosters rotate. An evening line keeps the previous tracked day's plate only 26% of the time (Kahverengi), 32% (Lacivert) and 33% (Mor).
- On whole-day line absences, the line's recent plate (from the nearest tracked day within 7 days) was:

| recent plate on the absent day | Kahverengi | Lacivert | Mor |
|---|---|---|---|
| absent all day | 33 of 58 | 17 of 47 | 19 of 45 |
| logged earlier or later that day, but not during the line's hours | 20 | 19 | 24 |
| driving another line during those hours | 5 | 11 | 2 |

The middle row is consistent with a tracker dying mid-shift, or with a roster change.

**Fleet presence** (`vehicles.txt` plate × month table):
- Every one of the 12 plates appears, but only 7–11 per month and about 5 per weekday.
- Several plates vanish for months: 06 GE 5354 had 23 days in Oct 2025 and none in Mar–May 2026; 06 GE 5351 had none in Dec–Feb.
- Some are rare all year: 06 GE 5355 (13 days), 06 LKY 29 (3 days). 06 FZ 6305 first appears 2026-02-12.
- The logs can't tell a spare vehicle from a vehicle with a chronically dead tracker.

## 6. Off-schedule running (`results.txt` §6, `route-check.txt`)

**Weekend days on which Sarı-Kırmızı or Mor "ran".**
- **No such day exists on the default schedule.** No Sarı-Kırmızı, Mor, Kahverengi or Lacivert trip was logged on any default-schedule weekend.
- On **14 temporary-schedule weekend days**, trips colored Sarı/Kırmızı and Mor were logged: 2026-07-19 (Sun), 07-25 (Sat), 07-26 (Sun), 08-01 (Sat), 08-02 (Sun), 08-08 (Sat), 08-15 (Sat), 08-22 (Sat), 08-23 (Sun), 08-29 (Sat), 08-30 (Sun, holiday), 09-05 (Sat), 09-12 (Sat), 09-13 (Sun).
- These are **gray departures colored Sarı-Kırmızı/Mor by upstream**, not those lines running on weekends:
  - They start exactly on Gri Gündüz times (08:30, 10:30 … 18:30, all with D−8 fragments) and Gri Gece times (20:30, 22:30, 23:30).
  - They report gray-route stops. The Sarı-Kırmızı-colored ones report ODTU A1 Kapısı in 49% of trips and skip Makina, Endüstri, Yuva and Mimarlık, like default-weekend Gri Sabah. Weekday Sarı-Kırmızı never reports A1. The Mor-colored ones report ODTU A2 Kapısı (89%), Garajlar and BOTE, like Gri Akşam.
  - **Zero `#737373` trips** exist anywhere in the temporary-schedule period.
  - One plate drives per day.

**The one weekday with gray service** is 2026-04-23 (Thu), Ulusal Egemenlik ve Çocuk Bayramı, a holiday. Gri Sabah has 19 trip ids and Gri Akşam 10, driven by 06 DF 8063 and 06 GE 5351.

## Facts that bear on open decisions (left open)

- **Ghost-bus predictor (06) and map UX (07):**
  - Ghost buses affect about 30% of departures. That makes them routine, not an edge case.
  - The structure is predictable: evening and weekend lines go missing for whole days, and Sarı-Kırmızı loses alternate departures. A missing departure early in a shift raises the odds for the same vehicle's next ones (P(i+2 | i) is 56% for Sarı-Kırmızı; P(i+1 | i) is 65–71% for Mor and Gri Sabah).
- **Legacy import (08):**
  - Flag or exclude 2026-01-18..02-15 (downtime plus a shaky restart) and 2026-07-06..12 (blank).
  - Expect D−8 garage fragments, and real trips in `ring_archive`.
  - Naively counting trip ids overstates coverage. Sarı-Kırmızı has a median of 25 trip ids per logged weekday but only 21 tracked departures (`vehicles.txt`). This likely explains the earlier "24 of 26" look.
- **Schedule file / matching (04, 01):**
  - During the temporary schedule, color does not identify gray lines; the schedule has to.
  - Every departure's recording begins at exactly D−8 min (at hh:mm:02). The data can't say whether the upstream feed or the legacy logger drives this.

## Contradictions with the map's Notes, and open questions

- "Departures are never cancelled": **Mor 00:30 was logged on 1 of 193 non-holiday nights** (2025-12-04). Mor logging normally ends at 00:10–00:20. Either that departure doesn't run, or it is always a ghost bus.
- Suggested questions for the map:
  - Does Mor 00:30 run?
  - Was there service during 2026-01-18..02-07 and 2026-07-06..12, and does the default schedule really apply on such break days?
  - Do vehicles enter the upstream feed at a fixed D−8 min (which matters for the new logger)?
  - Are the rarely seen plates spares, or vehicles with dead trackers?
  - How should a live map tell "single-vehicle line has no service today" from "ghost bus all day" before the first departure?

## Confidence and caveats

- **High confidence:** the overall rate range (29.5–33.0%), the clustering patterns, and the Jan–Feb downtime.
- **Medium confidence:** the Jul 6–12 interpretation, weekend zero-row days (ghost buses or downtime), and naming the ghost vehicle.
- The window heuristic can misjudge departures that start 7 minutes or more late, which moves Sarı-Kırmızı by at most about 1 point.
- All departures are assumed to be driven, as the ticket instructs. If some were in fact not driven (Mor 00:30, break days), the ghost rate is overstated.
- Holidays are excluded wholesale, arife days included.
