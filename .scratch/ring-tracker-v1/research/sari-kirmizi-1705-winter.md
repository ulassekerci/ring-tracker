# Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?

Ticket: `issues/09-sari-kirmizi-1705-winter.md`. Data sources:
- Legacy `ring_history` and `ring_archive` rows polled before 2026-09-14 06:00 local, i.e. service days up to 2026-09-13. The extract was taken 2026-09-14/15.
- `data/schedule.json` (default, temporary including `unknown`, holidays), `data/lines.json`, `data/stops.json`, `data/semesters.json`, `data/geojson/polygons/garage.geojson`.

Scripts and saved outputs are in `research/sari-kirmizi-1705-winter/`, and paths below are relative to that folder. `03 §1` means section 1 of `out/03_late_afternoon.txt`, and so on.

- `psql.py` (read-only wrapper), `01_extract.py` and `02_trips.py` are ticket 01's, re-pointed at `data/`. The extract is not committed.
- `common.py` holds service days and timetables from `data/schedule.json`. Days an `unknown` temporary schedule covers are left out, like holidays.
- `match.py` is ticket 01's matching rule as a module: start, drove, windows (Sarı-Kırmızı [−3, +10] min).
- `slots.py` names late-afternoon start slots: `~17:00` = [16:55, 17:03:30), `17:05` = [17:03:30, 17:17), `~17:30` = [17:25, 17:33:30), `17:35` = [17:33:30, 17:47).
- Each analysis script writes one output:

| script | output | what it answers |
|---|---|---|
| `03_late_afternoon.py` | `out/03_late_afternoon.txt` | coverage, starts by month and slot, offsets, per-day table, day patterns |
| `04_vehicles.py` | `out/04_vehicles.txt` | listings by month, each trip's listing, previous and next trip |
| `05_roster.py` | `out/05_roster.txt` | 06 GE 5352 all year, who drove each slot, visibility |
| `06_checks.py` | `out/06_checks.txt` | trip shape, full-day rosters, 16:45–17:03 listings |
| `07_trace.py` | `out/07_trace.txt` | stops passed and last polls, row by row |
| `08_spot.py` | `out/08_spot.txt` | where the runs park; cost of a stricter "drove" rule |
| `09_first_polls.py` | `out/09_first_polls.txt` | first polls against `a2Metro` and the garage |
| `10_start_allowance.py` | `out/10_start_allowance.txt` | cost of requiring a fix within 150 m of the first stop |

Numbers differ a little from ticket 01, because this extract runs to 2026-09-13 and leaves out `unknown` days.

## Answer in brief

- **No. The 17:05 never moved to 17:00, and the ~17:00 "trips" weren't Sarı-Kırmızı trips at all.**
  - All 17 were one vehicle, **06 GE 5352**, driving from the garage to İnşaat Müh./Rektörlük at about 17:00 and parking there. They fall on weekdays from 2025-11-24 to 2026-01-09.
  - It never came within 150 m of `a2Metro`, never turned red, and never came back: **0 of 17 arrived** (§2).
  - 17:05 and 17:35 kept running as full loops by other vehicles, at the same offsets as every other month (§1).
- **None of the three hypotheses fits as posed** (§3).
  - (a) A winter timetable of 17:00 and 17:30: **no**. 17:35 still started at 17:35–17:38 on 18 of 32 window days, and ~17:30 happened once.
  - (b) The 17:05 leaving early: **no**. A different vehicle drove the run, and the 17:05 was driven on 14 window days, 6 of them alongside a run. On the 10 run days without a 17:05, the usual 17:05 vehicle was unseen all day, so those 17:05s were most likely ghost buses.
  - (c) Extra runs: extra vehicle movement, yes, but **a positioning run, not a departure**.
- **Vehicles** (§4).
  - GE 5352 drove all 17 runs. The run was its first trip of the day on 15 and its last on 17.
  - The 17:05 in the window was 06 GE 5354 ×8 and 06 DF 8064 ×6. In October and spring GE 5352 drove normal rotations and never made the run.
- **Ticket 01's start rule let the runs in through its 350 m first-poll allowance** (§5).
  - One run, on 2025-12-12 at 17:02:19, matched the 17:05 and hid that day's untracked 17:05.
  - Requiring a fix within 150 m of the first stop rejects all 17 runs.
  - From Feb 2026, when pre-start rows exist, it rejects only **4 of 2,352** Sarı-Kırmızı trips and **0 of 1,411** on other lines.
  - On Sep 2025–Jan 2026 legacy rows it would reject 334 real trips.
