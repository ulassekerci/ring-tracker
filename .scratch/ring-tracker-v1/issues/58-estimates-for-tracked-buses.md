# 58: Estimates for tracked buses

Status: resolved
Blocked by: 54, 55, 57

## What to build

A tracked bus's rows say when it will be at the stop, and its pin moves along the road between fixes.

- **The backend estimates each tracked bus once per fix**, from its latest fix, with the pace and the range. It is the code the replay scores.
- **A row** leads with one number, "2 min", with "usually 2–3 min" under it.
- **The pin glides**: it sits where the estimate puts the bus now, and a new fix corrects it in about a second.

On a line whose estimates don't show, nothing changes from [55](55-tracked-buses-on-the-map.md).

Rules and numbers: [part 5](../spec.md#5-the-predictor), the tracked-bus lines of Estimates, The pace and The range; [part 7](../spec.md#7-the-two-responses-and-the-page), Who does what, the tracked lines of the live response, The map, the Tracked row of The stop sheet, and the gliding pin in The page. Detail: [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The backend:

- [x] It keeps the stop passages of today's trips as fixes come in, by the derivation's rule and code.
- [x] On each fix of a tracked bus it counts the likely time at every stop passage ahead that a rider can board, and at the trip's last stop: from the fix, with the pace.
- [x] The pace reads this trip's stop passages so far, the vehicle's earlier trips that service day on any line, and the prior from the 7 service days before.
- [x] Each of those stop passages gets its range, with the factors of the last finished run.
- [x] A backend restarted mid-trip gives the same estimates.
- [x] A tracked departure in the response adds its stop times, the range at each, and the point they count from: its latest fix, as a place along the path and a time.
- [x] The response holds no minutes and no pin position.

The page:

- [x] A tracked row reads one number, "2 min", with "usually 2–3 min" under it, and "2 stops away · departed 16:40".
- [x] The row reads "now" while the bus is at the stop, and drops at its departed stop passage.
- [x] A range more than 6 min wide, by the numbers the rider sees, gets a "!" next to it.
- [x] The page counts minutes down from the times it holds and the backend's `Date`. It never changes a state by itself.
- [x] The pin sits where its estimate puts the bus now, along the path, all the way to the trip's last stop.
- [x] A new fix that corrects the pin moves it there in about a second, backwards included, so the pin always agrees with the rows.
- [x] A gliding pin is moved through the marker react-map-gl hands out by ref, not through React props.
- [x] The pin's colour is the colour of the section the bus is on.
- [x] On a line whose estimates don't show, the pin sits on its latest fix and the row reads "N stops away".
- [x] Tests feed a recorded trip through the backend one fix at a time and compare each estimate with the replay's for the same fix.
- [x] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables: the pin glides, the minutes count down, and the row reads "now" and drops.

## Comments

Note for the builder, from building 55 on 2026-10-10:

- **A tracked row already reads "now" and drops**, on a line whose estimates don't show. The user asked for it with 55. It reads "now" from 40 m before the stop along the path to 40 m after, in place of "N stops away", and drops beyond that. It is read from the latest fix's place: `isAtStop` and `stopRows` in `apps/web/src/stop-rows.ts`.
  - Here the bus's place is where its estimate puts it now, so the same two should be read from that place, and "now" stands in place of the minutes.

Built on 2026-10-11:

- **The estimates are `Estimates`**, `apps/backend/src/today/estimates.ts`. The backend makes them while it makes the response, for the trips on the map, and makes a trip's again only when its latest fix is a new one.
  - **One function counts them for the replay and the backend**: `trackedEstimates` in `apps/backend/src/predictor/tracked.ts`. It gives the pace at the fix, the stop times, and what each range is built from. The replay scores what it gives, and the backend serves it.
  - **A trip of today is handed to it as a past trip**: its stop passages so far, as seconds after its departure time. Today's trips had their stop passages already, from the code the derivation runs, so nothing was added there.
- **The pace reads three things**, as in part 5:
  - this trip's pairs so far;
  - the vehicle's other trips of today, on any line. A start that hasn't confirmed is left out: the replay reads no trip that was never stored;
  - the prior, from the vehicle's trips on the line over the 7 service days before, each against its own profile. They are made once for a vehicle and line, at the first estimate that reads them.
  - Which trips a prior reads is one function now, `priorReads` in `pace.ts`, which the pace and the backend both call.
- **A range is as it is at the fix.** "Never starts before now" is by the fix's time, since the response holds times and is made once per fix. So the early end of a range can have passed when the page reads it: it reads 0, as in "usually 0–1 min". The user should know this one.
- **A trip with no kept fix yet** counts from the first stop at the time it started.
- **A newer nightly run taken mid-trip** counts a trip's estimates again from the new history, with no new fix.
- **Profiles** are held only while their trip is on the map.
- **The response**. Part 7 says these now.
  - `fix` is the trip's latest fix: `place` in whole metres along the line's path, and `time`.
  - `stopTimes` are whole seconds after the departure time, one for each stop of the line's stop order, as an unstarted departure's are. A stop the trip is past has the fix's time.
  - `ranges` has the two ends at each stop on the same clock, or `null`. A stop has none when it isn't ahead of the trip's latest known stop passage.
  - A tracked departure with no profile has its fix and no stop times, as one on a line whose estimates don't show.
- **The page's rows**:
  - **"now" starts where the estimate puts the bus 40 m before the stop** along the path, as the note above asked. The drop was read from that place too, and is by the latest fix now: changed the same day (below).
  - **The bus is taken to drive at a steady speed between stops**, so a bus that stands at a stop is put past it too early. Its pin creeps ahead of it there, and the next fix takes it back. A row dropped by that place came back with the next fix on about half of the record's rows (below).
  - **"now" has no "usually" under it.** A bus under half a minute away reads "now" and "1 stop away · departed 16:21". At the stop it reads "now" and "departed 16:21". Part 7 says so now.
  - **A range whose two ends read the same minute reads "usually 2 min".** The "!" is by the minutes the row reads. Part 7 says so now. The user should know this one.
  - **Rows are read at the newest answer's time**, as since [57](57-estimates-for-departures-that-havent-started.md). A pin runs on between answers. So a pin can be up to one ask ahead of its rows, and up to 10 s ahead when no answer comes, before everything stops. Part 7 has "the pin always agrees with the rows". The user should know this one.
- **The pin**:
  - **It is `VehicleMarker.tsx`**. framer-motion animates one number, the pin's place along the path in metres, and every change of it moves the marker through `setLngLat` and turns the notch, with no render.
  - **Each answer sends the pin on from where it is**: in a second to where the estimates put the bus by then, and from there through where each stop is reached at its stop time. Where a stop is reached is 40 m before it along the path. Part 7 says so now.
  - **The pin's colour, its name for a screen reader, the vehicle sheet and the route line** are by the newest answer's time. A pin that crosses to the next section between two answers gets that section's colour with the next answer, at most 3 s later.
  - **The page's reading of the backend's clock** is kept from one answer to the next while the answer's `Date` agrees with it. `Date` is to the second, so reading it afresh each time threw the pin up to a second back or forward at every answer.
  - **A vehicle's next trip gets a new pin**, which doesn't glide in from where the last trip's pin was.
  - **A tracked bus with no stop times** keeps its pin on its latest fix, as on a line whose estimates don't show.
  - **A page that comes back from being hidden** can show the pin where the old estimates put the bus by now for a frame, before it stops and turns grey. The answer that follows corrects it. This is from reading the code: it wasn't seen.
- **framer-motion is in the page now**, as part 7 has it for animation. It adds 19.4 kB gzipped to the script: 141.6 kB against 122.2 kB. Its `animateValue` alone would add 9.1 kB, and isn't in its documentation. The user should know this one.
- **A point along a path is found without turf now**: `pointAt` in `apps/web/src/path.ts` took 40 to 181 µs on the real paths, and a gliding pin asks for one every frame. It keeps how far along each point of a path is and reads between two of them: 0.4 µs. The points it gives are within 0.5 mm of the old ones. `@turf/along` is gone from the page.
- **For the tests**:
  - The replay takes a `watch` that is handed every estimate it makes of a tracked trip. Only the test below uses it.
  - The page's tests have animation frames that run on `setTimeout`, `apps/web/src/test/frames.ts`, so a pin moves by a test's fake timers. The README says so.
- **Measured** on this machine against the local Postgres with the imported record. 2026-10-08's rows were fed in 5 s steps from 06:00 to 06:30 the next day: 3,178 observations, at most 2 tracked buses at once. The same was run at the commit before this ticket.
  - **An estimate** takes 1.16 ms on average, over 2,857 of them. The longest took 60 ms: a trip's first, which makes its profile and what its vehicle drove on the 7 days before.
    - It took 5.16 ms until a profile of the run showed 85% of it in working out the departure's time on the day, once for each time of each stop passage. That is done once per trip and fix now.
  - **Making the response** takes 3.27 ms on average, against 3.07 ms before. The longest took 65 ms, against 23.5 ms.
  - **Memory**: the heap after a collection is 0.6 to 1.0 MB more than before through the day, 27.2 MB against 26.2 MB at 05:30, and the same as before once the day is over, 23.9 MB against 23.8 MB. So it doesn't grow from day to day. Resident memory peaked at 202.9 MB, against 201.1 MB.
  - **The response**: the largest of the day was 10,266 bytes, against 9,478. A tracked departure's stop times and ranges are about 650 to 700 bytes: with two tracked, 957 of 5,227 bytes, and 338 of 1,551 gzipped.
  - These were measured before the review's changes, which change no sum.
- **In the browser**, 375 × 812, against a throwaway copy of the local Postgres: the imported record, nightly run 14, and 2026-10-08's rows copied into the record's tables second by second from 16:26, with the backend's clock set to that day.
  - **Rows**: Makine Mühendisliği read "Sarı Ring 3 min · usually 2–3 min · 3 stops away · departed 16:21 (1 min late)", "Kırmızı Ring 5 min · usually 4–6 min · 5 stops away · departed 16:00 as Sarı Ring" and "Kırmızı Ring 17 min · usually 16–20 min · 16 stops away · departed 16:21 (1 min late) as Sarı Ring".
  - **The minutes counted down**: the Sarı row read 3, 2 and 1 min, and once 3 again for 6 s when a fix moved its estimate. "usually" moved with the fixes: "1–2 min", "1 min", "0–1 min".
  - **"now" and the drop**: the Sarı row read "now" with "1 stop away" from 16:34:31, "now" with "departed 16:21 (1 min late)" from 16:35:04, and dropped at 16:35:13. It came back as "now" at 16:35:28 for 3 s, when a fix put the bus back inside the 40 m, and dropped for good at 16:35:31. The 16:00 bus's Kırmızı row read "now" at 16:35:49 and dropped at 16:36:25, once. This was by the first rule, where the estimate's place dropped a row.
  - **Pins** moved 1 to 4 px a second between fixes, with the notch turning along the road. An answer with a new fix corrected them within a second: 5 px back for one and 20 px forward for the other, in the same answer. A bus standing at a stop had its pin creep 18 px ahead, and the next fix took it back.
  - **A selected bus** had its ring, its sheet and its route line from the bus to the section's end.
  - **Not seen in the browser**: a "!", a line whose estimates don't show, and a pin stopping at 10 s. All three are in the tests.
- **Tests**: `apps/backend/src/backend.test.ts` has the stop times, the pace's three inputs, the ranges and their factors, a restart mid-trip, once per fix, and a newer run mid-trip. `apps/web/src/App.tracked-estimates.test.tsx` has the rows and the pin.
  - **The recorded trip** is Mor's 23:10 of 2025-11-05, 108 fixes. The test has the vehicle drive the 21:50 the same way first, so the 23:10's pace reads an earlier trip of the day. Each trip's estimates at each fix are the replay's at that fix, once the day is derived. With the earlier trip left out of the backend's pace, the test fails.
- **After the review**:
  - The recorded-trip test had no earlier trip that day. It has now (above).
  - A trip's pairs are made in one place, `drivenOf`, and what a prior reads in one, `priorReads`.
  - The predictor reads only the results of the lines whose estimates show, with their factors. It had factors of 1 for a line with no result, which nothing could reach.
  - Where an estimate puts a bus is `apps/web/src/place.ts`, apart from the glide, since the rows read it too.
  - Left as they are: the replay's `watch`; a row that tells "now" apart by comparing with the copy's word; and the pin's colour by the newest answer's time.
- **Words the glossary doesn't have**: pace, pair, prior, horizon, spread and factor are in the code and in part 5. They are the user's to add.

Changed on 2026-10-11, after the user asked how often a row drops and comes back:

- **A tracked row drops by its latest fix now**: once a fix has the bus more than 40 m past the stop along the path. "now" still starts where the estimate puts the bus 40 m before the stop. Part 7 says so now.
  - So the pin can be past the stop while the row still reads "now".
- **Dropped by where the estimate puts the bus, about half of the rows came back.** The page's rows were played over every trip the replay estimates in the local record: 6,228 trips on the lines whose estimates show and 164,839 rows, with an answer every 3 s and the same way and 40 m as `apps/web/src/place.ts`.
  - **With a fix on the page 2 s after its time**: 55.3% of rows came back at least once, on 99.9% of trips, about 15 of a trip's 26 rows. A row was gone for a median 9 s (p90 21 s) and back for a median 3 s (p90 9 s), nearly always reading "now".
  - **0 s after**: 56.2%. **5 s after**: 27.6%. A fix that gets to the page later has its bus further on already.
  - **The first drop** was a median 10 s before the stored departed stop passage (p90 25 s): the row went while the bus still stood at the stop.
  - **By line**, at 2 s: from 39% on Gri Ring at night to 69% on Kahverengi Ring. June to September had 41 to 49%, the other months 50 to 61%.
- **Dropped by the latest fix**, in the same run at 2 s:
  - No row came back.
  - The row drops a median 15 s after the stored departed stop passage (p10 6 s, p90 27 s): at the first fix past the 40 m, once the page has it.
  - It reads "now" for a median 39 s (p10 18 s, p90 60 s). The bus is between its reached and its departed stop passage for a median 20 s (p10 8 s, p90 37 s).
  - "now" starts within a few seconds of the stored reached stop passage: 5 s early at p10, 1 s early at the median, 4 s late at p90.
  - "now" still goes back to minutes on 3.6% of rows: a fix has the bus short of the 40 m before the stop after the estimate put it there.
- **The record has only the legacy logger's fixes**, 16 to 17 s apart, each on a whole second. How far apart the new logger's are, and how long one takes to get to the page, aren't in these numbers. A stored stop passage's time is itself worked out between two fixes.
- **A fix's time is written to the nearest second now**, as stop times are. It was written as the second it is in, with no reason behind the difference: the response's times have been written that way since the first response, and stop times came later as a count that was rounded. With the new logger's milliseconds the page would have had the bus up to a second of driving ahead on its way to the next stop. Part 7 says so now. The response's other times are still the second they are in.
- **In the browser**, set up as above and fed from 16:33:30, with the sheet of Makine Mühendisliği open. The browser pane was hidden, so the page was made to read itself as visible.
  - **The Sarı row** read "now" with "1 stop away" from 16:34:30 and "now" with "departed 16:21 (1 min late)" from 16:35:03. It stayed through the fixes of 16:35:07 and 16:35:25, 10 and 11 m past the stop, and dropped once at 16:35:42, with the fix of 16:35:39 123 m past it. By the first rule it dropped at 16:35:13 and came back at 16:35:28.
  - **The Kırmızı row** of the 16:00 bus read "now" from 16:35:51 and dropped once at 16:37:03. The bus stood 17 m past the stop from 16:36:22, and its next fix after 16:36:29 was 30 s later, 272 m past it. By the first rule it dropped at 16:36:25.
- **Tests**: `apps/web/src/App.tracked-estimates.test.tsx` has a row that stays on "now" while its estimate puts the bus 42 m past the stop, stays at a fix 40 m past, and drops at one 41 m past. `apps/backend/src/backend.test.ts` has a fix of 08:59:20.6 written as 08:59:21.
  - The pin's test that runs 15 min of frames has a 15 s timeout now. It takes 3 s alone and took over 5 s in 3 of 5 runs of every test file at once, which failed it. It passed in the 3 runs after.
  - The recorded-trip test has a 15 s timeout too. It takes 3 s alone and took 5.1 s in one of 8 such runs.
- **The page imports the library as `motion/react` now**, from the `motion` package: the library's name now, and the import its documentation gives. `motion` 14.1.0 depends on framer-motion 14.1.0, and the page's script is byte for byte the same: 141.59 kB gzipped. Part 7's stack line names Motion now.
