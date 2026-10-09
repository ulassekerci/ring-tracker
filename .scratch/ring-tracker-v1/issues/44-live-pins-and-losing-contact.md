# 44: Live pins and losing contact

Status: resolved
Blocked by: 42, 43

## What to build

The map comes alive. The page asks for the live response every 3 s and puts a pin where each vehicle is. A pin opens the vehicle's sheet.

Until departures and trips exist, every vehicle is an unmatched vehicle: a dark "?" pin with no line and no arrival estimate. That is also what every pin is on a day with no timetable.

The page also shows when it has lost contact:

- **With the backend**: pins turn grey, then go, under a "No connection" banner.
- **With upstream**, while the backend is fine: a banner says that live positions are unavailable.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), The live response, The map, The vehicle sheet, Losing contact, The page. Detail: [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md), [Which frontend framework and map library does the map use?](32-frontend-stack.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

Asking:

- [x] The page asks every 3 s while it is visible. It stops while hidden, asks at once when it comes back, and keeps asking through failures.
- [x] A request with no answer after 3 s is abandoned and counts as no answer.
- [x] The page sets no request header of its own. An unchanged answer arrives with no body and the page keeps what it holds.
- [x] The page takes the time from the answer's `Date` header, an unchanged answer's too, and never from the phone's clock.
- [x] "Not ready" and a Cloudflare error page count as no answer.

Pins and the vehicle sheet:

- [x] An unmatched vehicle's pin sits on its latest fix: a dark fill, a dotted ring and a pale "?", never Gri Ring's grey. Pins carry no labels.
- [x] A pin opens the vehicle sheet, and the pin gets a ring.
- [x] The sheet is titled "Unknown Ring" with the "?" icon. It reads Departure "Unknown", Plate, Bus (make and model), Doors, Listed at, then "No arrival estimate."
- [x] A vehicle `vehicles.json` doesn't have gets a pin and a sheet without the Bus and Doors rows.
- [x] × returns to the stop sheet the pin was tapped from, or to the bare map. Back goes: vehicle sheet, the stop sheet it was opened from, the bare map, out of the site.
- [x] A vehicle sheet is never remembered across a reload.
- [x] Plates and times use fixed-width digits. Times show in 24-hour Europe/Istanbul time, whatever the phone is set to.
- [x] Unmatched vehicles appear in no stop sheet.

Losing contact:

- [x] Once the newest answer is 10 s old, pins stop and turn grey. At 60 s old they are removed. The stop dots stay, and the next answer brings everything back.
- [x] A banner reads "No connection · last updated 16:52:10" once the newest answer is 10 s old and the page has been visible for the last 10 s. A page that comes back from hidden and gets an answer shows no banner.
- [x] While the response says upstream can't be reached, a banner reads "Live positions unavailable right now. Showing estimates."
- [x] Nothing detects a tab older than the backend.
- [x] Checked in a phone-sized browser window against a local backend and logger: a pin moves with its bus; stopping the backend greys the pins and then removes them; stopping the logger shows the upstream banner within 10–13 s.

## Comments

- **The page asks in `apps/web/src/live.ts`**, every 3 s by a timer while it is visible. Hiding it stops the timer and abandons the ask that is waiting. Showing it asks at once.
  - Each ask is abandoned 3 s after it was made, which is when the next one is made, so one ask waits at a time. The 3 s cover reading the answer's body too.
  - **No answer** is a `fetch` that fails, an abandoned ask, a status that is neither 2xx nor 304, a body that isn't JSON, and an answer with no `Date` the page can read. The last has no test.
  - **In a browser the page never sees a 304.** The browser's cache sends the ETag, and hands the page a 200 with the stored body and the new answer's `Date`. The page's own handling of a 304 is for a client with no cache, and the tests are one.
- **The time on the page comes from `Date` only.** How old an answer is comes from two readings of the phone's clock: one when it arrived and one now. The user should know this one.
  - A timer was the other way to count, and a timer stands still in a locked phone. Two readings don't.
  - The cost: a phone whose clock is set 10 s or more forward while the page is open shows grey pins until the next answer, at most 3 s later.
- **A pin is 30 px in a 42 px target**, drawn over the stop dots: fill `#333333`, a dotted ring and a "?" in `#8592a0`.
  - A screen reader reads a pin as "Unknown Ring 06 DF 8063". Nothing on the map shows the plate.
  - **Grey is half see-through and without color.** The user should know this one. The unmatched pin is dark grey already, so an old one mostly looks faded.
  - A pin jumps to each new fix. Nothing moves it smoothly between two.
  - The map doesn't move to a tapped pin, as it does to a selected stop.
- **The vehicle sheet** has the rows in the spec's order. Bus reads the brand and the model from the route data, with a space between.
  - Times are formatted by `formatTime` in `time.ts`, with luxon: Turkey's zone, 24-hour, Latin digits.
  - The plate, Listed at and the banners have `tabular-nums`.
  - The two sheets share their frame, the title and the ×, in `SheetFrame.tsx`.
- **A vehicle sheet is a history entry, as a stop sheet is.**
  - From the bare map it adds one entry. From a stop sheet it adds one over the stop sheet's, and holds that stop as `from`. From another vehicle sheet it takes that sheet's entry.
  - The stop under a vehicle sheet stays the selected one: its dot keeps its ring, and the phone still stores it.
  - A stop dot tapped while a vehicle sheet is open over a stop sheet: the page goes back one entry and puts the new stop sheet in it. Back from there is the bare map, as from any stop sheet.
  - **A reload leaves a vehicle sheet's entry with `history.back()`.** The page comes back at the stop sheet under it, or at the bare map. Forward reaches the entry again, and shows the sheet if its vehicle is on the map.
- **A vehicle sheet closes by itself when its vehicle isn't on the map any more.** The user should know this one. The spec doesn't say what the sheet does then.
  - It closes when an answer no longer has its vehicle, and at 60 s without contact, with its pin. It closes as × does, and doesn't open again when the pin comes back.
  - **Every blind spot closes it**: while upstream can't be reached the backend's response has no vehicles.
  - **It stays through a long hide.** A page that comes back with an answer over 60 s old shows no pins, as the spec has it, and nothing in the sheet's place. The answer it asks for brings both back. With no answer for 10 s the sheet closes.
- **One banner shows at a time**, at the top left, and stops short of the map's buttons.
  - "No connection" comes before the upstream banner. A page that has lost contact can't know what upstream does.
  - The upstream banner shows only while the newest answer is under 10 s old.
  - **"Visible for the last 10 s" is read as written.** The user should know this one. A banner that shows goes when the page is hidden and shown again, and comes back after 10 visible seconds with no answer.
  - A page that never had an answer says "No connection" with no time, by the same rule.
  - **The route data's "No connection", from ticket 42, still shows at once** when that ask fails, while the live response has no answer under 10 s old either. A backend that answers the one ask is there.
  - "Showing estimates." is the spec's copy. No estimate is on the page yet.
- **Unmatched vehicles appear in no stop sheet** with no code: a stop sheet lists nothing yet.
- **Not done**: nothing detects a tab older than the backend, as the ticket has it. The vehicle sheet doesn't turn grey with its pin.
- **Tests**: 58 in `apps/web/src/`, of which 25 in `App.live.test.tsx` and 10 in `App.vehicle.test.tsx` are new. The whole suite passes, 271 tests, against a throwaway Postgres in Docker.
  - The 25 hold the phone's clock, which starts hours off the backend's. The backend's time travels in `Date`. Hiding and showing is `visibilityState` set by the test.
  - One test runs in New York's zone with the phone set to Persian, which has digits of its own.
  - The 10 tap pins on the real clock and count history entries.
  - **Fixed-width digits have no test.** They are classes, read back in the browser by hand.
  - jsdom goes back in history a little after it is told to. Under a held clock the tests move it on 1 ms first.
  - The older tests' backend now answers by path, with a live response that has no vehicles.
- **Checked by hand on 2026-10-09**, in a 375 by 812 browser window against a local backend and logger, a made-up upstream with two vehicles and a throwaway Postgres in Docker:
  - Two dark pins with a dotted ring and a "?". The pin of the vehicle that drives moved from one screenshot to the next.
  - `06 ZZ 0001`, which `vehicles.json` doesn't have: "Unknown Ring", Departure "Unknown", the plate, Listed at 10:14, "No arrival estimate.", no Bus and no Doors. Its pin got a ring.
  - `06 GE 5351`: Bus "Mercedes-Benz Intouro", Doors 2. Going from one pin to the other added no entry.
  - × from a sheet opened on the bare map: the bare map and the pill.
  - From the "Garajlar" stop sheet: a pin added one entry, the dot and the pin both had their rings, and × returned to "Garajlar". A reload with the vehicle sheet open came back at "Garajlar".
  - Backend stopped: the pins were grey 10.0 s after the last answer and gone at 60.0 s. The stop dots and the stop sheet stayed. The banner read "No connection · last updated 10:16:46".
  - Backend started again: the pins were back and the banner gone within 4 s.
  - Logger stopped: "Live positions unavailable right now. Showing estimates." came 11.5 s later, and the pins went with it.
  - The asks were 3 s apart, and the browser's log had only `GET`s for `/live`. With an unchanged response the page got a 200 each time with a newer `Date`, and no "No connection". The same ask over curl with the ETag got a 304.
  - **The browser here says a page is hidden**, and says so again every few seconds. For the banners the page was made to read as visible. So hiding and showing was tried by the tests only.
  - **Not checked**: a real phone, a locked phone, a phone set to another zone or language, Cloudflare's error page for real, and whether the browser sent the ETag: its log shows the 200 the page gets.
- **The review** found three words the glossary avoids, and no other rule broken. Against the spec it found two faults, each now a test:
  - With no answer for the route data and answers for the live response, the banner read "No connection · last updated" with the time of the answer just received, over live pins.
  - After a long hide the stop sheet under a vehicle sheet showed until the answer came, and its × closed only the vehicle sheet's entry, so it seemed to do nothing.
  - Also from it: `SheetFrame`, and `stopOf` in `sheet.ts`. `ringed` became `selectedVehicle`, as the glossary keeps "ring" out of code. `timeOfDay` became `formatTime`, as the glossary avoids "time of day". The times in `live.ts` end in `At` and `Since`. A comment said "bus". The tests' repeated answers have names.
  - It called the vehicle sheet closing by itself not asked for. It is kept, and is the note above.
  - Left as it is: after a stop dot is tapped from a vehicle sheet over a stop sheet, Forward returns to the vehicle sheet's entry, which still names the first stop. Its dot is the selected one there, and × lands on the second stop's sheet.
  - Left as it is: `App.tsx` reads the live response's fields itself. Two test files each have their own `pin` and their own backend.