- **The legacy logs can't show which listing the run had**, because there are 0 garage rows before Feb 2026. Winter 2026–27 data can show it (§6).
- **Recommendation** (§7):
  - Keep the default schedule, add no temporary schedule, and don't add a 17:00.
  - Keep the Sarı-Kırmızı window at [−3, +10].
  - Require a fix within 150 m of the first stop before a start in the new logger.
  - Make sure a positioning run can never be an expected vehicle.

## 1. Late-afternoon starts by month

**Coverage** (`03 §0`):
- 166 non-holiday default-schedule weekdays from 2025-09-25 to 2026-09-13. A day counts as covered if it has rows both before 16:30 and after 17:45, and 160 are.
- Uncovered: 2025-10-30, 11-20, 11-27, 2026-01-08, 03-25, 05-04.
- July–September 2026 has no default weekdays: `unknown` to 07-12, Summer School 07-13..09-13, `unknown` 09-14..27.

Sarı-Kırmızı trips that drove, by start slot, covered default weekdays (`03 §1`):

| month | days | 16:40 | ~17:00 | 17:05 | ~17:30 | 17:35 |
|---|---|---|---|---|---|---|
| 2025-09 | 4 | 2 | 0 | 0 | 0 | 2 |
| 2025-10 | 20 | 16 | 0 | 3 | 0 | 7 |
| 2025-11 | 18 | 17 | **1** | 14 | 0 | 14 |
| 2025-12 | 23 | 15 | **13** | 12 | **1** | 12 |
| 2026-01 | 10 | 7 | **2** | 3 | 0 | 7 |
| 2026-02 | 10 | 8 | 0 | 8 | 0 | 10 |
| 2026-03 | 19 | 17 | 0 | 14 | 0 | 14 |
| 2026-04 | 21 | 16 | 0 | 16 | 0 | 12 |
| 2026-05 | 13 | 9 | 0 | 12 | 0 | 10 |
| 2026-06 | 22 | 17 | 0 | 18 | 0 | 15 |

- The ~17:00 cluster is 16 starts on covered days plus 2026-01-08, which isn't covered: **17 starts from 16:58:20 to 17:02:19**.
- 17:05 and 17:35 appear in every month, starting at 17:05–17:08 and 17:35–17:38.
- The one ~17:30 is 2025-12-17, 06 DF 8064 at 17:30:56, a full loop.
- Low 17:05 counts in October are tracking, not a missing departure. 17:05 is untracked 31% of the time and 17:35 38%, the worst Sarı-Kırmızı departures (ghost-bus-frequency findings).

**Dates** (`03 §2`), covered default weekdays:

| bucket | days | ~17:00 | 17:05 | ~17:30 | 17:35 |
|---|---|---|---|---|---|
| before, 2025-09-29..11-23 | 36 | 0 | 16 | 0 | 20 |
| **window, 2025-11-24..2026-01-09** | 32 | 16 | 14 | 1 | 18 |
| after, 2026-01-12..01-16 | 5 | 0 | 2 | 0 | 4 |
| spring, 2026-02-16..06-19 | 78 | 0 | 61 | 0 | 57 |

- First ~17:00: 2025-11-24 (Mon). Last: 2026-01-09 (Fri).
- "After" is weak evidence: GE 5352 was unseen on all 5 days.

**Nothing else shifted** (`03 §1c`).
- December 2025 median start offsets were 16:00 +0.9, 16:20 +1.1, 16:40 +1.2, 17:05 +1.1 and 17:35 +1.4 min, the same as other months.
- The ~17:00 starts against 17:00 in December: p10/p50/p90 −0.7/+0.5/+1.6 min, with 4 of 13 before 17:00.
- Summer School's real 17:00 started +0.4/+1.0/+2.1 min, with 0 of 26 early.

## 2. What the ~17:00 starts are

Every comparison group ran full loops. The runs didn't (`06 §1`, `09 §1`):

