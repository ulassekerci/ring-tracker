# 59: Ghost buses on the map

Status: resolved
Blocked by: 54, 57

## What to build

A departure that is running with no tracked vehicle shows where it probably is and when it will probably be at each stop.

- **A ghost pin** in its section's colour, at the bus's most likely spot, gliding along the road.
- **A ghost row** that leads with the range: "10–13 min", "most likely 12 min", and "Departure 17:05, no signal. Probably between BÖTE Karşısı and ODTÜKENT Spor Salonu."
- **A ghost sheet** with Departure, Probably between, and Confidence.

Everything counts from the departure time: a ghost bus is placed as if it departed on time. When a departure becomes a ghost bus is decided in [45](45-departures-on-the-stop-sheet.md) and [56](56-assigned-buses-waiting-and-due.md). A tracked bus that loses its tracking comes with [61](61-lost-tracking-and-blind-spots-on-the-map.md).

Rules and numbers: [part 5](../spec.md#5-the-predictor), the ghost-bus lines of Estimates and The range; [part 6](../spec.md#6-live-rules), the ghost bus in A departure's states; [part 7](../spec.md#7-the-two-responses-and-the-page), The map, the Ghost bus row of The stop sheet, and The vehicle sheet. Detail: [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md), [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The backend:

- [x] A ghost-bus departure in the response adds the range at each stop passage a rider can board and at the trip's last stop. Its estimates count from its departure time.
- [x] The horizon of each range is counted from the departure time, not from now.
- [x] A ghost bus is finished once even the late end of its range has the bus at its last stop. It then leaves the response.
- [x] The backend works that range out on every line with a profile. On a line whose estimates don't show, it is used for this only. With no profile, the ghost bus is finished when its window closes.

The page:

- [x] A ghost bus is a pin in its section's colour with the ghost icon, where the profile's median puts it along the route at this moment. It glides like a tracked pin.
- [x] A ghost row leads with the range, "10–13 min", with "most likely 12 min" under it, and "Departure 17:05, no signal. Probably between BÖTE Karşısı and ODTÜKENT Spor Salonu."
- [x] Kırmızı rows read "Departure 17:05 as Sarı Ring, no signal."
- [x] The row drops once the late end of its range has passed.
- [x] "Probably between X and Y" is read from the stop ranges the page holds: X is the last stop along the route whose range has ended, and Y is the first whose range hasn't begun. Until a range has ended, X is the line's first stop. With none still to begin, Y is the line's last stop.
- [x] The pin is always inside that stretch.
- [x] A range more than 6 min wide, by the numbers the rider sees, gets a "!" next to it.
- [x] The pin opens the ghost sheet: Departure, Probably between, and Confidence as "p10–p90 ±1.4 min". No plate.
- [x] Confidence is half the time between the two ends of the range at the next stop, as the response holds them. The next stop is the first stop a rider can board whose likely time hasn't passed, or the last such stop once none is left. It gets a "!" when that stop's row has one.
- [x] While the sheet is open, the map draws what is left of the section the pin is on, from the pin to the section's end.
- [x] On a line whose estimates don't show, a ghost bus has no pin, and its row reads "running · position unknown" at every stop until the ghost bus is finished.
- [x] Rows use words, not percentiles: "most likely", "probably between", "no signal". No trip counts. The one percentile on the page is the Confidence.
- [x] Tests cover "Probably between" at the start, in the middle and at the end of a trip, the Confidence's next stop, and the moment a ghost bus is finished.
- [x] Checked in a phone-sized browser window with the clock set inside a departure nobody started.

## Comments

Built on 2026-10-11:

- **A ghost bus's ranges in the response are as they are at its departure time**, in whole seconds after it, so they are the same in every response. The page takes a range as ended once its late end has passed, and reads an early end that has passed as 0. Part 7 says so now.
- **When a ghost bus is finished.** The user should know these.
  - It is the latest late end of all its ranges, and not before the profile's median time to the last stop. With a range at every stop that is the late end at the last stop, as the spec has it.
  - The window's close plays no part any more, where it used to finish a ghost bus. On 2026-10-08 the 17:05 Sarı-Kırmızı's window closed at 17:15, and it was finished at 17:42:58. A late end that came before the window's close would finish it then all the same, which takes a trip shorter than its window is open.
  - A line the replay has no result for has no factors, so its ghost buses are finished when their windows close. A nightly run leaves a result for every line, so no test reaches this.
  - Part 6 says all three now.
- **The predictor reads every row of `replay_results` now**, with the ghost factors too, and not only the lines whose estimates show. The backend makes a profile for every departure of the day when it loads, also on a line whose estimates don't show, and doesn't hold it.
- **"Probably near Makine Mühendisliği."** The user should know this one. On a line that passes a stop twice, X and Y can be the same stop, and "between Makine Mühendisliği and Makine Mühendisliği" read wrong. The sheet's term is "Probably near" then. Part 7's rows and sheet say so now.
- **What a ghost row leads with**, where the spec said nothing:
  - Once the late end is under half a minute away it reads "now", with nothing under it.
  - While the range has begun it can read "0–1 min" with "most likely now" under it.
  - At a stop with no range the likely time leads alone, and the row drops once it has passed.
- **The "!" on a ghost row is next to the range**, since the range leads. On a tracked row it is still next to "usually".
- **The ghost pin** drives from its line's first stop at the departure time, and is 40 m past that stop at the stop's time: the first stop's time is when it is departed. It can be up to 40 m before X, where X is reached.
  - It is under a tracked pin and over a waiting one.
  - It is read out as "Sarı Ring 17:05, no signal".
- **The ghost sheet** is named by the section the pin is on, so a Sarı-Kırmızı ghost bus's sheet turns from Sarı Ring to Kırmızı Ring. Its status reads "Ghost bus · no signal". It has no Confidence row when the next stop has no range.
- **A vehicle sheet is kept by an id now**, a plate or a ghost bus's line and departure time, in place of the plate. A vehicle sheet that was open before the page was updated closes on reload.
- **Memory and time**, against the commit before, on the local record, 2 runs each way at 08:00 on 2026-10-09 and 2 at 17:10 on 2026-10-08:
  - Loading the day: the heap grows by 0.1 MB, 29.6 to 29.7 MB and 29.4 to 29.5 MB. Peak memory was 204 to 209 MB before and 205 to 209 MB after, and the whole run took 1.8 to 1.9 s both ways.
  - A ghost bus of Sarı-Kırmızı, 33 stops, adds 371 bytes to the response, 171 gzipped: 1,858 bytes in all at 17:10 on 2026-10-08, 766 gzipped.
- **In the browser**, 375 × 812, against a throwaway copy of the local Postgres with nightly run 14, and 2026-10-08's rows copied in second by second with the backend's clock set to that day. Nobody started that day's 17:05 Sarı-Kırmızı.
  - **From 17:05** the sheet of Makine Mühendisliği had a Sarı row "12–15 min", "most likely 13 min", "Departure 17:05, no signal. Probably between A2 Metro Çıkışı and Kolej.", and a Kırmızı row "26–32 min", "most likely 28 min", "Departure 17:05 as Sarı Ring, no signal. Probably between A2 Metro Çıkışı and Kolej." Both had the ghost icon.
  - **The pin** was yellow with the ghost icon by A2 Metro Çıkışı, and moved along the road between screenshots. The browser pane gives the page frames only around a screenshot.
  - **Its sheet** read Departure 17:05, Probably between A2 Metro Çıkışı and Kolej, then BÖTE Karşısı, and Confidence "p10–p90 ±0.6 min". The map drew Sarı's section from the pin to its end.
  - **At 17:40:50** the pin was red at the last stop, and the sheet read Kırmızı Ring, Probably between Eğitim Fakültesi and A2 Metro Çıkışı, Confidence "p10–p90 ±3.3 min".
  - **At 17:42:58** the ghost bus left the response. The pin went and the sheet closed.
  - **With the line's `estimates_show` set to false by hand**: no pin, and both rows read "running · position unknown" with "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show."
- **Tests**: `apps/web/src/App.ghost.test.tsx` has the rows, the "!", the drop, "Probably between" at the start, in the middle and at the end of a trip, "Probably near", the Confidence's next stop, the pin and its sheet. `apps/backend/src/backend.test.ts` has the ranges, the second a ghost bus is finished, and the same on a line whose estimates don't show.
  - The page's test of a ghost row that leads with no time is gone: a ghost row has one now.
- **After the review**:
  - A ghost bus with no range at its last stop was finished at the median time there, which could be long before the range of the stop before it ended. With 4 past trips at Kahverengi's last stop, the 18:20 was gone 11 min before its row at the second-last stop was due to drop. It is finished at the latest late end now, and a test has it.
  - A range's two ends are made into times in one place, `rangeAt` in `apps/web/src/stop-rows.ts`, for a row and for the Confidence.

Changed on 2026-10-11, after the user saw the rows and found them too dense:

- **A ghost row reads as a tracked row on its right**: its likely time leads, "13 min", with its range under it, "usually 12–15 min". Before, the range led with "most likely 13 min" under it. The "!" of a wide range is next to the range, under the number.
  - **The user should know**: a ghost row's "now" keeps its range under it, "usually 0–1 min", where a tracked row's "now" has none. A ghost bus's range never moves, so its likely time passes minutes before the range ends: the 17:05 Sarı-Kırmızı's Kırmızı row at Makine Mühendisliği would read a bare "now" for about 3 min. Once the late end is under half a minute away, "now" has nothing under it.
- **A ghost row no longer says "Probably between A2 Metro Çıkışı and Kolej."**: it reads "Departure 17:05, no signal." alone under its name. The pin on the map shows where the bus is more easily than the two stop names do.
  - The ghost bus's vehicle sheet has no Probably between row any more either: it reads Departure and Confidence.
- **A tracked row on a line whose estimates show no longer says how many stops away the bus is**: it reads when the bus departed alone. On a line whose estimates don't show, a tracked row still leads with "7 stops away".
- **Every row's sentence starts with a capital**, as a ghost row's did: a tracked row's, "Departed 16:40 as Sarı Ring", and that of a departure that hasn't departed and has no minutes to show, "Departs Doğu Yurtlar at 19:00". A vehicle sheet's status keeps its small one: "Tracked · departed 16:40". The browser checks below were before this, and read a small d.
- **In the browser**, 375 × 812, on the same replay of 2026-10-08. At 17:06 the sheet of Makine Mühendisliği read "9 min", "usually 8–11 min" for the tracked Kırmızı, and "13 min", "usually 11–14 min" and "28 min", "usually 25–31 min" for the ghost bus's two rows. At 17:19 its Sarı row read "now", "usually 0–1 min".
  - **Again at 17:06, with "Probably between" gone and the 5 min rule in**: the tracked Kırmızı row read "departed 16:40 as Sarı Ring", its start having been at 16:44, and the ghost bus's rows "Departure 17:05, no signal." and "Departure 17:05 as Sarı Ring, no signal." alone. The tracked bus's sheet read "Tracked · departed 16:40", and the ghost bus's Departure 17:05 and Confidence "p10–p90 ±0.6 min".
  - That day has no start 5 min late, so only the tests saw the brackets.
- **A start reads as late only from 5 min**, in a row and on a vehicle sheet. Until then the row reads the departure time, "departed 16:40", not the start's: "departed 16:43" with nothing next to it would pass for the departure time. From 5 min it reads the start's time and the brackets, "departed 16:45 (5 min late)".
  - **The logged year's 6,649 tracked trips**, start after departure time in minutes: p5 0.6, p10 0.7, p25 0.8, p50 1.1, p75 1.4, p90 1.9, p95 2.5, p99 4.9, and 10.6 at most.
  - **By the minutes the two times read**: 42.2% were in the same minute or earlier, 48.8% 1 min late, 5.5% 2, 1.7% 3, 0.8% 4, and 0.9% 5 or more. The brackets were on 58% of tracked rows before, nearly always as "(1 min late)".
  - **The user should know**: a start in an earlier minute than its departure time reads the departure time too, so a row can read "departed 16:40" at 16:39. 17 of the 6,649 started so.
