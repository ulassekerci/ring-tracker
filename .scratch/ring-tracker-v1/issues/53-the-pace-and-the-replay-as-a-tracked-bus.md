# 53: The pace, and the replay as a tracked bus

Status: resolved
Blocked by: 52

## What to build

A tracked bus's estimates count from its latest fix, and stretch with how fast this vehicle is driving today.

- **The estimate** at a stop ahead is `t_f + pace × (O[stop] − O(s_f))`: the fix's time, plus the profile's median time from where the bus is to the stop, times the pace.
- **The pace** compares this vehicle's stop-to-stop times today with the profile's.
- **The replay** now also scores each tracked trip as a tracked bus, on arrival error at each stop ahead.

Example: a bus has taken 12 min over a stretch the profile gives 10 min, and its vehicle has no earlier trips to read. Leaving the weights out, its pace is `(12 + 10 × 1) / (10 + 10)` = 1.1, so a stop the profile puts 5 min ahead is estimated 5.5 min ahead.

The live side will run this same code on each fix ([58](58-estimates-for-tracked-buses.md)).

Rules and numbers: [part 5](../spec.md#5-the-predictor), the tracked-bus line of Estimates, The pace, and The replay. Detail: [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md). A Python version is on the `research/own-vehicle-pace` branch, as a reference.

## Acceptance criteria

- [x] A tracked bus is estimated from its latest fix: `t_f + pace × (O[stop] − O(s_f))`, where `t_f` and `s_f` are the fix's time and progress along the route and `O` is the profile's median.
- [x] The pace reads this trip's stop passages so far, and the stop passages of the vehicle's earlier trips that service day, on any line.
- [x] Each pair of consecutive stop passages took `o` seconds against `p` in its own trip's profile. `o` is clipped to between `p/3` and `3p`.
- [x] Each pair counts `w = 2^(−age / 30 min)`.
- [x] The pace is `(Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`.
- [x] The prior is the vehicle's pace on this line over the 7 service days before, from pairs within ±60 min of the departure's service time: `(Σ o + 30 min) / (Σ p + 30 min)`.
- [x] The pace applies when at least 5 min of profile time has been read, from today or from the 7 days before. Otherwise it is 1.
- [x] The replay scores each tracked trip as a tracked bus too: on arrival error at each stop ahead, with the pace, predicting each day from earlier days only.
- [x] Tests on made-up trips cover the clip, the weights, the prior and the 5-min rule.
- [x] Run over the imported record, it is compared with the research, and each difference is explained: tracked-bus arrival error p90 is 0.96 min up to 10 min ahead and 2.60 min beyond.

## Comments

Note for the builder, from reading the research code on 2026-10-07. Nothing here was measured again, so check it before relying on it:

- **The comparison numbers may be the replay without the pace.** 1.19 min and 3.33 min look like the research's figures for a tracked bus estimated from its latest fix with the pace left at 1. With the pace, the research seems to give about 0.98 min up to 10 min ahead and about 2.65 min beyond. Find the with-pace figures on the `research/own-vehicle-pace` branch, and correct the numbers in the criterion itself.

Built on 2026-10-10:

- **The criterion's numbers are corrected**, as the note above asked: 0.96 min and 2.60 min, where it said 1.19 and 3.33.
  - On `research/own-vehicle-pace`, 1.19 and 3.33 are without the pace, and 0.98 and 2.64 with it. Both count from the latest stop passage, on ticket 06's profile.
  - v1 counts from the latest fix, on the 182-day profile, with the pace. The research's figures for that are in `research/profile-tuning`, `out/anchor.txt`: 0.96 and 2.60 on all weeks.
- **The pace is `Pace` in `apps/backend/src/predictor/pace.ts`.** It is made for one trip, from its pairs and its vehicle's other trips. `at(seconds after the departure time)` is the pace then. The backend will make the same object (58).
  - **A pair is two times of a trip's stop passages that follow each other**, among the times the trip has. A stop gives two: reached, 40 m before it, and departed, 40 m after. So the way to a stop is one pair and the wait at it another. The research had one time per stop. `Profile.pairs(trip)` gives a trip's pairs, each with what it took and what the profile's median takes between the same two places. The user should know this one.
  - A pair runs over a stop the trip has no time at.
  - **A pair's age counts from its later time.** The research counted a pair of the trip itself from the fix after it, which is under 60 s later.
  - **The 5-min rule reads either, not their sum**: 5 min of profile time read that service day, before any weight, or 5 min in the prior's pairs. 4 min of each doesn't apply. The research's code reads it the same way. The user should know this one.
  - **The prior** reads the vehicle's trips on the same line in the 7 service days before, whatever their semester status. Of them, the pairs whose later time is within 60 min of the departure's service time, clipped and with no weight.
  - Each trip's pairs are against its own profile, which takes earlier days only. A pair is read from its later time on. So nothing of a trip's own future gets into its pace.
- **The tracked estimate is `Profile.estimatesFrom(fix, pace)`**: at each stop, the fix's time plus the pace times the median time from where the trip is. A stop the profile puts behind the trip gets the fix's time. `O(s_f)` is read between the two marks around the fix.
- **A tracked trip's fixes are stored now, in a new table `trip_fixes`** (`packages/db/531_trip_fixes.sql`). The user should know this one.
  - The replay needs each fix's progress along its line's path, and the tables held stop passages only. Asked, the user chose to store them when the trip is derived.
  - One row per tracked trip: the times of the fixes its projection kept, from its leave-event on, and the trip's progress at each, in metres. A fix off the path isn't stored. A trip lost to the garage keeps none from after the first fix of its vehicle's stay there.
  - **A row is written and deleted with its trip**, in the same step as its stop passages. So the two are always of the same derivation.
  - **A changed path changes neither**, as it changes no fingerprint. Both stay of the old path until the nightly run is run by hand over all history, which part 4 already asks for after such a change.
  - On the imported record it holds 6,649 rows and 624,074 fixes: 94 a trip on average, 198 at most, 11 MB.
  - **The spec doesn't name it.** Part 4's "What it writes" and part 8's derived tables say trips and stop passages. The README names it.
- **On the server, before the next nightly run**: `pnpm db:setup`, then `pnpm nightly-run <first> <last>` over all history. The user should know this one.
  - Without the table the run fails and writes nothing.
  - A trip derived before this has no row. It is scored as a ghost bus alone, so without the run by hand the tracked figures would be of the new days only.
- **The replay as a tracked bus**, in `predictor/replay.ts`:
  - A trip is estimated at each of its stored fixes, with the pace at that fix's time, at every stop it reached after the fix.
  - **Up to 10 min ahead or beyond is taken from the estimate itself**: how long after the fix it puts the stop. Part 5 says the horizon is taken from the estimate the map shows.
  - The scored trips are who they were. A trip with no stored fix is still scored as a ghost bus.
  - The pace also reads the trips of the 7 days before the replay's first day, which aren't scored.
  - Nothing new is stored. The p90s are printed, and 54 fits the factors on these estimates.
- **What `pnpm nightly-run` prints** now. Errors have two decimals, where they had one. On the imported record:

  ```
  The replay of 2025-10-10..2026-10-09, each tracked trip as a ghost bus and as a tracked bus, by its arrival error p90:
                                      scored trips  as a ghost bus  tracked, up to 10 min ahead  tracked, beyond  estimates
  Sarı-Kırmızı Ring  in semester             3,161        3.59 min                     0.92 min         2.61 min  show
  Sarı-Kırmızı Ring  out of semester           682        2.46 min                     0.77 min         1.75 min  show
  Kahverengi Ring    in semester               641        1.72 min                     0.83 min         1.79 min  show
  Kahverengi Ring    out of semester            18        1.14 min                     0.71 min         1.96 min  don't show
  Lacivert Ring      in semester               538        2.73 min                     0.86 min         1.95 min  show
  Lacivert Ring      out of semester            17        1.83 min                     0.79 min         1.65 min  don't show
  Mor Ring           in semester               583        3.13 min                     0.94 min         2.43 min  show
  Mor Ring           out of semester           182        2.38 min                     0.79 min         1.68 min  show
  Gri Ring Sabah     in semester               292        3.68 min                     0.95 min         2.74 min  show
  Gri Ring Sabah     out of semester            55        3.62 min                     1.26 min         4.28 min  show
  Gri Ring Akşam     in semester               137        3.10 min                     0.90 min         2.48 min  show
  Gri Ring Akşam     out of semester            28        1.57 min                     0.79 min         1.90 min  don't show
  all                                        6,334        3.25 min                     0.90 min         2.50 min
  The replay took 18 s.
  ```

- **The replay takes 18 to 19 s, where it took 6 to 7, and 770 MB at its peak.** The user should know this one.
  - It scores 8.8 million tracked estimates, from some 600,000 fixes. About 9 s builds the profiles and the pairs, 6 s is the pace and 2 s reads history.
  - The memory is the errors, held until their p90 is taken, and every trip's profile, held because a pace reads its vehicle's trips on other lines. With a 256 MB heap the run fails.
  - I left it: the server has 24 GB, and the run is its own process once a night.
  - The run by hand over all history took 55 s, for 328 service days with a timetable.
- **Compared with the research.** Its figures are those of `research/profile-tuning`, `out/anchor.txt`: the 182-day profile, counted from the latest fix, with the pace, all weeks. Each cell is scored trips, then p90 in minutes up to 10 min ahead and beyond.

  | line and status | research | v1 as built | v1 under the research's conditions |
  | --- | --- | --- | --- |
  | Sarı-Kırmızı in | 3,116 / 1.00 / 2.70 | 3,161 / 0.92 / 2.61 | 3,119 / 1.00 / 2.68 |
  | Sarı-Kırmızı out | 682 / 0.80 / 1.82 | 682 / 0.77 / 1.75 | 682 / 0.80 / 1.78 |
  | Kahverengi in | 599 / 0.85 / 1.77 | 641 / 0.83 / 1.79 | 605 / 0.85 / 1.76 |
  | Kahverengi out | 18 / 0.68 / 1.29 | 18 / 0.71 / 1.96 | 18 / 0.70 / 0.79 |
  | Lacivert in | 518 / 0.89 / 2.03 | 538 / 0.86 / 1.95 | 523 / 0.89 / 2.00 |
  | Lacivert out | 17 / 0.83 / 1.68 | 17 / 0.79 / 1.65 | 17 / 0.78 / 1.64 |
  | Mor in | 581 / 1.00 / 2.49 | 583 / 0.94 / 2.43 | 582 / 1.00 / 2.48 |
  | Mor out | 183 / 0.74 / 1.63 | 182 / 0.79 / 1.68 | 182 / 0.79 / 1.65 |
  | Gri Sabah in | 312 / 1.01 / 2.82 | 292 / 0.95 / 2.74 | 303 / 1.01 / 2.80 |
  | Gri Sabah out | 59 / 1.18 / 3.91 | 55 / 1.26 / 4.28 | 55 / 1.41 / 4.30 |
  | Gri Akşam in | 141 / 0.91 / 2.56 | 137 / 0.90 / 2.48 | 141 / 0.90 / 2.46 |
  | Gri Akşam out | 29 / 0.94 / 5.77 | 28 / 0.79 / 1.90 | 28 / 0.80 / 1.96 |
  | all | 6,255 / 0.96 / 2.60 | 6,334 / 0.90 / 2.50 | 6,255 / 0.96 / 2.57 |

  The last column was measured with a copy of the scoring kept outside the repo, with the three conditions below put back. It is within 0.01 min of the research up to 10 min ahead and 0.03 min beyond, overall and on every line in semester but Gri Akşam beyond, which is 0.10 under.
  - **The research estimated every whole minute, and v1 at each fix.** This is the one that matters: 0.90 and 2.53 at each fix against 0.95 and 2.58 every minute, on the same days. At a whole minute the latest fix is already some seconds old. The backend estimates once per fix too (58), so the replay scores each estimate at the time it is made. A rider reads it until the next fix comes. The user should know this one.
  - **The research's days end on 2026-09-13.** Today's 365 days are 2025-10-10..2026-10-09: 2.50 beyond against 2.53, and no change up to 10 min.
  - **The research took the horizon from the estimate without the pace**, counted from the latest stop passage, so that every variant it compared was scored on the same estimates. v1 takes it from the estimate itself. Put back, counted from the fix, it moves each figure by 0.01: 0.95 and 2.58 become 0.96 and 2.57.
  - **The lines out of semester still differ in the last column**: Gri Sabah, Gri Akşam, Kahverengi beyond and Mor up to 10 min. Those are the cells 52 explained for the ghost bus, by the research's 25–28 September trips and its fallback to the other semester status. I didn't put those two back here, so for the tracked figures that is 52's finding carried over, not measured again.
  - **Kahverengi out of semester beyond 10 min is 1.96 as built and 0.79 under the research's conditions.** Neither says much: of its 18 trips' 3,485 estimates, 13 are beyond 10 min, and 3 of the 1,046 made every minute.
  - **The research scored only a trip whose pool held 8 past trips**, by ticket 06's rule. Scoring only trips whose own profile holds 8 changes the last column by 0.01: 6,204 trips, 0.95 and 2.56.
  - What remains is v1's derivation against the research's extract, with two times per stop where the research had one.
  - **Without the pace** v1 gives 1.15 and 3.24 under the research's conditions, against the research's 1.14 and 3.25. As built it gives 1.08 and 3.15. So the pace takes 17% off the p90 up to 10 min ahead and 21% beyond. The research found 17% and 19%.
- **Tests**: the suite has 541. 10 are on the pace, on made-up trips of three made-up lines: the ticket's example, the weights, the trip so far, the clip, the 5-min rule from that day and from the days before, the earlier trips that day, and the prior's days, line, vehicle and 60 min. 1 is on the tracked estimate, through `profileOf`. 4 are on the replay as a tracked bus, through `nightlyRun` on a test database: the two horizons with the pace, a trip with no fix, the vehicle's earlier trip on another line, and the prior. 2 are on the stored fixes, through `nightlyRun`.
- **The review** found no bug and nothing against the spec. It asked for one test, now there: a trip of a later day never gets into the prior. It also got some names changed. Not changed: the errors are copied once into the list for all lines, and the 10 min is in a field's name, `upTo10Min`, as well as in a number.
- **`GLOSSARY.md` doesn't have "pace", "pair", "prior", "horizon" or "tracked bus".** It has "tracked trip", and says to avoid "bus" in code. The spec and this ticket say "tracked bus", and so do the replay's report and its code. They are the user's to add.
- **Read from the legacy databases**, for the run above: `ring_history` and `ring_archive`, and the backup's `ring_history`, each in full, once and read-only, through `pnpm legacy-import` into a throwaway Postgres in Docker. 1,535,326 rows were read. Nothing of them is in the repo.