| group | n | arrived | first poll from `a2Metro` | any of first 20 polls within 150 m of `a2Metro` |
|---|---|---|---|---|
| ~17:00 runs, GE 5352 | 17 | **0** | 274–296 m | **0 of 17** |
| 17:05 in window | 14 | 13 | 122–147 m | 14 of 14 |
| 17:35 in window | 18 | 15 | | |
| GE 5352's Oct 2025 16:40s | 11 | 11 | | |
| Summer School 2026 17:00 | 26 | 24 | | |

- **Shape** (`06 §1`, `07`):
  - Yellow only, with a median farthest point of 2,771 m, against 2,903 m for the 17:05s.
  - Start to last poll took p50 19.9 min. A 17:05 takes a median 36.5 min to arrive.
- **Stops passed** (`07`): kolej/garajlar, bote, eğitim, teknokent, odtükent, isa, havacılık, gıda, jeoloji. Then they leave the Sarı stop order for yuksel/insaat. They never reach makine..ziraat or doguYurtlar.
- **Where it parks** (`08 §0–1`):
  - All 17 park within 49 m of P = 39.895183, 32.784660. That is 2,075 m from `a2Metro` and 74 m from `rektorluk`, and upstream's state reads "Insaat Muh.".
  - The last polls are stationary. Rows end between 17:18:01 and 17:21:56, and there are 0 polls in the next 40 min.
  - Stays of 3 min or more near P around 17:00 are GE 5352's only. The only other stay near that time is 06 BR 2698 on 2026-02-19 at 17:55.
- **Where it starts** (`09 §1–2`):
  - Each first poll is 70–95 m from the garage polygon.
  - In spring, when garage rows are logged, **527 of 527** Sarı-Kırmızı trips leaving the garage pass within 150 m of `a2Metro` before starting (p50 4 m). The runs never do.

So these are garage → İnşaat Müh./Rektörlük positioning runs: a vehicle moving to where it's needed, not a trip of the line.

## 3. The three hypotheses

Day patterns inside the window, as trips in ~17:00 / 17:05 / ~17:30 / 17:35 (`03 §3`):

| pattern | days |
|---|---|
| 1/0/0/0 | 6 |
| 0/0/0/1 | 6 |
| 0/1/0/1 | 5 |
| 1/1/0/1 | 4 |
| 0/1/0/0 | 3 |
| 1/0/0/1 | 3 |
| 1/1/0/0 | 2 |
| 0/0/0/0 | 2 |
| 1/0/1/0 | 1 |

Only 6 window days have every Sarı-Kırmızı departure from 15:00 to 16:40 tracked, and only 2 have the whole day tracked. Absence of a trip is weak evidence on its own, so visibility was checked per vehicle.

**(a) Winter timetable with 17:00 and 17:30: ruled out.**
- 17:35 started at 17:35–17:38 on 18 of 32 window days. ~17:30 happened once (2025-12-17).
- 17:05 kept starting at 17:05–17:08 in November, December and January (§1).

**(b) The 17:05 left early: ruled out.**
- The run was always GE 5352. The window's 17:05 was GE 5354 or DF 8064 (§4).
- 17:05 was driven as a full loop (13 of 14 arrived) on 14 window days, 6 of them the same day as a run.
- The run never started at `a2Metro` and never finished a loop (§2).
- Ticket 01 called 10 days "nothing else drove the 17:05": 11-24, 12-16, 12-17, 12-19, 12-23..26, 01-08 and 01-09. On **all 10, GE 5354 was unseen the whole day**. DF 8064 was seen on 7 of them, driving 15:20 plus 17:35, 17:30 or evening lines instead (`05 §3`, `06 §3`). Those 17:05s look like ghost buses, not a 17:05 that left early.

**(c) Extra runs no schedule lists: reframed.**
- It is extra vehicle movement, but not a departure. It doesn't leave the first stop, doesn't follow the line past jeoloji and doesn't return.
- Ticket 01's 6 "extra run" days are 12-03, 12-05, 12-10, 12-30, 12-31 and 01-02.

## 4. Vehicles

**06 GE 5352 drove all 17 runs** (`05 §1`, `§3`, `06 §2`).
- The run was its first trip of the day on 15. The other 2 came 5–6 h after a 10:40 or 11:20 Sarı-Kırmızı trip. It had no next trip on 17 of 17.
- Inside the window it was seen on 19 weekdays and made the run on 17. The 2 misses are 11-28 (last poll 14:52) and 01-05 (last poll 10:36). **It made the run on every day it was seen after 15:00.** On 14 of those days it had no other trip.

