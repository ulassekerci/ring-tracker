# How reliably can a logged trip be matched to its departure?

Ticket: `issues/01-trip-departure-matching.md`. Data sources:
- Legacy `ring_history` and `ring_archive` rows polled before 2026-09-13 00:00 local. The extract was taken 2026-09-13.
- `docs/ring-data/`: `lines.json` (default schedule), `calendar/temporary-schedule.json`, `calendar/holidays.md`, `stops.json`, the section geojson and the polygons.

Scripts and saved outputs are in `research/trip-departure-matching/`, and paths below are relative to that folder. `§n` means section n of `out/04_match.txt`.

- `psql.py` is a read-only psql wrapper (`default_transaction_read_only=on`). The connection string is read from `.env` and never stored.
- `01_extract.py` runs one `\copy` per table into a local extract. The extract (~120 MB) is not committed.
- `02_trips.py` builds one summary per `trip_id`:
  - when the vehicle left and returned to each line's first stop;
  - distance from that stop;
  - the share of route rows off each section geometry;
  - rows inside the garage polygon and rows off campus.
- `common.py` holds the service day (06:00 to 06:00 local), the holidays, and the default and temporary departures.
- Each analysis script writes one output file:
  - `03_explore.py` → `out/03_explore.txt`
  - `04_match.py` → `out/04_match.txt`
  - `05_segmentation_by_month.py` → `out/05_segmentation_by_month.txt`
  - `06_color_key.py` → `out/06_color_key.txt`
  - `07_verify_ghost_bus_facts.py` → `out/07_verify_ghost_bus_facts.txt`

Holidays are excluded as whole days: every date in `holidays.md` inside the logged range, arife days and the 2026-05-23..31 bridge included (`common.py`).

## Answer in brief

- **Yes, a logged trip can be matched to one departure, but not by legacy `trip_id`s.**
  - First detect when the vehicle leaves its line's first stop. Then align those start times one-to-one with the day's departures of that line.
  - Default schedule: **21 of 5,590** trips that drove a line stay unmatched (**0.38%**; history only: 16 of 5,445, 0.29%).
  - Temporary schedule: **0 of 774**.
  - No trip ever falls inside the window of two departures, and no departure gets two trips (§4, §5).
- **Trips leave late, almost never early.**
  - Per line, the median start is +1.0 to +1.4 min after the departure and p99 is at most +7.1 min (§3).
  - 92.3% of trips start within [0, 2) min (`out/07…` §1).
- **Where matching breaks:**
  - 16 Sarı-Kırmızı trips left at 16:58–17:02 against the 17:05 departure, all between 2025-11 and 2026-01.
  - 2 trips left exactly halfway between two departures.
  - 1 restart-week archive trip.
  - Line changes, overlapping Sarı-Kırmızı trips, the Sarı→Kırmızı switch and back-to-back trips cause **no** failures once starts are detected at the first stop.
- **The user is right about gray in every observed case.**
  - 0 of 499 consecutive gray trip pairs overlap in time.
  - Worst regular-service slack between arrival and the next gray departure: **6.1 min**. This was the last Gri Ring Sabah against the first Gri Ring Akşam on 2025-11-15.
  - Worst case of any kind: **1.4 min**, an irregular trip with garage stops on 2026-07-05.
  - Time alone separates the two gray lines. **But during the temporary schedule no gray trip carries `#737373`**: upstream colors them Sarı/Kırmızı or Mor.
- **Legacy `trip_id`s never merge two departures, never mix vehicles or colors, and almost never split a trip. They still don't line up 1:1 with departures:**
  - 2,024 approach fragments start at exactly departure − 8 min.
  - The terminal wait is added to the previous `trip_id`.
  - The cutting behaviour changed during the year.
  - 194 archive `trip_id`s are real trips that drove a line, and 189 of them match a departure.

## 1. Start offsets per line

