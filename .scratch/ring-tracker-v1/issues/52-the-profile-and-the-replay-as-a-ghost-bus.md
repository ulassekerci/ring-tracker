# 52: The profile, and the replay as a ghost bus

Status: resolved
Blocked by: 51

## What to build

The predictor's base: how long after its departure time a bus usually gets to each stop, learned from past tracked trips. And the nightly check that decides which lines know enough to show estimates.

- **The profile** of a departure is built from the past trips that count for it. Its median is the estimate.
- **The replay** runs every night after the derivation. It walks through the last 365 days, predicts each day from earlier days only, and scores each tracked trip as if its tracker died at departure.
- **Its results** say, per line and semester status, how many trips it scored and whether estimates show.

The pace comes with [53](53-the-pace-and-the-replay-as-a-tracked-bus.md), the range with [54](54-the-range-and-its-factors.md). The live side reads the results from [57](57-estimates-for-departures-that-havent-started.md) on. The backend will build every profile with this same code.

Rules and numbers: [part 5](../spec.md#5-the-predictor), What it learns from, The profile, the first Estimates line, and The replay. Detail: [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md). Python versions are on the `research/profile-tuning` and `research/same-day-adjustment` branches, as a reference.

## Acceptance criteria

The profile:

- [x] It learns from tracked trips only, through their stop passages. In semester and out of semester are learned apart, by `semesters.json`.
- [x] For one departure, the trips that count are the tracked trips of the same line and semester status from the last 182 calendar days. If fewer than 8 of them exist, all of the line's history in that status counts.
- [x] Of those, the trips whose departure is within ±30 min of this one's service time. With fewer than 8, the window widens to the 8 trips nearest in service time, with trips tied at the edge included.
- [x] With no past trips in that status, the departure has no profile and no estimate.
- [x] The profile is, for each stop passage, how long after the departure time those trips got there. Its median is the estimate, and between stops it is read along the route.
- [x] A departure no vehicle has started is estimated at each stop as its departure time plus the profile's median time to the stop.
- [x] No estimate is adjusted by other vehicles' trips that day.

The replay:

- [x] It runs in the nightly run, after the derivation, from scratch, over the last 365 days.
- [x] It predicts each day from earlier days only.
- [x] As a ghost bus, each tracked trip is scored on arrival error at each stop. A trip with no profile isn't scored.
- [x] A new SQL file creates the one table its results go in: per line and semester status, the count of scored trips and whether estimates show.
- [x] A line and semester status starts showing estimates at 30 scored trips and stops only under 20.
- [x] The results are written in the nightly run's transaction.
- [x] Tests on made-up trips cover each profile rule, the walk forward, and a count moving between 19, 20, 29 and 30.
- [x] Run over the imported record, it is compared with the research, and each difference is explained:
  - ghost-bus arrival error p90 is 3.3 min overall, and 3.7 min for Gri Sabah out of semester;
  - Kahverengi, Lacivert and Gri Akşam out of semester have 17–29 scored trips and show no estimates.
- [x] How long the replay takes is reported. The research replays took 7–10 s for a year.

## Comments

Notes for the builder, from reading the research code on 2026-10-07. Nothing here was measured again, so check it before relying on it:

- **The 3.4 min in the comparison may be the old profile's.** It looks like the figure from before the 182-day rule. With the 182-day rule the research seems to give 3.3 min. If your run confirms that, correct the number in the criterion itself.
- **The research code and this ticket differ on a departure with no past trips in its semester status.** The Python falls back to the other semester status. This ticket and the spec say it has no profile. That can explain a difference in the scored-trip counts.

Built on 2026-10-10:

- **The profile is `profileOf` in `apps/backend/src/predictor/profile.ts`.** It takes the history, a service day and a departure, and gives a `Profile`, or none. The backend will call the same function.
  - `toStop(position)` is the median time to a stop, in seconds after the departure time. `estimates(departure time)` is the time at each stop of a departure no vehicle has started. `at(s)` reads it `s` metres along the line's path.
  - "Earlier days only" is inside `profileOf`: a trip of the departure's own service day or a later one never counts. So the replay and the live side can't differ on it.
  - **The last 182 days** are the service days from 182 days before the departure's to the one before it.
  - **The 8 of the first step are counted whatever their service time.** The ±30 min comes after, and the widening picks among the same trips. A pool of 8 or fewer counts whole.
  - No estimate looks at another vehicle's trips that day: a profile takes past days only.
- **How a profile reads between stops.** The spec says only "read along the route", so this follows the research's code. The user should know this one.
  - A time is kept where the derivation takes one: 40 m before each stop along the path, where it is reached, and 40 m after, where it is departed.
  - A stop's estimate is its reached time. The first stop's is its departed time, which is the only one it has.
  - **A stop no counted trip has a time at is read between the timed ones around it**, along the path.
  - **No stop's time is before the time of the one before it.** Two stops' medians can be of different trips, and could otherwise cross.
  - The research kept the first stop's time at the median place of the leave-event. Here it is 40 m along, where the derivation takes it.
- **History is `readHistory` in `predictor/history.ts`**: every tracked trip with at least one stop passage, from `trips` and `stop_passages`.
  - A trip's semester status is what the files say of its service day now. A service day carries it as `inSemester`, by `semesters.json` whichever timetable it has.
  - A trip whose only stop passage is its first stop's would count toward the 8. The research took no such trip. The imported record has none: all 6,646 tracked trips with a stop passage reached a stop. 3 tracked trips have no stop passage, and aren't history.
  - Passages are read by position. The `stop` label isn't checked, which is 31's to decide. A passage at a position the line no longer has is passed over, and trips with no time at a stop the line has give no profile.
- **The replay is `replay` in `predictor/replay.ts`.** The nightly run calls it after its last day is derived, inside its transaction, so a crashed run changes no result. **A run by hand replays too.** The user should know this one.
  - It replays the service days from 365 days before today's to the one that just ended.
  - **A trip is scored when it has a profile and reached at least one stop.** The criteria name only the trip with no profile. One that reached no stop has no arrival error, so it isn't counted either.
  - Its arrival error at a stop is how far the estimate is from when it reached the stop, early or late. The first stop has no reached time, so nothing is scored there.
  - The p90 is printed and not stored. Nothing reads it.
- **The table is `replay_results`**, in `packages/db/521_replay_results.sql`: `line`, `in_semester`, `scored_trips` and `estimates_show`, keyed by the first two. A run replaces all 12 rows.
  - **30 and 20.** The replay starts from scratch but for one thing: a line and semester status whose row said estimates show keeps showing them at 20 or more. So a first run, on an empty table, needs 30. The user should know this one.
- **What `pnpm nightly-run` prints** now: the derivation's report, the replay's, then `The run took N s.` On the imported record, from a first run:

  ```
  The replay of 2025-10-10..2026-10-09, each tracked trip as a ghost bus:
                                      scored trips  arrival error p90  estimates
  Sarı-Kırmızı Ring  in semester             3,161            3.6 min  show
  Sarı-Kırmızı Ring  out of semester           682            2.5 min  show
  Kahverengi Ring    in semester               641            1.7 min  show
  Kahverengi Ring    out of semester            18            1.1 min  don't show
  Lacivert Ring      in semester               538            2.7 min  show
  Lacivert Ring      out of semester            17            1.8 min  don't show
  Mor Ring           in semester               583            3.1 min  show
  Mor Ring           out of semester           182            2.4 min  show
  Gri Ring Sabah     in semester               292            3.7 min  show
  Gri Ring Sabah     out of semester            55            3.6 min  show
  Gri Ring Akşam     in semester               137            3.1 min  show
  Gri Ring Akşam     out of semester            28            1.6 min  don't show
  all                                        6,334            3.3 min
  The replay took 6 s.
  ```

- **It takes 6 to 7 s**, over 6,646 trips of history, against the research's 7–10 s. About 0.75 s is reading the history, and 4.5 s is Sarı-Kırmızı in semester, which builds 3,300 profiles of about 150 trips each.
  - The first version took 16 s. It looked up each trip's passage for each mark, and sorted with a comparing function.
- **Compared with the research.** The research's figures are those of `assets/replay-reruns/out/verdicts.txt` on 2026-09-13, window all. Both columns of v1 below are replays of the same range, to 2026-09-13.

  | line and status | research | v1's rules | v1 under the research's conditions |
  | --- | --- | --- | --- |
  | Sarı-Kırmızı in | 3,116 / 3.67 | 3,119 / 3.68 | 3,119 / 3.68 |
  | Sarı-Kırmızı out | 682 / 2.46 | 682 / 2.46 | 682 / 2.46 |
  | Kahverengi in | 599 / 1.69 | 605 / 1.69 | 599 / 1.69 |
  | Kahverengi out | 18 / 1.29 | 18 / 1.14 | 18 / 1.29 |
  | Lacivert in | 518 / 2.85 | 523 / 2.84 | 518 / 2.84 |
  | Lacivert out | 17 / 2.01 | 17 / 1.83 | 17 / 2.01 |
  | Mor in | 581 / 3.15 | 582 / 3.16 | 580 / 3.16 |
  | Mor out | 183 / 2.31 | 182 / 2.38 | 183 / 2.31 |
  | Gri Sabah in | 313 / 3.74 | 303 / 3.74 | 313 / 3.73 |
  | Gri Sabah out | 59 / 3.71 | 55 / 3.62 | 59 / 3.71 |
  | Gri Akşam in | 141 / 3.19 | 141 / 3.09 | 142 / 3.19 |
  | Gri Akşam out | 29 / 8.72 | 28 / 1.57 | 30 / 8.72 |
  | all | 6,256 | 6,255 / 3.31 | 6,260 / 3.33 |

  Scored trips, then ghost-bus arrival error p90 in minutes. The last column was measured, in a copy of the database, with the three conditions below put back. It is within 3 trips and 0.01 min of the research everywhere. So the three explain the differences, and what remains is v1's derivation against the research's extract.
  - **The research derived 25–28 September 2025, and v1 doesn't.** Those days are out of semester with no entry in `schedule.json`. The research gave them the default timetable. v1 gives them none, so they have no trips. Derived on the default timetable they have 43 tracked trips: 14 of Gri Sabah, 11 of Mor, 10 of Gri Akşam, 5 of Lacivert and 3 of Sarı-Kırmızı. They were the first out-of-semester history. The user should know this one.
    - **Gri Akşam out of semester: 8.7 min in the research, 1.6 min here.** The research's summer profiles were built on those ten September trips, which ran slower than the summer's: 12.5 min to the 11th stop against 9.7. Without them the summer trips are estimated from each other.
    - **Gri Sabah out of semester: 3.7 min on 59 trips in the research, 3.6 min on 55 here.** With the September trips its first out-of-semester day has a profile, so its 4 trips are scored, and the early profiles hold other trips.
    - The smaller out-of-semester differences come from the same days, with the fallback below: Mor's 183 against 182, and Lacivert's 2.0 min against 1.8.
  - **The research fell back to the other semester status**, as the note above says. A status's first day was scored on the other status's profile: Gri Sabah in semester's first 10 trips, Kahverengi out of semester's first 6. Here they have no profile.
  - **The research scored only a trip whose pool held 8 past trips.** That is ticket 06's rule, kept so every profile rule was scored on the same 6,256 trips. Here a trip with one past trip is scored. Kahverengi in semester has 605 against 599, and Lacivert 523 against 518. Kahverengi out of semester has 18 either way: the research scored its first 6 on the other status and passed over the next 6.
  - **Overall p90 is 3.3 min**: 3.31 with v1's rules on the research's range, 3.33 under the research's conditions, and 3.25 on today's 365 days. That confirms the note above, and the criterion now says 3.3.
  - **Kahverengi, Lacivert and Gri Akşam out of semester have 18, 17 and 28 scored trips** and show no estimates, against the research's 18, 17 and 29.
  - **Today's replay differs from the range above by its days only.** The last 365 days are 2025-10-10..2026-10-09. That drops the semester's first 11 days and adds 2026-09-14..2026-10-09, which are in semester from the 28th.
- **A null inside a number array comes back from `postgres` as not a number.** So `readHistory` reads each trip's stop passages as JSON.
- **Elsewhere**:
  - `daysBefore(day, days)` in `data/service-time.ts`, next to `dayBefore`.
  - `around`, the 40 m, is exported from `trips/passages.ts`.
  - `apps/backend/src/printed-table.ts` lays out a printed table. The replay's report was its third copy, so the derivation's and the legacy import's reports use it too.
  - The README's nightly-run part has the replay, the profile's rule and the table.
- **Tests**: the suite has 522, where it had 497. 16 are on the profile, through `profileOf`, on a made-up line of four stops. 8 are on the replay, through `nightlyRun` on a test database: the walk forward, the 365 days, the two statuses, a trip that isn't scored, the count moving 29, 30, 29, 20, 19, 20, 29, 30, a crashed run, a trip derived in the same run, and what is printed.
- **The review** found a crash, now fixed: past trips with no time at a stop the line has gave a profile that couldn't be read, which would have failed the run. It also asked for three of those tests. Not changed: the line id and semester status travelling as two values, and the tests' lists of tables to empty.
- **`GLOSSARY.md` doesn't have "profile", "replay", "semester status", "scored trip" or "arrival error".** The spec and this ticket use them, and so does the code. They are the user's to add.
- **Read from the legacy databases**, for the run above: `ring_history` and `ring_archive`, and the backup's `ring_history`, each in full, once and read-only, through `pnpm legacy-import` into a throwaway Postgres in Docker. 1,534,945 rows were read. Nothing of them is in the repo.