GE 5352 by month, default and temporary weekdays (`05 §1b`):

| month | weekdays | seen | drove | what it drove |
|---|---|---|---|---|
| 2025-10 | 21 | 13 | 13 | rotation, 11:20 first ×12; 16:40s (11 of 11 arrived), evening KAH/LAC/MOR |
| 2025-11 | 20 | 3 | 3 | unseen 11-03..11-21 except one 10:40 on 11-12; first run 11-24 |
| 2025-12 | 23 | 13 | 13 | the run was its first trip on 12 and its last on 13 |
| 2026-01 | 11 | 4 | 4 | the run on 3; unseen 01-12..01-16 |
| 2026-02..06 | 87 | 49 | 48 | rotations: 16:40 ×15 and 17:35 ×2 on default weekdays, never a run |

Who drove the late departures, default weekdays (`05 §4`):

| bucket | 17:05 | 17:35 |
|---|---|---|
| before, 09-29..11-23 | DF 8063 ×12, DF 8064 ×2, BR 2698 ×1, DV 5326 ×1 | DF 8064 ×5, DN 6789 ×5, DV 5326 ×4, GE 5354 ×2, BR 2698 ×2, others ×2 |
| **window, 11-24..01-09** | **GE 5354 ×8, DF 8064 ×6** | DV 5326 ×9, DF 8064 ×3, DN 6789 ×2, DF 8063 ×2, FZ 9974 ×1, BR 2698 ×1 |
| after, 01-12..01-17 | DF 8063 ×2 | DV 5326 ×2, DF 8064 ×2 |
| spring, 02-16..06-19 | DF 8063 ×21, DV 5326 ×20, DF 8064 ×11, others ×10 | DF 8064 ×18, DN 6789 ×12, DF 8063 ×9, DV 5326 ×8, others ×10 |

**Before and after** (`04 §3`, `05 §3`):
- Window 17:05, GE 5354: the 17:05 was its first trip of the day on 5 of 8, followed by LAC 18:00, KAH 18:20 or MOR.
- Window 17:05, DF 8064: after SK 15:20, then KAH 18:20.
- Window 17:35, DV 5326: after SK 16:20, then MOR 20:30.
- Before the window, 17:05 was DF 8063 after SK 14:20. In spring the 17:05 was followed by LAC 18:00 ×33 or KAH 18:20 ×14.

**Listings can't be seen in fall 2025** (`04 §1`, `10 §0`).
- Garage-polygon rows by month are 0 from Sep 2025 to Jan 2026, then 4,563–6,959 a month from Feb 2026.
- For 98% of first-in-listing Sarı-Kırmızı trips, rows start less than 1 min before the start.
- So whether upstream listed GE 5352 at ~16:52, ~16:57 or only as it left can't be known.

**What spring listings did** (`06 §4`, both tables):
- The ~16:52 listings, upstream's phantom 17:00, were always 06 DF 8063: 56 listings. It never left on 30, drove the 17:05 on 18 and something later on 8.
- The ~16:57 listings drove the 17:05 on 18 of 22 days.
- In Summer School, ~16:52 listings drove the real 17:00 7 times (DV 5326, DF 8064, FZ 9974).
- Ticket 05's `check_1700` reported never left 21, 17:05 18, 17:35 8. The driven counts match. The never-left gap (30 against 21) wasn't traced, and is probably a different date range or table set.

## 5. How ticket 01's rule let them in, and a stricter start

**Why the rule accepted them.**
- Ticket 01's "drove" needs two things: a start at the first stop, and getting 60% of the farthest-stop distance away (1,735 m for Sarı-Kırmızı).
- A start at the first stop means a poll within 150 m before the farthest point, **or a first poll within 350 m**. The runs' first polls are 274–296 m out, so they pass on that allowance alone.
- The 17 runs are ticket 01's 16 unmatched trips plus 2025-12-12 at 17:02:19. That one sits −2.7 min from 17:05, inside the window, so it **matched the 17:05** and hid that day's untracked 17:05.

**A stricter "drove" doesn't work** (`08 §2`).
- "Reach within 200 m of doguYurtlar or show `#FF0000`" rejects all 17 runs, and only 7 of 3,135 matched default trips that arrived.
- But it also rejects 77 of 123 matched default trips that lost tracking, and 15 of 23 on the temporary schedule.
- That would turn lost-tracking trips into ghost buses.

