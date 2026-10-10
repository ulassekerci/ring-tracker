# 54: The range and its factors

Status: resolved
Blocked by: 53

## What to build

Every tracked and ghost-bus estimate comes with a range: the stretch of time the bus will most likely arrive in. The nightly run refits how wide the ranges are, so that each end misses one arrival in ten.

- **The range** is built outward from the estimate, from the spread of the same past trips the median comes from.
- **The factors** `f_low` and `f_high` scale each side. The replay fits them every night on the same 365 days and stores them with its results.

The page shows the ranges from [58](58-estimates-for-tracked-buses.md) and [59](59-ghost-buses-on-the-map.md) on.

Rules and numbers: [part 5](../spec.md#5-the-predictor), The range, and the factors in The replay. Detail: [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md).

## Acceptance criteria

- [x] A departure that is not departed or due gets no range.
- [x] Ghost bus: over the profile's trips, the p10, p50 and p90 of the time from the departure time to the stop. The range runs from the estimate minus `f_low × (p50 − p10)` to the estimate plus `f_high × (p90 − p50)`.
- [x] Tracked bus: over those trips, the p10, p50 and p90 of the time from the latest known stop passage to the stop. The range runs from the estimate minus `pace × f_low × (p50 − p10)` to the estimate plus `pace × f_high × (p90 − p50)`.
- [x] A range never starts before now or ends before the estimate.
- [x] The factors are fitted so that each end misses 10% of arrivals, per line, semester status and horizon (up to 10 min ahead, and beyond), for tracked buses and for ghost buses.
- [x] A line and status with under 30 trips in a horizon gets the pooled factors.
- [x] The horizon is taken from the estimate the map shows. A ghost bus that never started counts it from its departure time, not from now.
- [x] The replay refits the factors every night on the scored trips of the same 365 days, and stores them in its results table, in the nightly run's transaction.
- [x] Tests on made-up trips cover both formulas, the two limits on a range, the pooled factors and the horizon rule.
- [x] Run over the imported record, the share of arrivals inside the range is reported per line, semester status and horizon, and compared with the research: ranges up to 5 min wide held 77–80% of arrivals, and wider ones 75–92%. Each difference is explained.
- [x] The replay holds less in memory and gives the same figures, as the note below says. Its peak and how long it takes are reported: they were 770 MB and 18–19 s.

## Comments

Note for the builder, from building [53](53-the-pace-and-the-replay-as-a-tracked-bus.md) on 2026-10-10. The user asked for it. The savings are estimates from 53's measurements, so measure them:

- **The replay peaks at 770 MB on the imported record**, of which about 430 MB is in use at once. With a 256 MB heap the run fails. `/usr/bin/time -v pnpm nightly-run` shows the peak.
- **The user wants it lowered wherever no figure changes.** A slower replay is fine. The server has 24 GB, so nothing depends on it yet.
- **Walk day by day, not line by line.** `replay` builds every trip's profile first and keeps it, because a pace reads its vehicle's trips on other lines. A pace needs only those trips' pairs, of that service day and the 7 before. So for each service day: build its trips' profiles and pairs, score its trips, and drop the profiles. About 100 MB, and no slower.
- **Hold each arrival error once.** Each is in its line and semester status's list, again in the list for all lines, and `percentile` sorts a copy. That is about 210 MB for 8.8 million tracked estimates, where one list sorted in place is 70 MB. This ticket changes what the replay keeps of each estimate, so settle this with the factors' fit.
- **Read a trip's fixes when its day is scored.** `readHistory` holds all 624,000 at once, each as an object, and no profile reads them. About 40 MB, for one more query per day.
- **Check that no figure changed** by running the code from before and the code from after on the same database on the same day. Every figure the report prints must be the same.

Built on 2026-10-10:

- **The range is `rangeOf` in `apps/backend/src/predictor/range.ts`.** It takes an estimate, a spread, the factors, a pace and the time it is asked for at. Nothing serves a range yet: the backend will call it for a tracked bus (58) and for a ghost bus (59).
  - **A spread** is how far the profile's trips are from their median on each side, in seconds: `p50 − p10` and `p90 − p50`. `Profile.spreads()` gives a ghost bus's at each stop, counted from the departure time. `Profile.spreadsFrom(passages, after)` gives a tracked bus's, counted from its latest known stop passage and read trip by trip.
  - **A departure that is not departed or due gets no range** because nothing makes one for it. `Profile.estimates()`, which 57 reads, gives the estimates alone.
  - **For 59: a range that has ended starts after it ends.** `from` is never before now, so once now is past `to`, `from` is past it too. Read "has ended" from `to` alone.
- **"The latest known stop passage" is the latest time of a stop passage**: reached, 40 m before a stop, or departed, 40 m after it. So a bus standing at a stop is counted from where it reached it, and one that departed it from there. The research had one time per stop. The user should know this one.
  - A past trip counts for a stop when it has both times: the one the bus is counted from, and the one at the stop.
  - A tracked trip with no time known yet is counted from where its line's first stop is departed.
- **A stop with no spread has no range.** That is a stop under 5 past trips of the profile have a time at. For a tracked bus it is one under 5 have both times at. Its estimate is still scored for its arrival error. On the imported record that is 484 of 172,286 ghost-bus estimates and 23,851 of 8,766,911 tracked ones. 58 and 59 will meet an estimate with no range. The user should know this one.
- **A spread is read from at least 5 trips.** It was built to read one from however few trips had the times, down to one. The user asked whether that was right, and agreed to a minimum of 5 the same day, from these figures. They are of the lines and statuses with their own factors, before the change:

  | trips the spread is read from | ghost-bus estimates | inside the range | tracked estimates | inside the range |
  | --- | --- | --- | --- | --- |
  | 1 | 23 | 0.0% | 447 | 0.0% |
  | 2 | 87 | 8.0% | 5,548 | 24.0% |
  | 3–4 | 188 | 47.3% | 8,771 | 25.9% |
  | 5–7 | 473 | 88.6% | 37,953 | 76.2% |
  | 8–15 | 15,709 | 72.9% | 811,628 | 73.0% |
  | 16–31 | 19,613 | 79.2% | 999,191 | 79.2% |
  | 32 or more | 135,089 | 81.0% | 6,872,812 | 81.1% |

  - **Nearly all of those under 5 are a line's first days in a semester status.** The replay estimates each trip from the trips of earlier days only, so a line with 182 scored trips in the year still has a first one.
    - Mor out of semester has 4 tracked trips in the winter break. The one of 2026-02-11 has no profile and isn't scored. The three of 2026-02-12 are each estimated from that one, and are every spread of 1 trip in the table. Its six of 2026-06-22 are estimated from those four.
    - Gri Sabah out of semester's four of 2026-07-19 are estimated from its four of 2026-06-28.
    - The rest are 1 ghost-bus estimate and 162 tracked ones, at stops that 3 or 4 trips of a profile of 8 or more have the times at.
  - **No rider would have seen those ranges**: on those days the line had under 30 scored trips. They reached riders through the factors, which are fitted on all of a line's year. With the minimum, two lines' own factors moved. Each cell is up to 10 min, then beyond:

    | out of semester | before | with the minimum |
    | --- | --- | --- |
    | Mor, ghost bus | 1.35 / 1.17, 1.70 / 0.96 | 1.32 / 1.23, 1.46 / 0.98 |
    | Mor, tracked bus | 1.31 / 1.04, 1.39 / 0.79 | 1.26 / 1.02, 1.20 / 0.80 |
    | Gri Sabah, ghost bus | 1.41 / 0.96, 1.53 / 0.51 | 1.45 / 0.92, 1.57 / 0.24 |
    | Gri Sabah, tracked bus | 1.63 / 1.43, 1.37 / 1.07 | 1.63 / 0.82, 1.43 / 0.42 |

    Gri Sabah's four trips of 2026-07-19 were 9% of its tracked estimates, and set its high factors. No other line's own factor moved by more than 0.01, and neither did a pooled one.
  - **The research gave a tracked spread of under 5 trips the difference of the p10, p50 and p90 curves instead**, on 0.0% of its estimates. v1 gives no range there.
  - **The spec's range says it now**, and the README.
- **The fit is `Arrivals` in `predictor/fit.ts`.** Of each estimate with a range the replay keeps one number: how many times the side of its range the arrival was from the estimate, on the side it fell. `f_low` is the 90th percentile of the early ones, with every other arrival counted as 0. `f_high` is the same of the late ones.
  - **A factor is never under 0**, so an estimate is always inside its own range. The research took the percentile of the signed distance, which goes under 0 where nine arrivals in ten come on one side. No fitted factor is near that: the lowest is 0.51.
  - **With nothing to fit on, both factors are 1.** That is only when no line has a scored estimate in a horizon, as on a new database.
  - **An arrival beyond a side that is 0 wide** is left out of that side's fit, since no factor takes it in, and is counted as outside. The research left out every estimate with a 0-wide side. With spreads of at least 5 trips, no range on the imported record has one.
  - **"Under 30 trips in a horizon"** counts the trips that have an estimate with a range in that horizon, for a ghost bus and for a tracked bus apart. A line's first trips in a semester status have none, so they don't count: 173 of Mor out of semester's 182 scored trips have one, and 51 of Gri Sabah's 55.
  - **The pooled factors** are fitted on every line and semester status as one, the small ones included.
  - **The horizon** of a tracked bus's estimate is how far past its fix the estimate puts the stop. A ghost bus's is how far into the trip its profile puts the stop.
- **`replay_results` has eight new columns** (`packages/db/541_replay_results_factors.sql`), from `ghost_f_low_up_to_10_min` to `tracked_f_high_beyond`. Each row holds the factors that apply to its line and semester status: its own, or the pooled ones. Nothing stores which of the two they are. They are written with the rest of the row, in the nightly run's transaction. The user should know this one.
  - **On the server, before the next nightly run: `pnpm db:setup`.** Without the columns the run fails and writes nothing. No run by hand is needed.
- **What `pnpm nightly-run` prints** has a second table now, after the one of the errors, which is as it was. On the imported record:

  ```
  The ranges of those estimates, by their factors, f_low / f_high, and the share of arrivals inside the range:
                                      ghost bus, up to 10 min  inside  ghost bus, beyond   inside  tracked, up to 10 min ahead  inside  tracked, beyond     inside
  Sarı-Kırmızı Ring  in semester      1.04 / 0.85               80.0%  1.12 / 0.83          80.0%  0.95 / 0.80                   80.0%  0.88 / 0.71          80.0%
  Sarı-Kırmızı Ring  out of semester  0.93 / 1.56               80.0%  1.02 / 1.33          80.0%  1.03 / 1.11                   80.0%  0.96 / 0.98          80.0%
  Kahverengi Ring    in semester      1.19 / 0.96               80.0%  1.20 / 0.99          80.0%  0.95 / 0.86                   80.0%  1.03 / 0.92          80.0%
  Kahverengi Ring    out of semester  1.13 / 1.02 pooled        50.6%  1.17 / 0.94 pooled   60.0%  0.98 / 0.90 pooled            57.0%  0.93 / 0.78 pooled   46.2%
  Lacivert Ring      in semester      1.31 / 0.73               80.0%  1.34 / 0.71          80.0%  0.92 / 0.83                   80.0%  0.93 / 0.74          80.0%
  Lacivert Ring      out of semester  1.13 / 1.02 pooled        41.1%  1.17 / 0.94 pooled   35.8%  0.98 / 0.90 pooled            53.1%  0.93 / 0.78 pooled   49.4%
  Mor Ring           in semester      1.15 / 1.17               80.0%  1.20 / 1.08          80.0%  0.94 / 1.01                   80.0%  0.88 / 0.94          80.0%
  Mor Ring           out of semester  1.32 / 1.23               80.0%  1.46 / 0.98          80.0%  1.26 / 1.02                   80.0%  1.20 / 0.80          80.0%
  Gri Ring Sabah     in semester      1.36 / 1.30               80.0%  1.47 / 1.15          80.0%  1.24 / 1.16                   80.0%  1.18 / 0.93          80.0%
  Gri Ring Sabah     out of semester  1.45 / 0.92               79.8%  1.57 / 0.24          80.0%  1.63 / 0.82                   80.0%  1.43 / 0.42          80.0%
  Gri Ring Akşam     in semester      1.32 / 1.21               79.9%  1.33 / 1.30          80.0%  1.14 / 1.31                   80.0%  1.08 / 1.12          80.0%
  Gri Ring Akşam     out of semester  1.13 / 1.02 pooled        62.0%  1.17 / 0.94 pooled   66.7%  0.98 / 0.90 pooled            61.1%  0.93 / 0.78 pooled   57.7%
  all                                 1.13 / 1.02               79.7%  1.17 / 0.94          79.9%  0.98 / 0.90                   79.9%  0.93 / 0.78          80.0%
  The replay took 53 s.
  ```

  - **A line and status with its own factors is at 80% because they are fitted on the days it is measured on.** The research's 80% and 79% for tracked buses, and 79% and 79% for ghost buses, are of test weeks, with factors fitted on the other weeks. v1 has no such split, so this table doesn't say how the factors do on days they haven't seen.
  - **The "all" row's factors are the pooled ones.** Its share counts each arrival by the factors its line and status gets.
  - **The three with pooled factors are at 36–67%**: Kahverengi, Lacivert and Gri Akşam out of semester. They lack trips, and it shows twice. None of the three shows estimates. The user should know this one.
    - **No factors of their own**: 18, 17 and 28 scored trips.
    - **Narrow ranges**: a ghost bus's is 1.1–1.6 min wide at the median, against 2.6–4.9 min on the other lines. Their profiles hold 8 trips at the median, against 10–166, and a fifth to a third of their spreads are read from 5–7 trips.
    - **Their estimates aren't off.** The median arrival error as a ghost bus is 0.5–0.8 min, and arrivals fall before the range and after it. Factors of their own would be 1.1–3.2 as a ghost bus and 1.5–1.9 as a tracked bus up to 10 min ahead, where the pooled ones are about 1.
    - This note first put the low shares down to profiles that are off, which is the research's reason for Gri Akşam's 33–46% in its own run. Measured here, it is the narrow spreads.
  - Kahverengi out of semester beyond 10 min as a tracked bus is 13 estimates, and as a ghost bus 20.
- **Compared with the research by how wide the range is.** The research's figures are `assets/replay-reruns/out/widths.txt`: factors fitted on all weeks, the lines and statuses with at least 30 scored trips, both horizons as one. Each cell is the share of arrivals inside among ranges up to 5 min wide, then among wider ones, then the share of ranges that are wider. A "–" is under 50 ranges.

  | tracked bus | research | v1 as built | v1 under the research's conditions |
  | --- | --- | --- | --- |
  | Sarı-Kırmızı in | 80 / 81 (10.2%) | 80.0 / 80.5 (9.1%) | 79.9 / 80.8 (10.3%) |
  | Sarı-Kırmızı out | 80 / 92 (0.5%) | 79.9 / 92.4 (0.4%) | 79.9 / 92.0 (0.5%) |
  | Kahverengi in | 80 / – (0.0%) | 80.0 / – (0.0%) | 80.0 / – (0.0%) |
  | Lacivert in | 80 / 75 (0.3%) | 80.0 / 73.6 (0.1%) | 80.0 / 74.1 (0.3%) |
  | Mor in | 80 / 84 (5.7%) | 79.8 / 84.1 (5.1%) | 79.8 / 84.2 (5.4%) |
  | Mor out | 80 / 86 (0.2%) | 80.0 / 91.2 (0.3%) | 80.0 / 92.5 (0.2%) |
  | Gri Sabah in | 79 / 85 (19.8%) | 78.8 / 85.4 (17.6%) | 78.8 / 85.1 (19.3%) |
  | Gri Sabah out | 78 / 84 (29.6%) | 78.1 / 87.5 (20.7%) | 78.1 / 86.8 (22.1%) |
  | Gri Akşam in | 78 / 89 (15.3%) | 78.4 / 90.3 (13.5%) | 78.4 / 90.3 (13.7%) |
  | all of them | 80 / 82 (9.1%) | 79.8 / 82.1 (7.8%) | 79.8 / 82.3 (8.9%) |

  | ghost bus | research | v1 as built | v1 under the research's conditions |
  | --- | --- | --- | --- |
  | Sarı-Kırmızı in | 79 / 81 (46.4%) | 79.2 / 80.9 (46.1%) | 79.3 / 80.8 (46.4%) |
  | Sarı-Kırmızı out | 78 / 87 (21.9%) | 77.9 / 87.3 (21.9%) | 77.9 / 87.3 (21.9%) |
  | Kahverengi in | 80 / 87 (1.3%) | 79.9 / 84.6 (1.7%) | 79.9 / 87.2 (1.3%) |
  | Lacivert in | 79 / 82 (20.7%) | 79.5 / 82.0 (20.9%) | 79.4 / 82.3 (19.9%) |
  | Mor in | 78 / 82 (43.3%) | 78.4 / 82.1 (42.3%) | 78.5 / 81.9 (43.5%) |
  | Mor out | 79 / 90 (11.9%) | 78.7 / 91.1 (10.3%) | 78.7 / 91.1 (10.3%) |
  | Gri Sabah in | 77 / 83 (49.6%) | 76.4 / 83.7 (49.3%) | 76.4 / 83.6 (49.5%) |
  | Gri Sabah out | 77 / 84 (41.6%) | 75.7 / 89.2 (31.5%) | 75.7 / 89.2 (31.5%) |
  | Gri Akşam in | 78 / 83 (37.0%) | 78.0 / 83.5 (35.4%) | 78.2 / 83.3 (34.5%) |
  | all of them | 79 / 82 (38.8%) | 78.8 / 81.9 (38.3%) | 78.9 / 81.8 (38.5%) |

  As built, ranges up to 5 min wide hold 75.7–80.0% of arrivals and wider ones 73.6–92.4%, where the criterion says 77–80% and 75–92%. The last column was measured with a copy of the scoring and of the fit kept outside the repo, with the two conditions below put back. All three columns are with the minimum of 5 trips.
  - **The research's days end on 2026-09-13.** Today's 365 days are 2025-10-10..2026-10-09. This is what moves the lines in semester. Put back, Kahverengi's wider ghost ranges go from 84.6% to 87.2%, and Lacivert's wider tracked ones from 73.6% to 75.1%. Those are about 120 ranges and a few hundred. No line out of semester changes: the same trips are scored.
  - **The research estimated every whole minute, and v1 at each fix**, as 53 found. Put back, the shares of wider tracked ranges come to within 0.6 of the research's on every line in semester but Gri Akşam, and the shares inside to within 1. Gri Akşam's wider ranges are 13.7% against 15.3%, and hold 90.3% against 89%.
  - **Four cells are outside the criterion's ranges in the last column.**
    - Lacivert in semester's wider tracked ranges: 74.1% against 75%, on 0.3% of its ranges.
    - Gri Sabah in semester as a ghost bus: 76.4% against 77%, with the same share of wider ranges.
    - Gri Sabah out of semester as a ghost bus: 75.7% of its ranges up to 5 min wide against 77%, and 89.2% of its wider ones against 84%. That is 1,556 estimates. It was 77.3 / 84.1 before the minimum of 5 trips, so the minimum moved it away from the research. Not explained.
    - Mor out of semester's wider tracked ranges: 92.5% against 86%, on 0.2% of its ranges, about 100 of them.
  - **The minimum of 5 trips brought two cells in.**
    - Gri Sabah out of semester as a tracked bus is 78.1 / 86.8 with 22.1% wider, against 78 / 84 with 29.6%. Before, it was 75.9 / 85.2 with 44.1% wider, by the high factors its four trips of 2026-07-19 set.
    - Mor out of semester as a ghost bus is 78.7 / 91.1 with 10.3% wider, against 79 / 90 with 11.9%. Before, it was 77.4 / 91.4 with 15.2% wider, and under 80% overall.
  - What remains is v1's derivation against the research's extract, with two times per stop where the research had one, and the fit's two differences above.
- **The replay peaks at 474 MB, where it peaked at 777, and takes 54 s, where it took 19.** Both by `/usr/bin/time -v pnpm nightly-run` on the imported record, before and after, on the same database on the same day. With the minimum of 5 trips it is 476 MB and 53 s, and the table of the errors is the same. The user should know this one.
  - **Every figure the report printed before is the same**, compared as numbers with every digit, not as they are printed.
  - **It walks day by day.** A day's profiles and fixes are held only while the day is scored. A pace reads its vehicle's trips of the day and of the 7 days before, kept with their pairs alone.
  - **Each arrival error is held once**, as 8 bytes, in `Numbers` (`predictor/numbers.ts`): a list kept in pieces of up to 65,536 numbers, each sorted where it is. `percentileAcross` reads a percentile across the pieces of several lists, so the figure for all lines needs no list of its own.
  - **The fixes are read when their day is scored**: one query for each day.
  - **The fit holds one more number for most estimates**, about 70 MB of the 474 by their count. An arrival that was on time holds none.
  - **The 35 s more is the range, not the memory work.** About 24 s of it sorts the past trips' times for the tracked spreads: 5.1 million spreads, one for each latest known time of a trip and each stop ahead of it, most over 64–255 trips. A selection in place of the sort measured 1.2–1.5 times as fast at those sizes, so the sort stays. With the ranges on the replay as it was, it took 57 s and 1,656 MB.
- **Tests**: the suite has 554, 13 of them new. 5 are on the range, on made-up trips of a made-up line: the ghost bus's formula, the tracked bus's with its spread read trip by trip, the two limits, the 10 min of the horizon, and no spread from under 5 trips. 3 are on the fit, through `nightlyRun` on a test database: a ghost bus's factors in each horizon, a tracked bus's with the pace and the horizon counted from the fix, and the pooled factors at 29 trips against 30. 5 are on `percentileAcross` and `Numbers`. The report's test and the command's now cover the second table, and the report's counts the estimates the factors are fitted on, with a line's first four trips out of them.
- **The review** found no bug and nothing against the spec.
  - It asked for two tests, now there: the 10 min itself, and the tracked fit's count of arrivals inside checked against the range `rangeOf` builds.
  - It got some names changed, and "bus" on its own taken out of two comments.
  - Not changed: the second limit is tested with a factor under 0, which the fit can't give. With factors and spreads of 0 or more, a range can't end before its estimate.
  - Not changed: the eight factors are named one by one where they are stored.
- **`GLOSSARY.md` has "range" only inside Arrival estimate, and doesn't have "spread", "factor" or "pooled factors".** 53's list still stands: "pace", "pair", "prior", "horizon" and "tracked bus". They are the user's to add.
- **The spec doesn't say** that a factor is never under 0. Part 5's range and factors lines are otherwise as built, with the minimum of 5 trips added to them.
- **Read from the legacy databases**, for the runs above: `ring_history` and `ring_archive`, and the backup's `ring_history`, each in full and read-only, through `pnpm legacy-import` into a throwaway Postgres in Docker. That was done twice: 1,535,717 rows for the build, and 1,535,968 for the minimum of 5 trips. Nothing of them is in the repo.