**Start** is the first poll more than 150 m from the line's first stop after the last poll within 150 m. When the first poll is already 150–350 m out, it is that first poll. The first stop is `a2Metro` for Sarı-Kırmızı and gray, `a1Kapisi` for Kahverengi and Mor, and `doguYurtlar` for Lacivert.

The legacy logger opens a `trip_id` just as the vehicle pulls away, and first polls land 100–350 m out (`02_trips.py`, `04_match.py` header). The start therefore lags the actual pull-out by roughly 20–40 s.

Offset = start − nearest departure of the line, in minutes. History trips that drove (§3):

| line | schedule | n | min | p1 | p50 | p95 | p99 | max | share in [−3, +5] |
|---|---|---|---|---|---|---|---|---|---|
| Sarı-Kırmızı | default | 3,191 | −10.0 | +0.1 | +1.0 | +2.3 | +5.0 | +12.0 | 98.56% |
| Kahverengi | default | 626 | +0.1 | +0.3 | +1.1 | +2.2 | +4.4 | +8.8 | 99.68% |
| Lacivert | default | 546 | −2.1 | +0.4 | +1.2 | +3.1 | +7.1 | +10.6 | 97.44% |
| Mor | default | 611 | +0.2 | +0.3 | +1.0 | +1.9 | +3.3 | +8.2 | 99.84% |
| gray (both) | default | 471 | +0.3 | +0.5 | +1.4 | +3.1 | +4.5 | +7.2 | 99.58% |
| Sarı-Kırmızı | temporary | 530 | −0.4 | +0.1 | +1.1 | +3.0 | +4.7 | +5.7 | 99.43% |
| Mor | temporary | 154 | −0.2 | +0.3 | +1.1 | +2.3 | +5.4 | +7.7 | 98.70% |
| gray (colored SK/Mor) | temporary | 41 | +0.7 | +0.7 | +1.3 | +2.4 | +3.5 | +3.5 | 100% |

**Tolerance windows.** The shortest gap between departures is 20 min for Sarı-Kırmızı and Kahverengi (30 min for Sarı-Kırmızı in the temporary schedule), 30 min for Lacivert, 40 min for Mor (60 min temporary) and 60 min for gray. The chosen windows are:

| line | window (min) |
|---|---|
| Sarı-Kırmızı, Kahverengi | [−3, +10] |
| Lacivert, Mor | [−3, +15] |
| gray | [−3, +20] |

- Each window is narrower than the line's shortest gap, so no trip is ever inside two windows (§4, §5).
- Sensitivity (§5), unmatched default-schedule trips:

| windows | unmatched | assignments that change vs chosen |
|---|---|---|
| [−2, +5] | 76 (1.36%) | 55 |
| [−3, +8] | 31 (0.55%) | 10 |
| chosen | 21 (0.38%) | – |
| [−5, gap − 5] | 11 (0.20%) | 10 |

- In the temporary schedule, every window from [−3, +8] up matches all 774 trips.

## 2. Where matching breaks

**All 21 unmatched default-schedule trips** (§4, "every unmatched trip that drove", with the neighbouring departures):
- **16 Sarı-Kırmızı trips leaving at 16:58–17:02, between 2025-11-24 and 2026-01-09, against the 17:05 departure.**
  - On 10 of those days, no other trip drove 17:05, so it looks like the 17:05 departure left 3–7 min early.
  - On 6 days, another trip left at 17:05:46–17:06:12, so the ~17:00 trip looks like an extra run.
  - Two related cases: 2025-10-16, 16:52 (+12 on 16:40, which had no other trip), and 2025-12-17, 17:30:56 (−4.1 on 17:35).
- **2 trips exactly halfway between departures:** 2026-03-24 13:30:02 and 2026-06-09 15:30:02. Neither neighbouring departure had another trip, so these can't be assigned by time.
- **1 Mor archive trip, 2026-02-11 23:31:57.** It falls in the logger's restart week (2026-02-08..15, see §6).