**A stricter start does work from Feb 2026** (`10`).
- Allowance-only trips drove, but their own rows never came within 150 m of the first stop before the farthest point, so only the allowance let them start.
- Each was re-checked on **all rows of its plate** in the 15 min before the start, after its last garage poll. The new logger derives trips per plate, not per legacy `trip_id`.
- "Reject" means no fix came within 150 m of the first stop.

Sarı-Kırmızı by service-day month (`10 §1`):

| month | drove | allowance-only | would reject | of which runs |
|---|---|---|---|---|
| 2025-09 | 35 | 9 | 2 | 0 |
| 2025-10 | 449 | 131 | 43 | 0 |
| 2025-11 | 405 | 114 | 66 | 1 |
| 2025-12 | 448 | 98 | 83 | 13 |
| 2026-01 | 140 | 56 | 45 | 3 |
| 2026-02 | 219 | 69 | 1 | 0 |
| 2026-03 | 373 | 119 | 0 | 0 |
| 2026-04 | 431 | 118 | 1 | 0 |
| 2026-05 | 291 | 98 | 0 | 0 |
| 2026-06 | 488 | 127 | 1 | 0 |
| 2026-07 | 176 | 39 | 0 | 0 |
| 2026-08 | 276 | 71 | 0 | 0 |
| 2026-09 | 98 | 24 | 1 | 0 |

- **All 17 runs are rejected.**
- **From Feb 2026: 4 of 2,352 Sarı-Kırmızı trips are rejected (0.17%).** 665 relied on the allowance, and 661 of them had their plate within 150 m of `a2Metro` just before starting.
- **Other lines from Feb 2026: 0 of 1,411** (Gri 265, Kahverengi 352, Mor 479, Lacivert 315; `10 §3–4`).
- **Sep 2025–Jan 2026: 334 real trips would be rejected.** That is Sarı-Kırmızı 222, Gri 76, Mor 19, Lacivert 11 and Kahverengi 6, on top of the 17 runs. The fall logger stored no garage rows and first polls land 100–350 m out, so a real start near `a2Metro` often has no fix within 150 m.

The 4 trips rejected from Feb 2026 are all matched real trips whose first fix came 161–323 m out (`10 §2`):

| day | plate | departure | start | first poll | arrived | plate's fixes in the 15 min before |
|---|---|---|---|---|---|---|
| 2026-02-12 (restart week) | DF 8063 | 11:00, temporary | 11:00:29 | 169 m | yes | none |
| 2026-04-07 | DV 5326 | 11:00 | 11:01:30 | 305 m | yes | closest 2,485 m |
| 2026-06-01 | DN 6789 | 17:35 | 17:37:21 | 323 m | no | none |
| 2026-09-11 | DN 6789 | 17:00, Summer School | 17:01:21 | 161 m | yes | none |

A softer variant keeps the allowance only when the plate had no fix in the 15 min before. It would keep 3 of the 4. It would also have kept all 17 runs on fall 2025 rows, because the run was GE 5352's first trip of the day on 15 and came 5–6 h after its previous trip on the other 2. So the softer variant only catches a run if the new logger sees the vehicle in the garage before it leaves.

## 6. What winter 2026–27 data should show

The legacy logs settle the hypotheses but not the listing. The new logger stores observations (every new fix of every listed plate, garage included), listings (`plate`, `listed_at`, `unlisted_at`) and coverage. Trips are derived nightly, and **a start that matches no departure isn't stored as a trip**, so a positioning run shows up only in observations and listings.

**When to look.**
- Default weekdays of the 2026–27 Fall semester, 2026-09-28..2027-01-15.
- In 2025 the run covered semester weeks 9–15. The same weeks in 2026 are **2026-11-23..2027-01-08**.
- Its start in 2025 is only bounded to 2025-10-27..11-24, because GE 5352 was unseen, so start watching from 2026-10-26.
- Skip days whose coverage has a gap between 16:40 and 17:50.

**What to record per covered default weekday.**
1. **The run.** Is there a plate whose fixes leave the garage polygon between 16:55 and 17:05, never come within 150 m of `a2Metro`, and are within 100 m of P (39.895183, 32.784660) by 17:25? If so, record:
   - its plate and listing (`listed_at`, `unlisted_at`);
   - whether it has garage fixes before leaving, which shows upstream listed it while it waited;
   - how long its fixes continue at P.
