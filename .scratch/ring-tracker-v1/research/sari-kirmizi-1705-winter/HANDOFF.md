# Handoff: Sarı-Kırmızı 17:05 in winter (ticket 09)

Ticket: `.scratch/ring-tracker-v1/issues/09-sari-kirmizi-1705-winter.md`. Branch `research/winter-1705-ring` (from `main` 865d6f9; folder and file names keep `sari-kirmizi-1705-winter`).
The findings file `.scratch/ring-tracker-v1/research/sari-kirmizi-1705-winter.md` is **not started**. Everything below is in `out/*.txt`.

## Headline so far

**The ~17:00 "trips" are not Sarı-Kırmızı trips.**
- All 17 were 06 GE 5352 leaving the garage around 17:00. It drove the Sarı road to İnşaat Müh./Rektörlük and parked there.
- It never touched `a2Metro`, never did Kırmızı and never came back.
- 17:05 and 17:35 kept running as full loops by other vehicles.
- So none of hypotheses (a), (b) or (c) fits as posed. It is extra vehicle movement, but not a departure of the line.

## Extract

- Copy of the raw extracts: `/private/tmp/claude-501/-Users-ulassekerci-Developer-ring-tracker/5035c8f6-24e2-4170-9c8e-1fa10aa61988/scratchpad/sari-kirmizi-1705-winter-extract/`
  - `history.csv` (844,958 rows)
  - `archive.csv` (95,742 rows)
  - `trips.jsonl` (9,210 trip_ids, from `02_trips.py`)
- To use it, `export RING_EXTRACT_DIR=<that path>`. Every script reads that variable, defaulting to `./extract/`, which is gitignored.
- Taken 2026-09-14/15 with `01_extract.py` through the read-only `psql.py`: rows with `timestamp < '2026-09-14 06:00+03'`, i.e. service days up to 2026-09-13, both tables. It took about 7 min.

## Scripts (run in order; each analysis script writes `out/<name>.txt`)

