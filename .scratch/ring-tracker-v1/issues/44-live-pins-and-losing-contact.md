# 44: Live pins and losing contact

Status: ready-for-agent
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

- [ ] The page asks every 3 s while it is visible. It stops while hidden, asks at once when it comes back, and keeps asking through failures.
- [ ] A request with no answer after 3 s is abandoned and counts as no answer.
- [ ] The page sets no request header of its own. An unchanged answer arrives with no body and the page keeps what it holds.
- [ ] The page takes the time from the answer's `Date` header, an unchanged answer's too, and never from the phone's clock.
- [ ] "Not ready" and a Cloudflare error page count as no answer.

Pins and the vehicle sheet:

- [ ] An unmatched vehicle's pin sits on its latest fix: a dark fill, a dotted ring and a pale "?", never Gri Ring's grey. Pins carry no labels.
- [ ] A pin opens the vehicle sheet, and the pin gets a ring.
- [ ] The sheet is titled "Unknown Ring" with the "?" icon. It reads Departure "Unknown", Plate, Bus (make and model), Doors, Listed at, then "No arrival estimate."
- [ ] A vehicle `vehicles.json` doesn't have gets a pin and a sheet without the Bus and Doors rows.
- [ ] × returns to the stop sheet the pin was tapped from, or to the bare map. Back goes: vehicle sheet, the stop sheet it was opened from, the bare map, out of the site.
- [ ] A vehicle sheet is never remembered across a reload.
- [ ] Plates and times use fixed-width digits. Times show in 24-hour Europe/Istanbul time, whatever the phone is set to.
- [ ] Unmatched vehicles appear in no stop sheet.

Losing contact:

- [ ] Once the newest answer is 10 s old, pins stop and turn grey. At 60 s old they are removed. The stop dots stay, and the next answer brings everything back.
- [ ] A banner reads "No connection · last updated 16:52:10" once the newest answer is 10 s old and the page has been visible for the last 10 s. A page that comes back from hidden and gets an answer shows no banner.
- [ ] While the response says upstream can't be reached, a banner reads "Live positions unavailable right now. Showing estimates."
- [ ] Nothing detects a tab older than the backend.
- [ ] Checked in a phone-sized browser window against a local backend and logger: a pin moves with its bus; stopping the backend greys the pins and then removes them; stopping the logger shows the upstream banner within 10–13 s.
