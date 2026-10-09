# 49: Rejecting and confirming a start

Status: resolved
Blocked by: 48

## What to build

The last two steps of the start rule, so that a vehicle driving past a first stop on another line's road, or pulling out and going back to the garage, doesn't become a trip.

- **Step 4, road geometry**, can only reject a start. It reads which line's road the vehicle takes away from the first stop.
- **Step 5, confirm**: the vehicle's progress along the route passes the line's 3rd stop within 25 min.

Example: a vehicle pulls away from `a2Metro` at 16:39, inside the 16:40 Sarı-Kırmızı's window.

- **It passes `boteOutbound` at 16:41.** The start confirms and the 16:40 is a tracked trip.
- **It drives into the garage at 16:44 and stays.** The start is taken back, and the 16:40 is a ghost bus.

The derivation runs these steps as the live side will ([55](55-tracked-buses-on-the-map.md)): a start stands from its leave-event and is taken back on evidence. The one difference is a start that never confirms and was never taken back. The live side keeps it, and the derivation declines it.

Rules and numbers: [part 4](../spec.md#4-derivation), Starts steps 4–5 and the lines under them, and Trips; [part 6](../spec.md#6-live-rules), A start, and a start taken back. Detail: [How is a start's line decided without upstream colors?](18-start-line-without-colors.md), [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md). Python versions are on the `research/progress-confirm` and `research/live-start-declined` branches, as a reference.

## Acceptance criteria

Step 4:

- [x] It runs only where another line running that day passes within 150 m of this first stop. Gri Sabah and Gri Akşam count as one line.
- [x] It takes the plain distance from each following observation to each running line's continuation sections: the sections the line drives away from this stop on. At `doguYurtlar` Sarı doesn't count and Kırmızı does. This is distance to the path, not the projection.
- [x] The first fix within 80 m of exactly one line and over 150 m from every other decides. If that line isn't the candidate, the start is rejected. It never picks another line's departure.
- [x] Scanning stops when the vehicle comes back within 200 m of the first stop.

Step 5:

- [x] A start confirms when the vehicle's progress along the line's route passes the line's 3rd stop, within 25 min, and before the vehicle is in the garage or back within 200 m of the first stop.
- [x] No fix is needed at the stop: with one fix before it and one after, the start confirms on the later fix.
- [x] It follows a trip across a resume.

What the derivation stores:

- [x] A start that step 4 rejects makes no trip, whenever the rejection comes.
- [x] A start whose vehicle is in the garage, or back within 200 m of the first stop, before it confirms makes no trip.
- [x] A departure whose start was taken back can be started again, by any vehicle.
- [x] A start that never confirms, and was never taken back, is declined: no trip.
- [x] A start that loses its listing before it confirms and never resumes isn't a trip, and its departure is a ghost bus.
- [x] Tests on made-up records cover each of these, and a start at `doguYurtlar` inside a Lacivert window whose vehicle follows Kırmızı's road where the two part.
- [x] Run over 2025-09-25..2026-09-13 of the imported record, it is compared with the research's last table: 6,393 starts, 6,392 tracked of 10,061 departures, and leave-event to confirm p50 1.6, p90 2.4 and max 12.5 min. Each difference is explained.

## Comments

Built on 2026-10-09:

- **Steps 4 and 5 are in `Trips`**, in `apps/backend/src/trips/trips.ts`. They read each fix of a trip that is underway, from the leave-event's own fix on. `roads.ts`, next to it, is new and holds step 4's geometry.
  - A start still stands from its leave-event. It holds its departure and keeps its vehicle from starting another, as 55 needs.
  - A tracked trip has `confirmedAt`, the time of the fix that confirmed it.
  - `Trips.settled(time)` gives a day's trips as they are stored. It replaces `Trips.trips(time)`, which only the derivation called. 55 needs the other reading, a start that stands whether it has confirmed or not, and adds it then.
- **A start is taken back on three things**: its vehicle is in the garage before it confirms, its vehicle is back by the first stop before it confirms, or step 4 rejects it. Its departure can then be started again, by any vehicle, and its vehicle is on no trip.
- **A start that doesn't confirm holds its departure until it is taken back.** The user should know this one.
  - Another vehicle's leave-event in the meantime is no start, and nothing brings it back when the first start goes.
  - This is the ticket's "as the live side will", and part 6's "Not taken back: a listing that ends before the start confirms". The research's nightly model did otherwise: a start it turned down never held its departure.
  - It costs two trips in the imported range, both driven by another vehicle:
    - **Mor 23:10 on 2025-10-08.** 06 GE 5354's listing closed at its leave-event, 23:07:33, and never opened again. Its start is declined. 06 DF 8064, listed 4 s later, left `a1Kapisi` at 23:10:17, which is no start. The departure is stored as a ghost bus.
    - **Lacivert 18:00 on 2026-06-10.** 06 DN 6789, a Sarı-Kırmızı bus passing through, started it at 17:58:19 and step 4 rejected that 8.5 min after. 06 FZ 9974 left `doguYurtlar` at 18:01:00, which is no start. A ghost bus.
  - A start that has lost its listing can still be taken back, by the garage and at the first fix of its vehicle's next listing, below. Past that fix nothing takes it back any more: its trip is over, and no later fix of its vehicle is read for it. Its departure stays held to the day's end. The code review asked whether a later stay in the garage, or a return to the first stop, should free it. Part 6 says a closed listing doesn't take a start back, so it is left as it is, and it is the user's call.
- **25 min without confirming changes nothing by itself.** The start stands, holds its departure, and is declined at the day's end.
- **The derivation declines in `Trips.settled`.** A start that never confirmed is no trip, and its departure is stored as one no vehicle started. The user should know this one: that is blind where a blind spot overlaps it, and a ghost bus otherwise. The ticket says a ghost bus.
- **"Back by the first stop" is within 200 m once the vehicle has been over 200 m from it, and within 150 m before that.** The user should know this one.
  - The ticket says only "back within 200 m". A leave-event is a fix over 150 m out, so a vehicle 160 m out and then 190 m out would be back on its second fix.
  - Before it has been over 200 m out, a vehicle is back when it is within 150 m again: at the stop. The research does the same.
  - An arrival and a resume ask the same thing now. For an arrival nothing changes: a trip that confirmed has been over 200 m out.
  - A start whose listing closed before it confirmed is taken back too, when its vehicle's next listing opens within 15 min and has it back by the first stop. A trip that had confirmed has arrived there, unseen, and stays lost, as in 48.
- **In the garage before it confirms**:
  - The garage is decided by the clock, as in 48: 2 min after the stay's first fix, at the next row's poll time. So a start is taken back a few minutes after the research's model fails it, at the same starts.
  - A start whose listing closed before it confirmed is taken back too, once its vehicle's stay has lasted 2 min. A stay goes on while unlisted.
  - A start that confirmed on a fix of the stay itself is taken back: the vehicle was in the garage from the stay's first fix. This happens when the tracker is silent for minutes and the next fix is by the garage's edge, where Sarı-Kırmızı's path passes on its way back, 12 km along.
- **Where step 4 runs**: a line passes a first stop when one of its sections lists the stop. The user should know this one.
  - It isn't measured. On the files as they are the two agree on all 18 pairs of a line and a first stop: a line that lists the stop passes within 5 m of it, and the nearest that doesn't is 544 m away.
  - Nothing checks that at load.
- **A line's continuation sections at a first stop** are its sections that list the stop, but for one that ends at it. Each counts whole, with the road before the stop where the stop is in its middle.
- **Gri Sabah and Gri Akşam are named in the code by their ids**, `gray-day` and `gray-night`, in `roads.ts`. The user should know this one. It is as Lacivert's `blue` in `trips.ts`: a renamed id in `lines.json` would drop the rule without a word.
- **Step 4 reads a trip's fixes for as long as the trip is underway.** The user should know this one.
  - It stops at the first fix that decides, when the vehicle is back by the first stop, and when the trip ends.
  - It has no 40 min limit. The research had one, and stopped at the listing's end.
  - It goes on across a resume. At the first fix of the vehicle's next listing it reads the fix whether or not the trip resumes there: a fix off the line's path is where another line's road shows.
  - After a trip that didn't resume, no later fix is read.
- **Nothing confirms a Lacivert start by its road.** Mor drives Lacivert's road from `doguYurtlar`, so on a day Mor runs no fix is on Lacivert's road alone. Step 4 only ever rejects there, on Kırmızı's road.
- **Step 5 reads the trip's own projection**: the start confirms at the first fix whose progress is at or past the 3rd stop's place, within 25 min of the leave-event.
  - The leave-event's own fix is read. 10 trips in the imported range confirm on it: the first fix after a gap is already past the 3rd stop.
  - A vehicle standing at the 3rd stop is within a metre of the stop's place, and under a metre decides whether it confirms there or on its next fix. See the confirm times below.
- **What it prints**, over the imported range, from today's import into a throwaway Postgres in Docker:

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

  - It takes 33 s. The record held 742,015 observations and 4,385 listings, the same before and after.
  - That is 19 fewer tracked than 48 stored, all of them lost trips there. 13 starts were taken back, and the departure of one was started again. 7 were declined.
  - By line: Sarı-Kırmızı 8, Mor 8, Kahverengi 1, Lacivert 1, Gri Akşam 1.
- **Next to the research's last table**, with the default timetable on the five service days it counted and `data/` gives none, as in 48:

  | line | departures | tracked here | in the research | confirm here, p50 / p90 / max min | in the research |
  |---|---|---|---|---|---|
  | Sarı-Kırmızı | 5,404 | 3,849 | 3,848 | 1.6 / 2.2 / 13.1 | 1.6 / 2.2 / 12.5 |
  | Kahverengi | 996 | 636 | 636 | 2.3 / 3.1 / 4.3 | 2.3 / 3.1 / 4.3 |
  | Lacivert | 830 | 555 | 556 | 1.5 / 2.0 / 3.0 | 1.5 / 2.2 / 3.0 |
  | Mor | 1,542 | 779 | 780 | 1.9 / 2.6 / 3.6 | 1.9 / 2.6 / 3.6 |
  | Gri Sabah | 884 | 386 | 386 | 1.4 / 1.8 / 3.0 | 1.4 / 1.8 / 3.0 |
  | Gri Akşam | 405 | 186 | 186 | 1.4 / 1.7 / 2.5 | 1.4 / 1.7 / 2.5 |
  | all | 10,061 | 6,391 | 6,392 | 1.6 / 2.4 / 13.1 | 1.6 / 2.4 / 12.5 |

  - **The research's own code was run again**, on a fresh extract of the legacy rows, and gives its table to the number: 6,393 starts, 1 of them on no departure, 6,392 tracked of 10,061. So the departures could be compared one by one. 6,389 are tracked in both, each by the same vehicle at the same leave-event. Five differ.
  - **Two more here, both Sarı-Kırmızı 15:40 by 06 DV 5326**, on 2025-12-09 and 2026-01-16. The listing closed before the 3rd stop and the trip resumed further on, where it confirmed, 13.1 and 10.7 min after the leave-event. The research's model didn't follow a resume and failed both at the closed listing. The 13.1 min is the new longest. The research's 12.5 is the next one here.
  - **One fewer, Sarı-Kırmızı 09:40 on 2025-10-31.** The user should know this one.
    - 06 DN 6789 stood at `a2Metro` when its listing closed at 09:40:04. It was listed again at 09:48:28, 2.6 km along. Both listed vehicles were silent in between.
    - The research takes that silence for a coverage outage and reads a leave-event across it. The import writes no blind spots (47), so here the new listing's first fix has no fix before it, and there is no leave-event.
    - 48's table already had this difference and hid it. There the 13:00 of 2026-02-12 was tracked here and not in the research, and the two cancelled out. That one is a start here because the semester break's window runs to 13:15, where the research's ended at 13:10. Its vehicle goes into the garage, and it is taken back now.
  - **One fewer, Mor 23:10 on 2025-10-08, and one fewer, Lacivert 18:00 on 2026-06-10**: the two departures a start held, above.
  - **Starts.** The research counts 6,393: its 6,392 and a second bus on the Lacivert 18:00 of 2026-06-01, which matches no departure. Here a departure that has a start isn't a candidate, so that leave-event is no start. Here 6,412 leave-events were starts: 14 were taken back, 7 were declined and 6,391 confirmed, each on a departure of its own.
  - **The 23 starts the research turns down** all go the same way here but for three:
    - 10 of its 11 in the garage are taken back here. The 11th, Kahverengi 20:00 on 2026-06-29 at 20:09:48, is no start here: the 20:01 start drives the departure.
    - Its 2 back within 200 m are taken back, and the same vehicle starts the departure again a minute or two later: Gri Akşam 20:30 on 2025-09-28 and Sarı-Kırmızı 16:00 on 2026-03-13.
    - Its 1 rejected by step 4 is rejected, 8.5 min after the leave-event, after it had confirmed at 1.3 min.
    - Of its 9 with a closed listing, 7 are declined here and 2 confirm across a resume, above.
  - **The research marked 3 of the 7 declined starts as real trips**: Gri Akşam 23:30 on 2025-10-05, Mor 20:30 on 2026-04-02 and Sarı-Kırmızı 11:30 on 2026-07-27. The spec declines a start that loses its listing before it confirms and never resumes, so they are ghost buses.
  - **Confirm times** are the same at p50 and p90 over all lines. Of the 6,389 starts both have, 136 confirm over 0.15 min apart, by up to a minute.
    - All are a vehicle standing at the 3rd stop itself, and each confirms one fix apart.
    - The research places the 3rd stops a few metres earlier along the paths: `boteOutbound` 987 m against 990 here, `rektorluk` 1,268 against 1,275, `kkm` 740 against 741.
    - 93 confirm later here, on Sarı-Kırmızı, Mor, Kahverengi and Gri Sabah: the standing bus is a hair short of the stop's place here.
    - 43 confirm earlier here, all Lacivert at `kkm`. That is its p90 of 2.0 against 2.2.
    - No trip differs for it.
  - **Windows.** Here they follow `data/`, which is wider than the research's fixed ones on a sparse block. A run with the research's windows tracks the very same departures.
- **What was read from the legacy databases**: the three tables in full, by `pnpm legacy-import` into the throwaway Postgres. And again in full, into one file outside the repo, for the research's code: `ring_history`, `ring_archive` and the restored backup's `ring_history`, the rows polled before 06:00 on 2026-09-14, 998,183 of them. Nothing of them is in the repo.
- **Tests**: 449 in the whole suite. 21 are new, in `apps/backend/src/derivation/derive.test.ts`, on made-up records as before. About 16 of 48's got a fix past the 3rd stop, so their trips still confirm.
- **After the code review**:
  - Two faults were found and fixed, each with a test. A start could confirm on a fix inside the garage and be stored as a lost trip. Step 4 missed a fix on another line's road when it was the first of the vehicle's next listing.
  - Three tests were added for rules that had none: Sarı not counting at `doguYurtlar`, and the two take-backs of a start whose listing had closed.
  - `Trips.trips()` went, since nothing called it. `Road` holds `paths` now, where it said `sections` for what were paths, and `roads.ts` keeps no cache of them.
  - Left as they are: step 5 reads the 3rd stop's place as `line.places[2]`, and each test of a start spells out its own leave-event.
  - Left for the user: a departure held by a start that has gone, above.

Changed on 2026-10-10, on the user's decisions:

- **A start that hasn't confirmed still holds its departure until it is taken back.** It stays as built. The two departures it costs in the imported range stay ghost buses.
- **"A Lacivert start opens no such trip" is gone**, from the spec's step 3 and from `trips.ts`. A Lacivert trip is open like any other, and keeps its vehicle from starting another departure.
  - The imported range was derived twice, with the rule and without it. All 10,061 departures come out the same: the same vehicle at the same leave-event, with the same end and the same confirm time.
  - The rule never had a say. It decides only at a leave-event of a vehicle with a Lacivert trip underway, and of the 10,409 leave-events in the range none is one. 3,199 are of a vehicle on a Sarı-Kırmızı trip at `doguYurtlar`, 620 of one on a Mor trip there, and 6,590 of a vehicle on no trip.
  - Step 4 gets there first. On 2026-06-10, the one case 19 found, the road takes 06 DN 6789's false Lacivert start back at about 18:07. Its Kahverengi start at 18:20:51 stands with the rule or without it.
  - 19 measured the rule against a live side that didn't run step 4. The spec has had live run all five steps since.
  - What is left open: a vehicle that reaches another first stop within 40 min of a false Lacivert start, still listed, with no fix on another line's road on the way. Its start there would be refused. It didn't happen in the range.
- **"Gri Sabah and Gri Akşam count as one line in step 4" is gone**, from the spec and from `roads.ts`. The user's reason: they are two lines, with a real difference in route and stop order.
  - Their stops do differ. After `isaInbound` Gri Sabah goes by `odtukentSporInbound`, `teknokentInbound`, `ydyo`, `iibf` and `rektorluk`, and Gri Akşam by `gida`, `jeoloji`, `yukselInbound` and `insaatInbound`.
  - Their paths: Gri Akşam's is never over 11 m off Gri Sabah's. Gri Sabah's is up to 284 m off Gri Akşam's, on 3% of its length.
  - It changes nothing on any timetable in `data/`. Gri runs on weekends, and no other line does. Step 4 doesn't run where every line that passes a first stop starts at it.
  - What it would cost: on a day both Gri lines ran with Kahverengi, Mor or Lacivert, a Gri bus taken for a start of one of those couldn't be rejected on the road the two Gri lines share. A fix there is on two lines' roads, so it doesn't decide. A test says so.
- **No line id is left in the code**, outside the tests.
- **The spec's step 4 now says which lines count**: it runs "only where a line running that day passes within 150 m of this first stop and doesn't start there". The user should know this one.
  - That is how it was built and tested, and how the research counted: step 4 never ran at `a1Kapisi`, where Kahverengi and Mor both start.
  - It said "another line". With the Gri sentence gone, that could be read as running step 4 on a weekend between the two Gri lines.
- **After both changes** the imported range derives the same, departure by departure. The suite has 448 tests: the test of the Lacivert rule went, and the test of the Gri rule now says a fix on the road two lines share doesn't decide.
- **What was read from the legacy databases**: the three tables in full again, by `pnpm legacy-import` into a throwaway Postgres in Docker. Nothing of them is in the repo.