| script | what it does |
|---|---|
| `psql.py` | read-only psql wrapper (copied from trip-departure-matching); URL from the main checkout's `.env`, never printed |
| `01_extract.py` | `\copy` of both tables to `extract/{history,archive}.csv` |
| `02_trips.py` | ticket 01's per-trip_id summary (start/arrival at each first stop, far, garage/off-campus rows, off-geometry share) → `extract/trips.jsonl`; data paths moved to `data/` |
| `common.py` | service day, `timetable()`/`period()` from `data/schedule.json` (`unknown` temporary schedules → period `unknown`), semesters, `load_trips()` |
| `match.py` | ticket 01 rule as a module: group, `drove`, order-preserving matching, windows SK [−3,+10]; `build()` returns trips, matches, departure rows |
| `slots.py` | late-afternoon start slots (`~17:00` = [16:55, 17:03:30), `17:05` = [17:03:30, 17:17), `~17:30` = [17:25, 17:33:30), `17:35` = [17:33:30, 17:47), 16:00/16:20/16:40) and date buckets |
| `03_late_afternoon.py` | Q1/Q2: coverage, SK starts ≥ 16:00 by month and slot, minute histogram, start offsets by month, per-day table, day patterns, hypothesis signatures |
| `04_vehicles.py` | Q3: listings (rows per plate split on gaps > 330 s, both tables), listing visibility by month, per-trip listing/previous/next, per-bucket summaries, check_1700 re-run |
| `05_roster.py` | 06 GE 5352's roster all year; late-afternoon duties per plate Oct 27–Jan 17; slot vehicles and per-day visibility of GE 5352 / GE 5354 / DF 8064 in the window |
| `06_checks.py` | trip shape (arrival, colors, far) of ~17:00 vs 17:05/17:35; GE 5352 trip_ids; full-day rosters on ~17:00-without-17:05 days; spring/summer ~16:52/~16:57 listings by plate |
| `07_trace.py` | row-level traces: stops passed and last polls for the ~17:00 runs and comparators (GE 5352's Oct 16:40, window 17:05/17:35, Summer School 17:00) |
| `08_spot.py` | parking spot P; every ≥ 3 min stay within 100 m of P all year; cost of a stricter SK "drove" rule (reach doguYurtlar or turn red) |
| `09_first_polls.py` | first polls of the runs vs 17:05/17:35 (distance to a2Metro and garage); spring garage-exit paths |

## Findings (counts, dates, where)

1. **Coverage** (`03` §0).
   - 166 non-holiday default-schedule weekdays from 2025-09-25 to 2026-09-13.
   - 160 of them are covered, meaning they have rows both before 16:30 and after 17:45. The uncovered days are 2025-10-30, 11-20, 11-27, 2026-01-08, 03-25 and 05-04.
   - September 2026 has no default weekdays: Summer School runs to 09-13, and 09-14..27 is `unknown`.
2. **Starts ≥ 16:00 by month** (`03` §1, §1b), on covered days:
   - The ~17:00 cluster exists only in 2025-11 (1), 2025-12 (13) and 2026-01 (2), plus 2026-01-08, which isn't covered. That is 17 starts from 16:58:20 to 17:02:19.
   - 17:05 and 17:35 starts appear in every month at 17:05–17:08 and 17:35–17:38.
   - ~17:30 appears once: 2025-12-17, 06 DF 8064 at 17:30:56, a full loop.
3. **Nothing else shifted in winter** (`03` §1c).
   - Dec 2025 median offsets: 16:00 +0.9, 16:20 +1.1, 16:40 +1.2, 17:05 +1.1, 17:35 +1.4 min, the same as other months.
   - The ~17:00 starts against 17:00, Dec 2025: p10/p50/p90 −0.7/+0.5/+1.6, with 4 of 13 before 17:00. Summer School's real 17:00 is +0.4/+1.0/+2.1 with 0 of 26 early.
4. **First and last dates** (`03` §2).
   - First ~17:00 on 2025-11-24 (Mon), last on 2026-01-09 (Fri). All 17 fall inside that range.
   - **Before** (2025-09-29..11-23, 36 covered days): 0 ~17:00. 17:05 on 16 days: only 3 of 20 in Oct, and 06 DF 8063 every covered day 11-03..11-19. 17:35 on 20 days.
   - **After** (01-12..01-16, 5 covered days): 0 ~17:00, 17:05 on 2 (DF 8063), 17:35 on 4. GE 5352 was unseen all 5 days, so that absence is weak.
   - **Inside** (32 covered days): ~17:00 on 16, 17:05 on 14, 17:35 on 18, ~17:30 on 1.
   - **Spring** (78 covered days): 0 ~17:00, 17:05 on 61, 17:35 on 57.
5. **Day patterns inside the window** (`03` §3), as ~17:00/17:05/~17:30/17:35:
   - Counts: 1/0/0/0 ×6, 0/0/0/1 ×6, 0/1/0/1 ×5, 1/1/0/1 ×4, 0/1/0/0 ×3, 1/0/0/1 ×3, 1/1/0/0 ×2, 0/0/0/0 ×2, 1/0/1/0 ×1.
   - Only 6 days have every SK departure 15:00–16:40 tracked, and only 2 have the whole day tracked.
6. **Vehicles** (`05` §3, `04` §3).
   - ~17:00: 06 GE 5352 on 17 of 17. It was the first trip of its day on 15; the other 2 came 5–6 h after an SK 10:40 / 11:20 trip. It had no next trip on 17 of 17.
   - 17:05 in the window: 06 GE 5354 ×8 (first trip of the day on 5; then LAC 18:00, KAH 18:20 or MOR) and 06 DF 8064 ×6 (after SK 15:20, then KAH 18:20).
   - 17:35 in the window: 06 DV 5326 ×9 (after SK 16:20, then MOR 20:30), DF 8064 ×3, DN 6789 ×2, DF 8063 ×2, FZ 9974 ×1, BR 2698 ×1.
   - 17:05 before the window was DF 8063 ×12, after SK 14:20. In spring it was DF 8063 ×21, DV 5326 ×20, DF 8064 ×11; next was LAC 18:00 ×33 or KAH 18:20 ×14.
7. **GE 5352 visibility** (`05` §1, §3; `06` §2).
   - Inside the window it was seen on 19 weekdays and made the run on 17. The 2 misses are 11-28 (last poll 14:52) and 01-05 (last poll 10:36). **So it made the run on 17 of the 17 days it was seen after 15:00.** On 14 of those it had no other trip_id that day.
   - It was unseen 11-03..11-21, apart from a single 10:40 trip on 11-12, and unseen 01-12..01-16.
   - Oct 2025: a regular rotation (11:20 … 16:40, sometimes evening lines), and its 16:40s were full loops (11 of 11 arrived).
   - Spring 2026: regular rotations (16:40 ×15, 17:35 ×2), never a run.
8. **The usual 17:05 vehicle on ~17:00-without-17:05 days** (`05` §3, `06` §3).
   - On all 10 such days, 06 GE 5354 was unseen for the whole day.
   - DF 8064 was seen on 7 of them, driving 15:20 plus 17:35, 17:30 or evening lines instead.
   - These look like untracked 17:05s (ghost buses), not a 17:05 that left early.
9. **The runs aren't trips** (`06` §1, `07`, `08` §0–1, `09` §1).
   - None of the 17 arrived back. They were yellow only, with a median farthest point of 2,771 m, against 2,903 m for the 17:05s.
   - From start to last poll took p50 19.9 min. A 17:05 takes a median 36.5 min to its arrival.
   - Stops passed: kolej/garajlar, bote, eğitim, teknokent, odtükent, isa, havacılık, gıda, jeoloji, then off the Sarı order to yuksel/insaat. They never reach makine..ziraat or doguYurtlar and never turn red.
   - All 17 park within 49 m of P = 39.895183, 32.784660, which is 2,075 m from a2Metro and 74 m from `rektorluk`. Upstream's state reads "Insaat Muh.".
   - The last polls are stationary. Rows end between 17:18:01 and 17:21:56, and there are 0 polls in the next 40 min.
   - Stays of 3 min or more at P around 17:00: only GE 5352 (3 of them). The only other stay near that time is 06 BR 2698 on 2026-02-19 at 17:55.
   - **They never touch a2Metro.** Each first poll is 274–296 m from a2Metro and 70–95 m from the garage. 0 of 17 have any of their first 20 polls within 150 m of a2Metro, against 14 of 14 17:05s (first poll 122–147 m).
   - In spring, when garage rows are logged, 527 of 527 SK trips leaving the garage pass within 150 m of a2Metro before starting (p50 4 m).
   - So these are garage → İnşaat/Rektörlük positioning runs.
   - Every comparison group ran full loops: window 17:05 (13 of 14 arrived), window 17:35 (15 of 18), GE 5352's Oct 16:40 (11 of 11), Summer School 17:00 (24 of 26).
10. **How ticket 01's rule accepted them.**
    - The start rule's "first poll within 350 m" allowance let them start without being near the stop, and 60% of the farthest distance is 1,735 m.
    - The 17 runs are ticket 01's 16 unmatched trips plus 2025-12-12 at 17:02:19. That one sits −2.7 min before 17:05, so the rule **matched it to 17:05** and hid that day's untracked 17:05.
    - Ticket 01's "6 days" are 12-03, 12-05, 12-10, 12-30, 12-31 and 01-02. Its "10 days" are 11-24, 12-16, 12-17, 12-19, 12-23..26, 01-08 and 01-09.
11. **Listings can't be seen in fall 2025** (`04` §1).
    - 0 garage rows Sep 2025–Jan 2026, against 4,563–6,959 per month from Feb 2026.
    - For 98% of first-in-listing SK trips, rows start less than 1 min before the start.
    - So whether upstream listed GE 5352 at ~16:52 is unknowable from the legacy logs.
12. **Spring ~16:52 listings are always 06 DF 8063** (`06` §4, both tables).
    - 56 listings: never left 30, drove the 17:05 18, later 8. The ~16:57 listings drove 17:05 on 18 of 22.
    - check_1700 reported 21/18/8 (47). The driven counts match; the never-left gap of 30 vs 21 was not traced (probably its date range or table set).
    - History alone shows no spring listings opening 16:45–17:03, because the pre-departure garage rows sit in `ring_archive`.
    - In Summer School, the 17:00 was driven by ~16:52 listings 7 times (DV 5326, DF 8064, FZ 9974).
13. **A stricter drove rule, "reach ≤ 200 m of doguYurtlar or show #FF0000"** (`08` §2).
    - It rejects all 17 runs, and 7 of 3,135 matched default trips with an arrival (2026-05-06..08 ×6, 06-08 ×1, probably a detour).
    - It also rejects 77 of 123 matched default trips with no arrival (lost tracking), and 15 of 23 on the temporary schedule.
    - Not usable as is: it would turn lost-tracking trips into ghost buses.
14. **From ghost-bus-frequency findings**: SK 17:05 is untracked 31% of the time and 17:35 38%, the worst Sarı-Kırmızı departures.

## Status of the five "What to find out" items

1. **Starts by month, clusters, dates, before and after**: done (findings 2–4).
2. **Hypotheses**: analysis done, write-up not started.
   - (a) ruled out: 17:35 still at 17:35–17:36 on 18 of 32 window days, ~17:30 once.
   - (b) ruled out: a different vehicle; 17:05 driven as full loops on 14 window days, 6 of them alongside a run; its usual vehicle unseen on all 10 days without one.
   - (c) reframed: extra movement, but a positioning run, not a departure (findings 5–9).
   - Visibility was counted per vehicle (findings 7–8).
3. **Vehicles**: done (findings 6–9, 11–12). The listing start can't be observed in fall (finding 11).
4. **What winter 2026–27 data should show**: not started. See the draft below.
5. **Recommendation**: not started. See the draft below.

## Next steps

1. Write `.scratch/ring-tracker-v1/research/sari-kirmizi-1705-winter.md` in the style of `trip-departure-matching.md` (Answer in brief, numbered sections, tables, script refs) from findings 1–14.
2. Optional, one quick script: the cost of requiring a real start at a2Metro. That means dropping the 350 m first-poll allowance once garage rows exist (Feb 2026 onwards).
   - Count SK trips that drove whose start relied on the allowance (`nbf_a2Metro` false, `d0 ≤ 350`), by month.
   - Expect about 0 from 2026-02 on. This would reject all 17 runs without touching lost-tracking trips.
3. Q4 draft: what winter 2026–27 data should show.
   - Watch default weekdays 2026-09-28..2027-01-15, especially from late Oct. The run's start date is only bounded to 2025-10-27..11-24, because GE 5352 was unseen then.
   - Per day, from the new logger:
     - (i) any plate that leaves the garage around 16:55–17:05 without coming within 150 m of a2Metro and parks within 100 m of P by ~17:20
     - (ii) listings opening ~16:52 and ~16:57, and what each vehicle did
     - (iii) 17:05, ~17:30 and 17:35 starts at a2Metro
   - Reading the result:
     - The positioning run is confirmed seasonal if (i) recurs on most days in a contiguous range while 17:05 starts continue.
     - (b) is ruled back in only if a vehicle listed ~16:57 starts at a2Metro before 17:03 on days with no other 17:05 start and fresh fixes.
     - (a) is ruled back in if ~17:30 starts replace 17:35.
     - Also check whether the run's vehicle is the ~16:52 listing, which would tie it to upstream's phantom 17:00.
4. Recommendation draft (to confirm while writing):
   - Leave the default schedule and 17:05 unchanged, and add no temporary schedule or 17:00. Adding one would make a ghost bus every day, because the run never starts at a2Metro or finishes a trip.
   - Don't widen the 17:05 window. It would let the run claim 17:05 and hide real 17:05 ghost buses, as already happened on 2025-12-12.
   - Make the start rule require a poll within 150 m of the first stop when garage rows exist, so garage-exit positioning runs never count as trips.
   - Ghost-bus logic: the run is not a departure, so it shouldn't count as an expected vehicle. If its listing opens ~16:57, the draft assigned-bus rule would give it 17:05, and it would never "start" 17:05. Flag this.
5. Map and doc changes to propose:
   - map note "17:05 may have been 17:00 in winter"
   - `docs/upstream.md` "Only 17:05 is real" (Summer School 17:00 is real; the winter ~17:00 is a positioning run)
   - ticket 01's 16 unmatched trips and its 12-12 mismatch
6. Questions for the user (don't look anything up on the web):
   - Is 06 GE 5352 (Mercedes Intouro) used for a staff or other service that waits near İnşaat Müh./Rektörlük after ~17:15, and does that happen only in late autumn?
   - Was anything posted about an extra 17:00 in Nov 2025–Jan 2026?
   - Did the pre-Feb-2026 legacy logger drop garage rows by design?
7. Possible new tickets:
   - "Should the start rule require a poll within 150 m of the first stop?" (garage-exit positioning runs).
   - "How does the live map treat a listed vehicle that parks off route?"

## Pitfalls hit

- **Fall 2025 logs.** No garage rows at all, rows start at the pull-out, and the first poll is 100–350 m out. Listing starts and garage waits are invisible before Feb 2026 (restart week 02-08..15).
- **The matching rule accepts non-trips.** The first-poll-within-350 m allowance plus 60% of the farthest distance accept garage-exit runs, so check arrival, colors and stop order before calling something a trip.
- **Listings from history alone** miss spring's pre-departure garage rows, which sit in `ring_archive`. Use both tables.
- **Environment.**
  - The worktree guard refuses `cd` to the main checkout for git, variable-expanded paths in `sed`, and multi-file `git show` loops. Use one plain command per file.
  - zsh treats `echo =====` as an equals expansion; quote it.
  - The worktree started at 222bd85, but the branch is cut from `main` 865d6f9, whose `schedule.json` has the "July 2026" and "September 2026" `unknown` entries.
- **Script bug.** `06_checks.py` crashed on an empty duration list (the runs have no arrivals); fixed.
- **Numbers differ from ticket 01** because this extract runs to 2026-09-13 and excludes `unknown` days.