**Candidate causes from the ticket:**
- **Trips starting between departures:** only the cases above. Starts are tightly clustered, so the window almost never matters.
- **Vehicles changing lines during a day:** no failures.
  - 277 of 1,029 vehicle-days serve more than one line, and 0 of the 351 first trips after a line change are unmatched (§10).
  - A legacy `trip_id` never spans two colors or two plates (`out/03_explore.txt`: multi-plate 0, multi-family 0).
  - The drive between terminals is included in the new line's `trip_id`. Measuring the start at the new line's first stop absorbs it.
- **Sarı→Kırmızı section switch:** harmless.
  - It never splits a `trip_id`.
  - Among matched history trips, the color pattern between start and arrival is: yellow→red 3,148, yellow only 20, red only 6, yellow→red→yellow 1 (§9).
  - Matching on the Sarı-Kırmızı color family ignores the switch, including the 26 trips that never change color.
- **Upstream `clr`/`key` naming the wrong section:**
  - The color name inside `state` agrees with `clr` on all 939,740 rows (`out/06_color_key.txt`).
  - The real problem is color against line. On temporary-schedule weekends, 86 Sarı/Kırmızı-colored and 30 Mor-colored non-holiday trips are gray departures (§1).
    - Route geometry confirms it (§1b). The median share of route rows off the gray-day geometry is 0.000 for both. The Sarı/Kırmızı-colored trips are 0.042 off the Sarı-Kırmızı geometry, and the Mor-colored trips after 19:00 are 0.135 off the Mor geometry.
    - Their start times sit on Gri Gündüz and Gri Gece times, and on those days no other line runs.
    - The rule handles this by using color only when that color's line has departures that day, and otherwise the running line whose geometry fits best.
  - Geometry alone is weak for a few pairs (§1b):
    - Lacivert's route lies inside the Sarı-Kırmızı and Mor geometries (median off-share 0.000).
    - Gri Ring Akşam trips lie inside the gray-day geometry.
    - Gri Ring Sabah trips are only about 3.4% off the gray-night geometry.
- **Sarı-Kırmızı overlap:**
  - Up to 3 Sarı-Kırmızı trips are in progress at once. On 125 default weekdays the maximum is 2, and on 28 it is 3 (§9).
  - Starts stay 20 min apart, so overlap doesn't affect start-time matching.
  - A nearest-departure rule without the one-to-one constraint would let 2 trips claim the same Sarı-Kırmızı departure 6 times (§6).
- **Back-to-back trips by the same vehicle:** no failures once starts are detected at the first stop.
  - The previous `trip_id` often ends at the moment the next one begins (§8).
  - Its last polls are the terminal wait, not the arrival.
- **Archive fragments:** 2,368 archive fragments never get 1,500 m from the first stop.
  - **2,024 of them (85.5%) open at exactly departure − 8 min** (`out/07…` §1).
  - A naive match on `trip_id` start time would assign them to departures. The driven-trip filter drops them: a trip counts only if it began at the first stop and got at least 60% of the line's farthest-stop distance away.

## 3. Legacy `trip_id` segmentation vs departures

**What holds:**
- No `trip_id` mixes vehicles or line colors (`out/03_explore.txt`).
- No matched `trip_id` contains two departures, meaning two returns to the first stop.
- No departure has more than one driven `trip_id` inside its window (§8).

**What doesn't hold.** Classes by table (§2):

| schedule | table | full | drove, no return | starts away from first stop | fragment |
|---|---|---|---|---|---|
| default | history | 5,353 | 92 | 6 | 0 |
| default | archive | 40 | 105 | 293 | 1,892 |
| temporary | history | 715 | 10 | 0 | 0 |
| temporary | archive | 5 | 44 | 10 | 479 |

- **Approach and wait fragments.**
  - The logs open a new `trip_id` at departure − 8 min: a garage-to-first-stop drive plus the wait. All 2,024 are in `ring_archive`.
  - In the default schedule, 1,831 matched history trips are preceded by one (§8).