2. **The late listings.** Listings opening 16:49–16:55 (upstream's ~16:52) and 16:54–17:00 (~16:57), and what each plate did next: never left, started 17:05, started 17:35, made the run, or something else.
3. **The departures.** The derived trips for 17:05 and 17:35 (status and start offset). Also any start from `a2Metro` (a fix within 150 m, then leaving) at 16:55–17:03:30 or 17:25–17:33:30, read from observations because unmatched starts aren't stored.

**How to read it.**

| if the data shows | then |
|---|---|
| (1) on most covered weekdays in a contiguous range and not outside it, while 17:05 and 17:35 keep starting at +0..+3 min | the positioning run is a seasonal duty; §7 stands |
| (1) never, all semester | 2025–26 was a one-off; §7 stands |
| a plate listed ~16:57 starts from `a2Metro` at 16:58–17:02 and arrives, on days with no other 17:05 start | (b) is back in: the 17:05 leaves early in winter; ask the user about a temporary schedule |
| starts from `a2Metro` at ~17:00 that arrive, alongside a 17:05 start | (c) as posed: a real extra 17:00 departure; ask the user about a temporary schedule |
| ~17:30 starts replace 17:35 on most days | (a) is back in |
| the run's plate is the ~16:52 listing | upstream's phantom 17:00 is this duty's listing; the draft assigned-bus rule gives it nothing, which is right |
| the run's plate is the ~16:57 listing | the draft assigned-bus rule assigns it the 17:05, which is wrong (§7.5) |
| the run's plate has no garage fixes before leaving | only a strict 150 m start rule excludes it; the softer variant (§5) wouldn't |

## 7. Recommendation

### 7.1 Default schedule

Keep 17:05 and 17:35 all year. They started at their usual offsets in every logged month, including December (§1), and no one drove a 17:00 from `a2Metro` on a default weekday.

### 7.2 Temporary schedule

Add none for Nov–Jan, and add no 17:00.
- The run never starts at `a2Metro` and never finishes a loop.
- With a strict start rule, a 17:00 would be a ghost bus every day.
- With ticket 01's rule, the run would match the 17:00 every day as a tracked trip that gets lost, which pollutes the predictor.
- Either way, the 17:05 still runs.

### 7.3 17:05 matching window

Keep Sarı-Kırmızı at [−3, +10]. Don't widen it early for 17:05.
- Runs start 16:58:20–17:02:19. With the current window, the 17:02:19 run already claimed the 17:05 on 2025-12-12.
- A wider window lets more runs claim the 17:05 and hide real 17:05 ghost buses, which §3 suggests happened on the 10 run-without-17:05 days.
- Narrowing to −2 would have excluded that day. But the start rule is the general fix, and the run's time could drift.

### 7.4 Start rule

In the new logger's trip derivation (ticket 05's **Start**), a start needs a fix within 150 m of the line's first stop before the vehicle leaves. Drop the 350 m first-poll allowance.
- **Benefit:** rejects all 17 runs. Positioning runs leaving the garage can then never claim a departure.
- **Cost from Feb 2026:** 4 of 2,352 Sarı-Kırmızı trips and 0 of 1,411 on other lines. All 4 are real trips whose tracker's first fix came 161–323 m out, and they would become ghost buses.
- **Legacy import of Sep 2025–Jan 2026:** don't apply the strict rule. It would turn 334 real trips into ghost buses. Of the 17 runs, only 2025-12-12's ever matched a departure, so exclude that one explicitly.

### 7.5 Positioning runs, assigned buses and expected vehicles

A positioning run is not a departure, so it must never be an expected vehicle. Two paths could make it one.

- **As an assigned bus.**
  - The draft rule gives a listing the departure due at `listed_at` + 8 ± 1 min. A ~16:52 listing points at 17:00, which isn't in our timetable, so it gets nothing. That's right.
  - A ~16:57 listing gets the 17:05. If the run's vehicle is listed then:
    - it leaves the garage, so "still in the garage 3 min after departure time" never fires;
    - it never starts, so the 17:05 only turns into a ghost bus at the end of its window, 17:15, 10 min late;
    - meanwhile the map shows a bus driving the Sarı road as though it were the 17:05.
  - Whether this happens is §6's listing question. A guard could make an assigned bus lose its departure once it is seen well away from the first stop without having come within 150 m. That isn't measured.
