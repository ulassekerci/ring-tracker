# 50: Stop passages

Status: resolved
Blocked by: 48

## What to build

For each tracked trip, when the bus reached and departed each stop of its line. These times are all the predictor learns from.

The derivation command writes them next to the trips, for the same date range. The live side will run the same rule on today's trips ([58](58-estimates-for-tracked-buses.md)), so it works fix by fix.

Rules and numbers: [part 4](../spec.md#4-derivation), Stop passages; a fix's time in [part 3](../spec.md#3-the-record). Detail: [What is a trip's stop passage at its first stop?](26-first-stop-passage.md), [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md), [Which stops and passages get an arrival row?](25-arrival-estimate-stops.md). A Python version of the first-stop rule is on the `research/first-stop-passage` branch, as a reference.

## Acceptance criteria

- [x] A new SQL file creates the stop-passages table: one row per trip and position in its line's stop order, with a reached and a departed time.
- [x] A stop the line visits twice gets two passages. The stop two sections share is one.
- [x] Reached is the moment the bus passes 40 m before the stop along the route, departed the moment it passes 40 m after. Both are interpolated in time between the two fixes around them.
- [x] A fix's time is `timestamp` minus `ago` where the row has `ago`, and `timestamp` otherwise.
- [x] A passage is dropped when the fixes around it are over 60 s apart. The trip's other passages stay.
- [x] The first stop has only a departed time: the moment the bus gets 40 m from the stop's point, straight-line.
  - It takes the vehicle's fixes within 150 m of the first stop right before the leave-event.
  - It picks the last one within 40 m of the stop's point and the fix after it, and interpolates in time between them.
  - Over 60 s apart, the passage is dropped. With no fix within 40 m, the trip has no first-stop passage.
- [x] The last stop has only a reached time: the trip's arrival.
- [x] A lost trip keeps its passages up to where it was lost.
- [x] The derivation command writes the passages of the days it derives in the same transaction as their trips, replacing what was there.
- [x] Fed one fix at a time, the rule gives the same passages as when run over the whole trip.
- [x] Tests cover: an interpolated passage, a dropped one, a stop visited twice, `havacilik` timed on the way back, a first stop with no fix within 40 m, and a lost trip.
- [x] Run over the imported record, it is compared with the research, and each difference is explained:
  - the first-stop passage is bracketed within 60 s on 99.1% of `a2Metro` trips, 99.1% of `a1Kapisi` trips and 97.8% of `doguYurtlar` trips;
  - it comes about 40 s before the leave-event;
  - the 60 s rule drops about 0.2% of the passages between the first and last stop.

## Comments

Built on 2026-10-10:

- **The rule is in `apps/backend/src/trips/passages.ts`**, which is new, and `Trips` feeds it.
  - `StopPassages` holds one trip's stop passages. It takes the fixes the trip's projection kept, one at a time.
  - `FirstStopWait` holds a vehicle's fixes by a first stop, and times the first stop of the trip that starts there.
  - A tracked trip has `passages`, in its line's stop order.
- **The table is `stop_passages`**, in `packages/db/501_stop_passages.sql`: `trip_id`, `position`, `reached_at`, `departed_at`. The user should know this one.
  - `position` counts from 0, the line's first stop. There is no stop column: the stop is the one at that position in the line's stop order in `data/`.
  - A row needs one of its two times, by a check. A stop with neither has no row.
  - `trip_id` refers to `trips (id)` with `on delete cascade`. The derivation's delete of a day's trips takes their stop passages with it, and the new ones are written in the same transaction.
- **The 60 s rule drops a time, not a whole passage.** The user should know this one.
  - The ticket says "a passage is dropped when the fixes around it are over 60 s apart". Reached and departed each have two fixes around them, and often not the same two. A time isn't given when its own two are over 60 s apart, and the stop's other time stays.
  - So a stop between the first and the last can have a row with one time. Of the 167,174 such rows in the imported range 276 do: 170 have a reached time alone and 106 a departed time alone. 80 of the 170 are the last row of a lost trip: it was lost at that stop.
  - The research counted the same way: its 0.20% is of times.
- **"The two fixes around" a time are fixes the projection kept.** The user should know this one. A fix it didn't keep, off the route, is passed over: it gives no place, and doesn't count for the 60 s.
- **A time is as far into its two fixes' time as its place is into their way**: along the path for a stop between the first and the last, and straight-line from the stop's point for the first stop.
- **The first stop**:
  - A vehicle's wait by a first stop is its fixes within 150 m of it, one after another, in one listing. The fix that ends it is the leave-event.
  - The time is taken between the wait's last fix within 40 m of the stop's point and the fix after it. That one may be the leave-event's own, or one still within 150 m.
  - A fix of the listing before doesn't count, unless a blind spot closed that listing. The leave-event rule already reads that fix then.
  - It is the row at position 0. A trip with no first-stop passage has no row there.
- **The last stop's row** has the trip's arrival as its reached time. The fix that arrives times the stops before it too, as any kept fix does.
- **A lost trip keeps what it had.** One that resumes goes on with them. The stops it passed while unlisted have no times when the fixes either side of the closed listing are over 60 s apart. That is the 60 s rule, and nothing new.
- **A trip lost to the garage keeps no time from after the first fix of its vehicle's stay there.** The user should know this one.
  - The garage rule has a vehicle in the garage from its stay's first fix, and knows it 2 min later. Until then the trip is followed, and a fix inside the garage can time `garajlar`. Sarı-Kırmızı and both Gri lines pass it by the garage's edge.
  - So a time that was given can go a few minutes later, as a start can be taken back. The live side will see that. Nothing else takes a given time back.
  - It didn't happen in the imported range: no time there is after such a fix.
- **Fed one fix at a time**: a test derives the record again after each fix of a trip. Each run gives the whole trip's stop passages up to that fix. Before the start confirms there is no trip, so none.
- **What it prints** hasn't changed. Over the imported range, from this ticket's import into a throwaway Postgres in Docker:

  ```
  2025-09-25..2026-09-13: 316 service days with a timetable, 38 with none.
                     departures  tracked  arrived  lost  ghost bus  blind
  Sarı-Kırmızı Ring       5,352    3,846    3,695   151      1,506      0
  Kahverengi Ring           984      636      630     6        348      0
  Lacivert Ring             820      550      543     7        270      0
  Mor Ring                1,528      768      753    15        760      0
  Gri Ring Sabah            851      372      350    22        479      0
  Gri Ring Akşam            390      176      134    42        214      0
  all                     9,925    6,348    6,105   243      3,577      0
  ```

  - It takes 44 s, and writes 179,571 stop-passage rows for the 6,348 tracked trips. The record held 742,383 observations and 4,386 listings, the same before and after.
  - 6,292 trips have a first-stop row. All 6,105 arrived trips have a last-stop row, with the trip's arrival.
  - No row has a departed time before its reached time, and no trip has a time earlier than one at a stop before.
- **The first stop, next to the research**, on the trips from 2026-02-08, which is the range it counted:

  | first stop | trips here | with a passage | in the research | leave-event after it, p10 / p50 / p90 s | in the research |
  |---|---|---|---|---|---|
  | `a2Metro` | 2,614 | 2,590, 99.1% | 99.1% of 2,613 | 24 / 38 / 52 | 24 / 38 / 52 |
  | `a1Kapisi` | 842 | 834, 99.0% | 99.1% of 843 | 23 / 33 / 47 | 23 / 33 / 47 |
  | `doguYurtlar` | 315 | 307, 97.5% | 308 of 315, 97.8% | 25 / 43 / 53 | 25 / 43 / 53 |

  - The departed time comes 21, 29 and 30 s after the departure time at p50, as in the research.
  - **The research counted ticket 11's tracked trips**, the list of an earlier start rule. That list isn't in the repo, so the two can't be put side by side trip by trip. By line, Sarı-Kırmızı has 2,324 of 2,347 with a passage, Gri Sabah 182 of 182 and Kahverengi 354 of 358, all as in the research. Three lines differ, by one trip each.
  - **Gri Akşam, 84 of 85 here and 84 of 84 there.** The trip more here is the 20:30 of 2026-02-08 by 06 DF 8063, a lost trip. Its two fixes are 150 s apart, so it has no passage.
  - **Mor, 480 of 484 here and 481 of 485 there.** Four have none in both. Here their fixes are 278, 344, 61 and 254 s apart, and the research's longest is 344 s too. By the counts, the trip fewer here had a passage there.
  - **Lacivert, 307 of 315 here and 308 of 315 there.** The research has the 18:00 of 2026-06-10 as a trip, with a passage: 06 FZ 9974 waited at `doguYurtlar`. 49 made that departure a ghost bus. By the counts, one other Lacivert trip is on the list here and wasn't on ticket 11's, and it has no passage. Which one it is can't be told without that list.
  - **Why a trip has none**, from 2026-02-08:
    - `a2Metro`, 24: 15 with no fix within 40 m, and 9 with fixes over 60 s apart.
    - `a1Kapisi`, 8: all over 60 s apart.
    - `doguYurtlar`, 8: 6 over 60 s apart, at 107 to 232 s, and 2 with no fix within 40 m. One is the 19:00 of 2026-03-30, whose listing opened 31 s before the leave-event with its first fix 50 m out. The other is the 18:00 of 2026-04-03, a vehicle passing by 55 m out.
  - **Before 2026-02-08**, which the research counted apart: `a2Metro` 1,772 of 1,780, 99.6%, `a1Kapisi` 556 of 562, 98.9%, `doguYurtlar` 233 of 235, 99.1%. The p50 before the leave-event is 39, 34 and 46 s, as in the research. It counted a few more trips there: the days `data/` gives no timetable, as in 48.
  - **Over the whole range** 6,292 of 6,348 trips have one: `a2Metro` 4,362 of 4,394, `a1Kapisi` 1,390 of 1,404, `doguYurtlar` 540 of 550. Of the 56 without, 36 have fixes over 60 s apart and 20 no fix within 40 m.
- **The 60 s rule, next to the research.** The user should know this one: the research's 0.2% left some trips out.
  - Over every tracked trip it drops 1,635 of 335,707 times between the first and last stop, 0.49%, on 243 of 6,348 trips, 3.8%.
  - In the research's spring and summer it is 1,113 of 187,309, 0.59%, on 126 of 3,529 trips. The research has 0.20% on 2.4% of trips.
  - **The research left out trips whose fixes fit the path poorly**: under 90% of the path within 50 m of the trip's fixes, or over 10% of its fixes over 80 m off the path. With the same check on the trips here:

    | period | times dropped here | in the research | trips with one here | in the research |
    |---|---|---|---|---|
    | fall, to 2025-11-02 | 0.21% | 0.21% | 4.2% | 4.1% |
    | fall, from 2025-11-03 | 0.18% | 0.14% | 3.9% | 3.1% |
    | spring | 0.28% | 0.24% | 2.9% | 2.8% |
    | summer | 0.09% | 0.05% | 1.3% | 1.0% |
    | spring and summer | 0.23%, 428 of 183,660 | 0.20% | 2.5%, 86 of 3,419 | 2.4% |
    | all four | 0.22% | 0.18% | 3.1% | 2.8% |

  - The few hundredths left weren't traced trip by trip. The research's trip list is older than 48 and 49, and its code isn't the code here.
  - **The 110 poor-fit trips of spring and summer hold 685 of the 1,113.** 80 of them are lost trips and 30 arrived. 103 fail on how much of the path their fixes cover, as a lost trip does, and a trip with a long silence in it. The rule here drops the times across a silence and keeps the trip's others.
  - **Where the 1,113 are**: in 249 pairs of fixes over 60 s apart. 216 have no fix between them, with 727 times. 23 have fixes between that the projection kept none of, 180 times. 10 have a listing that closed between, a lost trip that resumed, 206 times.
  - The silences are in the legacy rows: the same fix is served again for minutes, and then the vehicle is somewhere else. The Sarı-Kırmızı 09:40 of 2026-02-16 has one of 137 s, across 4 times.
- **What was read from the legacy databases**: the three tables in full, by `pnpm legacy-import` into the throwaway Postgres. And the `ring_history` and `ring_archive` rows of one vehicle around each of 390 long pairs of fixes, with the two tables' column lists, to see what the silences are. Nothing of them is in the repo.
- **Tests**: 466 in the whole suite. 18 are new, in `apps/backend/src/derivation/derive.test.ts`, on made-up records as before: they derive a record and read the two tables.
- **After the code review**:
  - One fault was found and fixed, with two tests: the trip lost to the garage, above. It kept the times its fixes inside the garage gave in the stay's first 2 min.
  - "Bus" went from the table's comment and the new tests, for "vehicle" and "trip". The table's comment now says a stop between the first and the last can lack a time.
  - A leave-event is now the fix that ends a vehicle's wait by a first stop. The rule found the first stop twice before, once for the leave-event and once for the wait, and the start read the wait without asking whose stop it was. The imported range derives the same after it, row for row: 9,925 trips and 179,571 stop passages.
  - A trip's stop passages are kept in stop order when one is opened, where it used to hold only because no two stops are under 80 m apart.
  - Left as they are:
    - "Wait" for a vehicle's fixes by a first stop isn't in the glossary. The glossary's expected vehicle "waits" at its first stop, and "stay" is the garage's word.
    - The derivation matches a trip's id back by its line and departure time, since nothing promises the rows come back in the order they went in.

Changed on 2026-10-10, on the user's decision:

- **`stop_passages` has a `stop` column**, next to `position`: the id of the stop at that position in the line's stop order, as `data/` had it when the row was derived. It is `text not null`.
  - `position` is still the key. A stop's id can't be: every line ends at the stop it starts from, and Sarı-Kırmızı passes `makine`, `endustri`, `yuva` and `mimarlik` twice.
  - The column is a label. Nothing reads it yet, and nothing checks it against the files. A row whose `stop` isn't the stop at its `position` in today's files was derived with another stop order. Whether the backend should look for that when it loads history is 31's to decide.
  - A renamed stop id leaves the old id in the rows until their days are derived again, as a renamed line id does in `trips`.
- **`501_stop_passages.sql` was edited in place.** It had been applied to throwaway databases only, and isn't pushed.
- **Storage**, measured on 179,571 made-up rows of the same shape, the count the imported range gives: 13 MB a year without the column and 15 MB with it, the primary key's index included.
- **Tests**: the suite still has 466. The stop-passage tests now read each row's `stop` from the table, where they looked it up in `data/` before.