- **The terminal wait belongs to the previous `trip_id`.**
  - For 2,627 matched default-schedule history trips, the same vehicle's previous `trip_id` ends exactly as this one begins (§8).
  - A `trip_id`'s last poll is therefore not its arrival. Arrival has to be detected as the first poll back within 300 m of the first stop (200 m for `doguYurtlar`).
  - Using the last poll instead makes 3 of 454 default gray trips look like they overrun the next departure, by up to 2.1 min (§7, "same slack but using the trip_id's last poll").
- **Cutting changed during the year.** For Sarı-Kırmızı history trips (`out/05_segmentation_by_month.txt`):
  - A same-vehicle `trip_id` followed within 60 s in 283 of 452 trips in 2025-10, but only 0–16 per month in 2025-11..2026-01.
  - Approach fragments right before a trip first appear in 2026-02: 139 of 210 trips, and 338 of 468 in 2026-06.
- **Splits are rare.**
  - 9 trips drove, never came back, and were followed within 10 min by a `trip_id` of the same vehicle and line starting mid-route (§8).
  - 92 history trips in the default schedule drove but never came back (1.7%).
- **Real trips sit in `ring_archive`.**
  - 145 default and 49 temporary archive `trip_id`s drove a line; 140 and 49 of them match a departure (§4).
  - They include 28 of the temporary-weekend gray trips.

## 4. Gray: does every trip finish before the next gray departure?

**Proven for every tracked trip in the logs; no counterexample exists** (§7).

- **Slack = next gray departure − arrival** (or last poll when no arrival was seen), over all matched gray trips that have a later gray departure the same service day.
  - Gri Ring Sabah and Gri Ring Akşam departures are pooled, so the 18:30 Sabah trip is measured against 19:30 Akşam.

| period | n | arrival seen | min | p1 | p5 | p50 | negative |
|---|---|---|---|---|---|---|---|
| default | 454 | 437 | **6.1** | 9.6 | 13.3 | 20.5 | **0** |
| default, last Sabah (18:30) → first Akşam (19:30) | 29 | – | **6.1** | 6.1 | 12.6 | 18.3 | 0 |
| 2026-07-04/05 (temporary gray times, before 07-13) | 13 | 7 | **1.4** | – | – | 27.2 | 0 |
| temporary | 62 | 41 | 39.6 | 39.6 | 41.2 | 84.3 | 0 |

- **Worst cases (§7, "15 smallest slacks"):**
  - 1.4 min: archive `j22Yjv7NIc560ixEJLNX7`, 2026-07-05, the 22:30 departure. It left 22:30:41 and was back 23:28:37, against the next departure at 23:30. This trip is irregular: 29 rows in the garage, 3 off campus, a farthest point 3.4 km out (normal is 2.9 km), and 57.9 min long.
  - 6.1 min: history `V31705nciYm8ptvtLsLkb`, 2025-11-15, 18:30 Sabah. It left 18:33:22 and was back 19:23:55, against 19:30 Akşam.
  - 7.1 min: 2025-09-28, 19:30 Akşam, back 20:22:52 against 20:30.
  - 7.5 min: 2026-04-18, 17:30 Sabah, back 18:22:31 against 18:30.
  - 9.6 min: 2025-11-15 17:30 and 12:30 Sabah.
- **Duration from start to arrival** (default schedule):
  - Gri Ring Sabah: p50 38.8 min, p99 49.4, max 50.5.
  - Gri Ring Akşam: p50 36.2 min, max 51.4.
  - Gray trips never leave early: the minimum offset is +0.3 min (§1).
- **No overlap at all:**
  - 0 of 499 consecutive matched pairs overlap (the later trip never leaves before the earlier one is back).
  - 0 overlaps among all gray trips that drove, archive and unmatched included.