- **As a trip due back.**
  - If a run ever counts as a trip, its arrival estimate (median 36.5 min) puts it back at `a2Metro` at about 17:38. That is inside 17:35's window, so it would be the expected vehicle for 17:35 and hold off that ghost bus until 17:45.
  - Only a matched run counts as a trip, for example one starting after 17:02 under ticket 01's rule. The strict start rule (§7.4) closes this path.
- **Why it matters.** 17:05 (31% untracked) and 17:35 (38%) are already the Sarı-Kırmızı departures most often driven as ghost buses. They are exactly where a wrong expected vehicle, or a run claiming a departure, costs most.

## 8. Limits

- Fall 2025 rows have no garage fixes and start at the pull-out, so the run's listing and any garage wait are invisible (§4).
- The run's first and last days are only bounded, because GE 5352 was unseen around both ends. It began between 2025-10-27 and 11-24, and ended between 2026-01-09 and 01-16.
- "The 17:05 was a ghost bus on the 10 days" is inferred from its usual vehicle being unseen. Only 6 window days had every afternoon departure tracked.
- The 15 min lookback and the garage polygon in `10` are choices. Spring 2026 was polled every second, like the new logger, so fix density should carry over.
- Spring ~16:52 never-left counts differ from `check_1700` (30 against 21), untraced.

## Questions for the user

1. Is 06 GE 5352 (Mercedes Intouro) used for a staff or other service that waits near İnşaat Müh./Rektörlük after about 17:15? Does that happen only in late autumn and winter?
2. Was anything announced about an extra 17:00 Sarı-Kırmızı between Nov 2025 and Jan 2026?
3. Did the legacy logger drop garage rows on purpose before Feb 2026, perhaps changed in the 02-08..15 restart week? Or did upstream not list vehicles waiting in the garage then?
4. Do you know whether upstream's 17:00 entry, listed at ~16:52, belongs to this vehicle's trip to Rektörlük, or is simply stale?
5. `map.md` says service returned to the default schedule on 2026-09-14, but `data/schedule.json` marks 2026-09-14..27 as `unknown` ("September 2026"). Which is right? It decides when winter watching can start.

## Proposed map changes

- **Replace** "17:05 may have been 17:00 in winter" with: "Sarı-Kırmızı's 17:05 and 17:35 held all year. The ~17:00 'trips' of Nov 2025–Jan 2026 were one vehicle driving from the garage to İnşaat Müh. and parking, not a departure."
- **Add** under trips and matching: "Vehicles make positioning runs out of the garage. A start needs a fix within 150 m of the first stop, or such a run passes as a trip and can hide a ghost bus." Link the start-rule ticket.
- **Add** under ghost buses: "A positioning run must never be an expected vehicle." Link the assigned-bus ticket.

Text these findings contradict:
- `map.md`: "17:05 may have been 17:00 in winter". Also "service returned to it on 2026-09-14", against `schedule.json` (question 5).
- `issues/01-trip-departure-matching.md` `## Answer`:
  - "16 Sarı-Kırmızı trips left around 17:00 against the 17:05": they are positioning runs, not trips, and there were 17. The 2025-12-12 one was matched.
  - "The 17:05 Sarı-Kırmızı departure seems to have been about 17:00 in winter": no.
- `issues/04-schedule-file-shape.md`: the open question "Was the 17:05 … 17:00 in winter?" and the hold "keeps 17:05 until … investigated". Answer: keep 17:05, no seasonal variant.
- `issues/09-sari-kirmizi-1705-winter.md` `## Question`: "the departure seems to have left early" and "looks like an extra run". Both are superseded by §3.
- `issues/05-logger-storage.md` `## Answer`:
  - **Start** inherits ticket 01's 350 m allowance.
  - "A start that matches no departure isn't stored as a trip (21 of 5,590 …)": 16 of those 21 are the runs.
- `issues/06-ghost-bus-predictor.md` draft assigned-bus rules: nothing stops a ~16:57 listing of a vehicle that won't drive the 17:05 from being assigned it (§7.5).
- `docs/upstream.md` "Only 17:05 is real": still right for default weekdays. It could add that Summer School's 17:00 is real, and that the winter ~17:00 movement is not a 17:00 departure.
