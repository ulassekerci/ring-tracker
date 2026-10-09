# 46: A day with no timetable

Status: resolved
Blocked by: 45

## What to build

On a holiday, or a day whose timetable is unavailable, the map says so and shows live buses only.

- **A banner on the map** names the holiday or says that the timetable is unavailable.
- **Every pin is an unmatched vehicle's**, and its sheet says why it has no line.
- **A stop sheet lists no buses.** It says when the timetable is back and each line's first departure at that stop.
- **On the eve**, a finished line doesn't name a first departure for tomorrow, and one line says that tomorrow has no timetable.

Rules and numbers: [part 6](../spec.md#6-live-rules), A day with no timetable; [part 7](../spec.md#7-the-two-responses-and-the-page), the day in the live response, A day with no timetable, and the upstream banner in Losing contact. Detail: [What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md). The look is on branch `prototype/no-timetable-day`.

## Acceptance criteria

The response:

- [x] A day with no timetable has no departures. Every listed vehicle outside the garage and inside the campus polygon is an unmatched vehicle.
- [x] The response carries the day only when today or tomorrow has no timetable.
- [x] For today: the holiday's name or that the timetable is unavailable. When a later day with a timetable is entered, also the date the timetable is back and each line's first departure that day.
- [x] For tomorrow: the same kind and name.
- [x] Before a day with no timetable, a finished line's next first departure is left out.
- [x] The live side never drops or changes a timetable by what the buses do.

The page:

- [x] On a holiday the banner reads "**Cumhuriyet Bayramı** · no timetable today. Buses are shown live, without their line or arrival times."
- [x] Otherwise it reads "**Timetable unavailable** today. Buses are shown live, without their line or arrival times."
- [x] The stop finder stays at the bottom of the map.
- [x] A pin's sheet reads "Unknown Ring", "Line unknown · Cumhuriyet Bayramı" or "Line unknown · timetable unavailable", then "No timetable today, so no line and no arrival estimate."
- [x] A stop sheet reads "No timetable today, so no arrival times here.", then when the timetable is back and each line's first departure at this stop, such as "Timetable back Mon 28 Sept: Sarı-Kırmızı Ring first 09:00 …". If no line stops there, it says so.
- [x] With no later timetable entered, the stop sheet stops after its first sentence.
- [x] On the eve, a finished line reads only "Sarı-Kırmızı Ring finished for today". One line under the finished lines reads "No timetable tomorrow (Cumhuriyet Bayramı)" or "Timetable unavailable tomorrow".
- [x] While upstream can't be reached, the banner under the day's banner reads only "Live positions unavailable right now."
- [x] Tests set the clock to: 2026-10-28 (Cumhuriyet Bayramı), 2026-10-27 (its eve), 2026-09-20 (timetable unavailable, back Mon 28 Sept) and a day after the last semester, with no later timetable.
- [x] Checked in a phone-sized browser window on a holiday and on a day whose timetable is unavailable.

## Comments

- **The response has one new part**, `day`, typed in `packages/types` as `LiveDay`. It is sent only when today or tomorrow has no timetable.
  - `today` is why today has none: its `kind` is `holiday`, with the holiday's `name`, or `unavailable`. With a later day with a timetable entered it also has `back`: that service day, and line id to the line's first departure on it. A line that doesn't run then isn't in it.
  - `tomorrow` is the same kind and name, with no `back`.
  - **`today` and `tomorrow` are sent each by itself.** The user should know this one. On Wednesday 28 October the response has both, since Thursday is the holiday too, and on Thursday only `today`.
  - "Today" and "tomorrow" are service days. At 00:40 on Wednesday 28 October the response is still the eve's, and at 06:00 it is the holiday's.
- **What a service day says of having no timetable is in `apps/backend/src/today/departures.ts`**, made once per service day with its departures. `Today` hands it on, and `liveDay` in `api/live.ts` writes it.
  - A day with no timetable has no departures, so no line is finished on it. Every vehicle shown is an unmatched vehicle, as before this ticket.
  - **Before a day with no timetable no finished line has a next first departure.** At 17:45 on Tuesday 27 October Sarı-Kırmızı says only `noEstimates` and `finished`.
  - **The timetable is back on the next service day that has one**, whichever lines run on it.
  - **It looks 90 days ahead**, as a line's next first departure does. The user should know this one. A timetable entered further ahead than that counts as not entered. `data/schedule.json` has temporary entries over the summer of 2026, so nothing entered now is that far apart.
  - Nothing here reads the record: no vehicle changes which timetable a day has.
- **The day's banner** is at the top left, over the pins, and stops short of the map's buttons. The holiday's name or "Timetable unavailable" is bold, and the banner has an amber left edge, as on `prototype/no-timetable-day`. `--color-warn` is new in `index.css`.
  - The banner of lost contact is under it. While upstream can't be reached it reads "Live positions unavailable right now.", with no "Showing estimates."
  - **"No connection · last updated 10:15:00" shows under it too.** The spec doesn't say. At 60 s the response is gone, and the day's banner with it: the page knows the day only from the response.
  - A pin drew over the day's banner until the banners got `z-10`. The banner of lost contact is over the pins now too.
- **A pin's sheet** has "Line unknown · Cumhuriyet Bayramı" under its title, then its rows, then "No timetable today, so no line and no arrival estimate."
  - **It has no "Departure" row on such a day.** The user should know this one. The prototype's sheet has none, and the ticket's words for the sheet don't have one.
  - `SheetFrame` takes an optional `status`, the line under the title.
- **A stop sheet** reads "No timetable today, so no arrival times here." in the place of "No more buses here today.", then "Timetable back Mon 28 Sept:" and one line per line, such as "Sarı-Kırmızı Ring first 09:00".
  - The lines are those a rider can board at the stop, in the order of `lines.json`. `firstDeparturesAt` in `stop-rows.ts` picks them, by the rule the finished lines have.
  - **"Timetable back tomorrow (Fri 30 Oct):" when that is the next service day.** The user should know this one. It is the prototype's wording. The ticket has only "Timetable back Mon 28 Sept".
  - **"Timetable back Mon 28 Sept, no line stops here." also shows where a line stops and doesn't run that day.** The user should know this one. Teknokent Karşısı has only Gri, and reads so before a weekday. After a holiday on a Friday, such as 1 January 2027, the timetable is back on the Saturday, and every stop Gri doesn't pass reads "Timetable back tomorrow (Sat 2 Jan), no line stops here." The prototype does the same.
  - With no `back` the sheet stops after its first sentence.
- **On the eve** a finished line reads "Sarı-Kırmızı Ring finished for today". Under the finished lines, once, the sheet reads "No timetable tomorrow (Cumhuriyet Bayramı)" or "Timetable unavailable tomorrow".
  - **The line shows only when the sheet lists a finished line.** The user should know this one. The ticket has it "under the finished lines", and the prototype shows it all day on the eve. On the eve's morning the sheet says nothing of tomorrow.
- **Tests**: 349 in the whole suite, against a throwaway Postgres in Docker. 22 are new.
  - 9 in `apps/backend/src/backend.test.ts`, with the clock set by hand: Wednesday 28 and Thursday 29 October, the eve, the days on either side, Sunday 20 September, 19 and 20 June 2027, and 06:00 from the eve to the holiday.
  - 13 in `apps/web/src/App.no-timetable.test.tsx`: the banner on both kinds of day, each banner of lost contact under it, a pin's sheet on both kinds of day, the stop sheet at Makine Mühendisliği, Kolej and Teknokent Karşısı, the day after the last semester, and the eve.
  - **The stop finder's place was checked by eye.** The test has only that its button is there.
- **Checked by hand on 2026-10-09**, in a 375 by 812 browser window against a local backend with its clock set by hand, and two vehicles in a throwaway Postgres in Docker.
  - **Wednesday 28 October, 10:15**: the banner read "Cumhuriyet Bayramı · no timetable today. Buses are shown live, without their line or arrival times.", with the name bold. Both vehicles had a "?" pin, and "Which stop are you at?" was at the bottom.
  - Havacılık ve Uzay Mühendisliği read "No timetable today, so no arrival times here.", "Timetable back Fri 30 Oct:", then Sarı-Kırmızı 09:00, Lacivert 18:00 and Mor 20:30. Teknokent Karşısı read "Timetable back Fri 30 Oct, no line stops here."
  - The sheet of 06 GE 5351 read "Unknown Ring", "Line unknown · Cumhuriyet Bayramı", then Plate, Bus, Doors and Listed at, then the sentence.
  - **Sunday 20 September, 10:15, with upstream down**: "Timetable unavailable today. …", and under it "Live positions unavailable right now.", with no pin. Makine Mühendisliği had "Timetable back Mon 28 Sept:" with Sarı-Kırmızı 09:00, Kahverengi 18:20, Lacivert 18:00 and Mor 20:30.
  - **Tuesday 27 October, 17:50**: no banner. Makine Mühendisliği had its rows, then "Sarı-Kırmızı Ring finished for today" and "No timetable tomorrow (Cumhuriyet Bayramı)". Kolej had "No more buses here today." over the same two.
  - **Looked at once, before the review's changes.** Those were names, comments, three small helpers and tests, and the page shows what it did.
  - **Not checked**: a real phone, and the day after the last semester in the browser. The "No connection" banner didn't show in this browser, as in tickets 44 and 45.
- **The review** found the page's wording as the ticket has it, and nothing missing. Against the standards it found the glossary's "bus" in a comment and two test names, now "departure" and "vehicle".
  - **Names**: a service day's two reasons were `today` and `tomorrow` in the backend, where `today` is also `Today`. They are `day` and `nextDay` there, and `today` and `tomorrow` only in the response. `DayBanner` is `NoTimetableBanner`. `StopSheet` had `tomorrow` as a reason and as a yes or no.
  - **Written twice**: whether a rider can board a line at a stop is `boards` in `stop-rows.ts`, a line's first departure of a day is `firstDepartureTime` in `departures.ts`, and the tests' refresh-then-ask is `served` on the backend by hand.
  - One test of the backend held two cases with a `truncate` between them. It is two tests.
  - "No connection" under the day's banner had no test. It has one.
  - **Left as it is**: `copy.ts` asks three times whether the day is a holiday, once per sentence. `VehicleSheet` asks three times whether today has a timetable. The page reads `response.day.today.back` by its path. `said()` is every paragraph of a sheet in this test file and a sheet's rows in `App.stop-sheet.test.tsx`.