- **What this implies.** A gray vehicle belongs to the latest gray departure at or before now + 3 min. The Sabah/Akşam split follows from which line that departure is on.
- **The implication doesn't carry into the temporary schedule.** There, gray trips come in Sarı/Kırmızı or Mor colors, and `#737373` never appears. The last `#737373` trip was on 2026-07-05 (`out/07…` §2). Identifying a gray trip there needs the schedule (only gray lines run on weekends), not the color.
- **Caveats:**
  - Only tracked departures count: 491 of 848 default gray departures got a trip (§4).
  - 17 of 454 default trips never showed an arrival; their last poll stands in.
  - Holidays are excluded, including the one weekday with gray service, 2026-04-23.

## 5. Proposed matching rule and its failure rate

Rule:
1. **Service day** = local date of (time − 6 h). Skip holidays.
2. **Departures:** use `temporary-schedule.json` inside its date range, otherwise `lines.json`.
   - Apply the weekend flag in both: weekend lines run Sat–Sun only, the others Mon–Fri only.
   - The temporary period needs no exception (`out/03_explore.txt` weekday table). Its weekend Sarı-Kırmızı- and Mor-colored trips are gray departures (§2).
3. **Line group:** the color family (Sarı and Kırmızı together; both grays together).
   - If that group has no departures that day, use the running group whose section geometry the trip fits best. This only ever happened on temporary-schedule weekends.
4. **A trip counts** once the vehicle begins at the line's first stop (a poll within 150 m before its farthest point, or a first poll within 350 m) and gets at least 60% of the line's farthest-stop distance away.
   - Its start is when it leaves the 150 m radius. Its arrival is the first poll back within 300 m (200 m at `doguYurtlar`).
5. **Matching:** per service day and line group, align starts and departures one-to-one, preserving order.
   - Maximize the number of pairs within the windows of §1, then minimize the sum of absolute offsets.
   - For gray, the matched departure's line gives Sabah or Akşam.

Measured failure (§4, §5):

| | default schedule | temporary schedule |
|---|---|---|
| trips that drove, unmatched | 21 / 5,590 (0.38%) | 0 / 774 |
| history only | 16 / 5,445 (0.29%) | 0 / 725 |
| trips inside two windows | 0 | 0 |
| departures with two trips | 0 (by construction; 6 with nearest-only) | 0 |
| assignments that change with the widest windows | 10 (0.18%) | 0 |

- Unmatched is the only failure the logs can reveal. Wrong assignments inside a window can't be seen; the window-sensitivity count is the best bound available.
- Matching works the same in the temporary schedule, provided gray is recognised by schedule rather than color.

## 6. Checks of the ghost-bus research's facts (`out/07_verify_ghost_bus_facts.txt`)

1. **Fragments at departure − 8 min: confirmed.**
   - 2,024 of 2,368 fragments (85.5%), all in archive.
   - Real trips: 92.3% start in [0, 2) min and 6.2% in [2, 8), with a handful out to +10.
2. **No `#737373` all summer: confirmed for the temporary schedule.**
   - The last `#737373` trips were on 2026-07-04/05. Those two days are before the temporary start date, yet gray already ran on temporary-schedule times (§12).
   - 12 non-holiday temporary-schedule weekend days carry only Sarı/Kırmızı- and Mor-colored trips. The research counts 14 by adding the 08-30 holiday and 09-13, which is past this extract's cutoff.
3. **Downtime: confirmed.**
   - No rows on service days 2026-01-18..02-07.
   - 2026-02-08 and 02-11..15 have archive rows only, with the poll gap changed from a median of 11 s to 1 s, then 15–31 s. A trip id is `EkOAeeg9XsecE7uqItest`. History resumes 02-16.
   - 2026-07-06..12 has no rows, with clean edges: last poll 07-06 00:14:04, first poll 07-13 08:52:02, which is the departure − 8 fragment for 09:00.
