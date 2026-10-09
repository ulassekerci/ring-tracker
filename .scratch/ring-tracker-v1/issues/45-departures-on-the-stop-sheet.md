# 45: Departures on the stop sheet, without estimates

Status: resolved
Blocked by: 44

## What to build

The timetable reaches the rider. The live response holds each departure of the service day, and a stop sheet lists the ones that serve that stop.

No vehicle is matched to a departure yet and no line shows estimates. This is also what v1 shows before any nightly run has finished, so the rows here are the spec's rows for a line whose estimates don't show:

- **Before its departure time**, a departure reads "departs Doğu Yurtlar at 19:00".
- **From its departure time**, it is a ghost bus and reads "running · position unknown", until its window closes.
- **A line with no departure left today** reads "Mor Ring finished for today · first tomorrow 20:30".

Later tickets add starts, expected vehicles and estimates to the same rows.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), what the live response holds and The stop sheet; [part 6](../spec.md#6-live-rules), A departure's states. Detail: [Which stops and passages get an arrival row?](25-arrival-estimate-stops.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The response:

- [x] It holds each departure of the service day that hasn't finished: line, departure time and state.
- [x] A departure is not departed until its departure time, and a ghost bus from then. With no profile, the ghost bus is finished when its window closes, and it leaves the response.
- [x] These changes come from the backend's clock and change the response.
- [x] A line whose estimates don't show says so. With no finished nightly run, that is every line.
- [x] Once a line has no departure left today, it gives its next first departure and the service day that is on. A line with no departure at all today says nothing.
- [x] A departure on such a line has no stop times.

The stop sheet:

- [x] A stop sheet has one row per stop passage a rider can board, for each departure that serves the stop. A row with no arrival time is placed by its departure time.
- [x] A trip's end gets no row, and a line's first stop shows only its departures.
- [x] A stop a trip passes twice gets two rows. `doguYurtlar` on Sarı-Kırmızı is one stop passage and one row. An out-and-back adds no row: `havacilik` has one.
- [x] A row is named by the section the bus departs the stop on: "Kırmızı Ring", not "Sarı-Kırmızı Ring". At `doguYurtlar` that is "Kırmızı Ring".
- [x] Kırmızı rows name the departure by its first section: "departs 17:05 as Sarı Ring".
- [x] At a stop its section passes twice, a row says "to Doğu Yurtlar", then "to A2 Metro Çıkışı": the first of the section's headsigns after that stop passage. Rows at other stops carry no headsign.
- [x] Departures that haven't departed sit under a "Not departed yet" heading: every remaining one of the service day. A row reads "departs Doğu Yurtlar at 19:00", naming the line's first stop, with "Estimates for Lacivert Ring aren't reliable enough to show."
- [x] A ghost bus's row reads "running · position unknown" with the same sentence. It stays at every stop until the ghost bus is finished, and the ghost bus has no pin.
- [x] A finished line reads "Mor Ring finished for today · first tomorrow 20:30", naming the service day its next first departure is on. A line that doesn't run today isn't mentioned.
- [x] Rider copy says "departed" and "departs" everywhere.
- [x] Tests cover which stop passages get a row and how each is named, on all six lines.
- [x] Checked in a phone-sized browser window with the clock set to a default weekday and a weekend day: the first stops, `doguYurtlar`, `havacilik` and a stop Gri passes twice.

## Comments

- **The response has two new parts**, `departures` and `lines`, typed in `packages/types` as `LiveDeparture` and `LiveLine`.
  - A departure is its line's id, its departure time and its state: `notDeparted` or `ghostBus`. They are in the order they depart.
  - `lines` is line id to `noEstimates`, `finished` and `nextFirstDeparture`, each sent only while it is so. `nextFirstDeparture` is a service day and a time.
  - **No field carries stop times yet.** "A departure on such a line has no stop times" is met by there being none. Ticket 57 adds them.
  - **Every line of `lines.json` says `noEstimates`**, a line that doesn't run today too. The user should know this one. "A line with no departure at all today says nothing" is read as: nothing of being finished and no next first departure.
- **The departures are in `apps/backend/src/today/departures.ts`**, made once per service day and made again when the day rolls over at 06:00. `Today` holds them, and what they say at a time comes from the backend's clock alone.
  - A ghost bus is finished at the end of its departure's window, as `data.serviceDay` gives it: 10 minutes after the departure time on Sarı-Kırmızı and Kahverengi, 15 on Lacivert, 20 on Mor and Gri.
  - **A line is finished when its last departure's window closes**, not at that departure time. Until then its last departure is a ghost bus in the response.
  - The departures stay in the response while upstream can't be reached. They are the timetable's, and the vehicles are what goes.
- **A line's next first departure is on the next service day with a timetable that runs the line.** The user should know this one.
  - A day with no timetable is passed over, as the prototype on `prototype/no-timetable-day` does: on Sunday 25 October Gri Ring Sabah gives Saturday 31 October 08:30, over Cumhuriyet Bayramı.
  - **It looks 90 days ahead**, the prototype's number. After the last semester entered there is none, and the line says only that it is finished.
  - **The eve is ticket 46's.** The spec leaves the next first departure out before a day with no timetable. Until that ticket, Tuesday 27 October reads "Sarı-Kırmızı Ring finished for today · next Fri 30 Oct 09:00".
- **Which stop passages get a row is in `apps/web/src/stop-rows.ts`**: every stop passage of the line's stop order at the stop, but the last. The route data already has one entry per stop passage, with its section and its headsign, so `doguYurtlar` on Sarı-Kırmızı and an out-and-back need no rule of their own.
  - The rows are in the order of the departures, and a departure's two rows in the order of its trip. No row has an arrival time yet.
  - A row's key is its line, its departure time and its position in the stop order.
- **A row** has the section's color and name, then the headsign's stop as "to Doğu Yurtlar" when the route data gives one.
  - A row that hasn't departed reads "departs A2 Metro Çıkışı at 17:05 as Sarı Ring" on Kırmızı, and "departs A2 Metro Çıkışı at 17:05" on Sarı.
  - **A ghost bus's row** has "running" over "position unknown" at the right, as on `prototype/ghost-bus-map-ux`. A screen reader reads the two as "running · position unknown".
  - Under its name it reads "Departure 09:00, no signal." or "Departure 09:00 as Sarı Ring, no signal.", the spec's words for a ghost bus. The ticket doesn't ask for this line.
  - **The sentence names the line, not the section**: a Kırmızı row says "Estimates for Sarı-Kırmızı Ring aren't reliable enough to show." It shows only on a row of a line that says `noEstimates`.
  - **Every row carries the sentence.** The user should know this one. Before 09:00 on a weekday Makine Mühendisliği has 70 rows, each with it: 52 of Sarı-Kırmızı, 6 of Kahverengi, 5 of Lacivert and 7 of Mor. Saying it once per line would be shorter, and the spec has it on the row.
  - No row has a status icon yet. The rows above the heading are ghost buses only, until ticket 55.
- **A finished line** is listed under the rows, at the stops where a rider can board it. A stop that is only the line's last isn't one.
  - **"first tomorrow 20:30" when its next first departure is on the next service day, and "next Mon 12 Oct 09:00" otherwise.** The user should know this one. The second is the prototype's wording. The spec has only the first.
  - **"Today" and "tomorrow" are service days**, by the backend's time. At 00:50 on Friday the sheet reads "Sarı-Kırmızı Ring finished for today · first tomorrow 09:00", which is that Friday's.
  - With no next first departure it reads "Mor Ring finished for today".
- **A sheet with no row reads "No more buses here today."**, from the prototype. The user should know this one. It also reads so at a stop no line serves today, such as Makine Mühendisliği on a Saturday.
- **What the sheet says of the response is grey once the newest answer is 10 s old, and gone at 60 s**, as the pins are. The stop's name stays. `StopSheet` takes what `useLive` returns.
- **`apps/web/src/test/six-lines.ts` is a copy made by hand** of the stops and the six lines, for the page's tests. The user should know this one. A test in `apps/backend/src/api/app.test.ts` imports it and holds it against the route data, so that it can't fall behind. It is the one import from one app into another.
- **Not done**, each in a later ticket: stop times and minutes (57), a departure that is due or tracked (55), a ghost bus's pin (59), a day with no timetable and its eve (46).
- **Tests**: 327 in the whole suite, against a throwaway Postgres in Docker. 56 are new.
  - 9 in `apps/backend/src/backend.test.ts`, with the clock set by hand: a default weekday, a Friday, a weekend day, the days around Cumhuriyet Bayramı, the last day of the last semester and 06:00.
  - 46 in `apps/web/src/App.stop-sheet.test.tsx`. 33 of them are one table: a line, a stop and the names of its rows, on all six lines.
  - 1 in `apps/backend/src/api/app.test.ts`, the one that holds the copy against the route data.
  - The older tests of the page build their answers with `liveWith` in `apps/web/src/test/backend.ts`.
  - **`main.test.ts` runs on the real clock.** It no longer compares the whole response, which now changes at a departure time.
- **Checked by hand on 2026-10-09**, in a 375 by 812 browser window against a local backend with its clock set by hand, an empty record and a throwaway Postgres in Docker.
  - **Looked at twice.** The second look, after the review's changes, was Thursday 08:59 to 09:00, Friday 17:46, Tuesday 27 October and Saturday 08:29 to 08:30. The rest was seen before them, when "next Sat 17 Oct" still read "first Sat 17 Oct".
  - **Thursday 8 October, 08:59**: A2 Metro Çıkışı had 26 Sarı Ring rows. Doğu Yurtlar had 26 "Kırmızı Ring" rows reading "departs A2 Metro Çıkışı at … as Sarı Ring", 5 Lacivert and 7 Mor. A1 Kapısı had 6 Kahverengi and 7 Mor. Havacılık ve Uzay Mühendisliği had one row per departure: 26 Sarı, 5 Lacivert, 7 Mor.
  - **At 09:00** the first row moved above the heading by itself, at every stop: "running · position unknown", "Departure 09:00, no signal." and the sentence. The map had no pin. At 09:10 the row was gone.
  - **17:45**: "Sarı-Kırmızı Ring finished for today · first tomorrow 09:00" under the rows, and "No more buses here today." over it at A2 Metro Çıkışı.
  - **00:50 after midnight**: "Mor Ring finished for today · first tomorrow 20:30", with Sarı-Kırmızı 09:00, Lacivert 18:00 and Kahverengi 18:20.
  - **Friday 9 October, 17:46**: "… finished for today · next Mon 12 Oct 09:00". **Tuesday 27 October, 17:46**: "next Fri 30 Oct 09:00".
  - **Saturday 10 October, 08:29**: A2 Metro Çıkışı had 11 Gri Ring Sabah rows and 5 Gri Ring Akşam. Doğu Yurtlar had one row per departure. Havacılık ve Uzay Mühendisliği had two per departure, "to Doğu Yurtlar" then "to A2 Metro Çıkışı". İİBF had two for Gri Ring Sabah and one, with no headsign, for Gri Ring Akşam. At 08:30 the ghost bus was at both of its rows.
  - **Sunday 11 October, 23:50**: Gri Ring Sabah finished for today, with Sat 17 Oct 08:30, and Gri Ring Akşam with 19:30.
  - Backend stopped: the rows were grey at 10 s and gone at 60 s, and back when it started again.
  - **Not checked**: a real phone, and the rows with a real vehicle on the map. The "No connection" banner didn't show in this browser, as in ticket 44.
- **The review** found the glossary's "bus" in comments and test names, now "vehicle". Against the spec it found three things, each now a test:
  - The next first departure stopped at the first day with no timetable, so Gri had none on Sunday 25 October. It now passes over such days.
  - The page showed the sentence on every row without reading `noEstimates`.
  - A next first departure after tomorrow read "first Mon 12 Oct 09:00". It now reads "next Mon 12 Oct 09:00".
  - Also from it: `StopSheet` takes what `useLive` returns, in place of three props. A row holds the names of its first stop and its headsign, so `Row` doesn't read the route data. `formatServiceDay` became `dayAfter` and `formatDay`. The copy of the six lines got its test.
  - Left as it is: `Row` asks twice whether its departure has departed, until ticket 55 adds states. The two states are written in `departures.ts` and in `packages/types`, as a shown vehicle is. `Today` hands on what `Departures` says. The page has the 06:00 rule in `time.ts`, as the backend has it in `load.ts`. The grey classes are the map's, written again.
