# 55: Tracked buses on the map

Status: ready-for-agent
Blocked by: 45, 49

## What to build

A bus that starts a departure shows as that departure's bus, on the map and in the stop sheets.

- **A start shows at its leave-event**, as soon as the first three steps of the start rule name a departure. The departure reads "departed" from then.
- **The start is taken back** only on evidence: the vehicle goes into the garage or comes back to the first stop before it confirms, or step 4 rejects it.
- **The bus** is a pin in its section's colour, with rows at the stops ahead of it and a vehicle sheet.

Estimates come with [58](58-estimates-for-tracked-buses.md). Until then a tracked bus reads as it does on a line whose estimates don't show: its pin on its latest fix, and "N stops away". Lost tracking comes with [61](61-lost-tracking-and-blind-spots-on-the-map.md). Until then a trip ends on the map when its listing closes.

Rules and numbers: [part 6](../spec.md#6-live-rules), A departure's states, and A start, and a start taken back; [part 4](../spec.md#4-derivation), Starts; [part 7](../spec.md#7-the-two-responses-and-the-page), the tracked lines of the live response, The map, The stop sheet and The vehicle sheet. Detail: [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md), [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The live rule:

- [ ] The backend runs the start rule and the trip rules of the derivation on the record as it reads it: the same code, with nothing copied.
- [ ] A start shows at its leave-event, once steps 1–3 name a departure. The departure is tracked from then, whichever vehicle it is and whatever state the departure was in.
- [ ] The vehicle's trip opens there too, so a later leave-event is that trip passing through.
- [ ] The start is taken back when, before it confirms, the vehicle is in the garage, which is known 2 min after it goes in.
- [ ] It is taken back when, before it confirms, the vehicle comes back within 200 m of the first stop.
- [ ] It is taken back when step 4 rejects it, whenever that comes.
- [ ] Then the vehicle's trip is closed, its tracked pin goes, and the departure is unstarted again. It can be started again.
  - In the garage: the vehicle isn't shown.
  - Back at the first stop, or rejected by step 4: the vehicle is an unmatched vehicle.
- [ ] 25 min without confirming, while listed and out of the garage, changes nothing live.
- [ ] A tracked trip on the map ends on arrival, or when its vehicle starts another trip.
- [ ] A backend restarted mid-trip shows the same trips.
- [ ] A past day's record run through the live rules gives the trips the derivation stored for that day. The only differences are starts that never confirmed and were never taken back.

The response:

- [ ] A tracked departure names its vehicle and says when it started.
- [ ] It adds the point its estimates count from: its latest fix, as a place along the path and a time.

The page:

- [ ] A tracked bus is a pin in its section's colour with a heading notch, on its latest fix.
- [ ] Its rows read "N stops away", with "Estimates for Lacivert Ring aren't reliable enough to show." A row shows only at stop passages still ahead of the bus, and the bus's rows end with its trip.
- [ ] Kırmızı rows name the departure by its first section: "departed 16:40 as Sarı Ring".
- [ ] At a first stop, a departure's row drops at its start and comes back if the start is taken back.
- [ ] A row's status icon matches the pin.
- [ ] The pin opens the vehicle sheet: section swatch, section name and status icon, then "Tracked · departed 16:40", then Departure, Plate, Bus and Doors.
- [ ] While the sheet is open, the pin has a ring and the map draws what is left of that bus's route, from the bus to the end of the line. No other route line is drawn.
- [ ] Tests on made-up records cover a start, each way it is taken back, and a second vehicle starting the departure afterwards.
- [ ] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables.