4. **Mor 00:30: confirmed.**
   - 1 trip left `a1Kapisi` at 00:30:47, on service day 2025-12-03 (calendar date 12-04).
   - Mor logging usually ends in the 00:00–00:29 bucket (111 of 169 nights).
   - Matching across midnight via the service day therefore has only one real test case.

## Contradictions with the map's Notes and the brief

- **"The default schedule hasn't changed" and "temporary schedules override it for a date range":** the logs show reduced service that neither file describes (§12, §11).
  - 2026-07-01..03: Sarı-Kırmızı ran **hourly**, matching 7–10 of 26 departures, all at :00 plus 17:05/17:35. No Kahverengi, Lacivert or Mor trips were logged.
  - 2026-07-04/05: gray ran on the **temporary** Gri Gündüz/Gece times, before the temporary start date of 07-13.
  - 2026-07-13/14: the temporary schedule's first days. Sarı-Kırmızı was still hourly (8 and 3 departures, all at :00) instead of every 30 min.
  - Every 30 min only from 07-16 onwards.
  - Matching survives this because hourly times are a subset of both schedules. Ghost-bus counts for those days would be wrong.
  - Nov 2025–Jan 2026: the 17:05 departure often left around 17:00 (§2).
- **"Gri Ring Sabah and Gri Ring Akşam share `#737373` but are separated by schedule":** true on the default schedule. During the temporary schedule gray never uses `#737373`.
- **Brief, "no rows between 2026-01-19 and 2026-02-15":**
  - The empty stretch is really 01-18..02-07.
  - Archive-only rows exist on 02-08 and 02-11..15.
  - There is a second blank on 2026-07-06..12.
- **CONTEXT.md, "Trip: one vehicle driving one departure, from the line's first stop to its last":** legacy `trip_id`s don't follow this boundary (§3), so the import can't reuse them as trips.

## Findings that bear on open decisions (left open)

- **Legacy import and cutover:** trip boundaries have to be re-derived from first-stop departures and arrivals.
  - `ring_archive` holds real trips: 189 match departures.
  - `ring_history` trips carry the next departure's terminal wait at their end.
  - 2026-02-08..15 is a restart week.
- **New logger (live serving):** assigning a line from `clr` alone breaks during the temporary schedule. The schedule of the day, and possibly geometry, has to take part. Gray needs time to pick Sabah or Akşam; geometry separates them by only about 3% of rows.
- **Schedule file:** 2026-07-01..14 ran a service no file describes. Whether to record such periods as temporary schedules is open.
- **Ghost-bus predictor:** a departure is "in progress with no tracked trip" only after its window closes, which is up to +10/+15/+20 min. The early-17:00 pattern suggests a small negative tolerance too.

## Suggested new questions for the map

- What ran 2026-07-01..07-14 (hourly Sarı-Kırmızı, no evening lines, gray on summer times), and does this happen at every term end or break?
- In the temporary schedule, how does the live map know a Sarı-Kırmızı- or Mor-colored vehicle is a gray trip? Is "only gray lines run on weekends" enough, or is a geometry check needed?
- Did Sarı-Kırmızı 17:05 really depart around 17:00 in winter 2025–26, making it a seasonal timetable?
- How should the new logger cut trips, given that the upstream feed shows the approach at departure − 8 min and the terminal wait in between?

## Confidence and caveats

- **High confidence:**
  - Start offsets and the matching rate. Starts cluster within 2 min, and each window is narrower than its line's shortest gap between departures.
  - The gray result: 499 pairs, 0 overlaps, 6.1 min worst in regular service.
- **Medium confidence:**
  - Arrival detection, which is the first poll within 300 m and therefore about 20–40 s early.
  - The 60% distance and 350 m start thresholds. They are tuned on these logs: history first polls land 100–350 m from the stop, and fragments start 400 m or more away.
- Only tracked departures can be tested. About 30% of departures have no trip (see ghost-bus-frequency), so behaviour on those departures is unknown.
- Holidays are excluded wholesale.
- 2026-09-13 is not in the extract.
