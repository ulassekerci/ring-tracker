# 59: Ghost buses on the map

Status: ready-for-agent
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

- [ ] A ghost-bus departure in the response adds the range at each stop passage a rider can board and at the trip's last stop. Its estimates count from its departure time.
- [ ] The horizon of each range is counted from the departure time, not from now.
- [ ] A ghost bus is finished once even the late end of its range has the bus at its last stop. It then leaves the response.
- [ ] The backend works that range out on every line with a profile. On a line whose estimates don't show, it is used for this only. With no profile, the ghost bus is finished when its window closes.

The page:

- [ ] A ghost bus is a pin in its section's colour with the ghost icon, where the profile's median puts it along the route at this moment. It glides like a tracked pin.
- [ ] A ghost row leads with the range, "10–13 min", with "most likely 12 min" under it, and "Departure 17:05, no signal. Probably between BÖTE Karşısı and ODTÜKENT Spor Salonu."
- [ ] Kırmızı rows read "Departure 17:05 as Sarı Ring, no signal."
- [ ] The row drops once the late end of its range has passed.
- [ ] "Probably between X and Y" is read from the stop ranges the page holds: X is the last stop along the route whose range has ended, and Y is the first whose range hasn't begun. Until a range has ended, X is the line's first stop. With none still to begin, Y is the line's last stop.
- [ ] The pin is always inside that stretch.
- [ ] A range more than 6 min wide, by the numbers the rider sees, gets a "!" next to it.
- [ ] The pin opens the ghost sheet: Departure, Probably between, and Confidence as "p10–p90 ±1.4 min". No plate.
- [ ] Confidence is half the time between the two ends of the range at the next stop, as the response holds them. The next stop is the first stop a rider can board whose likely time hasn't passed, or the last such stop once none is left. It gets a "!" when that stop's row has one.
- [ ] While the sheet is open, the map draws what is left of the section the pin is on, from the pin to the section's end.
- [ ] On a line whose estimates don't show, a ghost bus has no pin, and its row reads "running · position unknown" at every stop until the ghost bus is finished.
- [ ] Rows use words, not percentiles: "most likely", "probably between", "no signal". No trip counts. The one percentile on the page is the Confidence.
- [ ] Tests cover "Probably between" at the start, in the middle and at the end of a trip, the Confidence's next stop, and the moment a ghost bus is finished.
- [ ] Checked in a phone-sized browser window with the clock set inside a departure nobody started.
