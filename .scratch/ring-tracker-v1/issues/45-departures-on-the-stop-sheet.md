# 45: Departures on the stop sheet, without estimates

Status: ready-for-agent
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

- [ ] It holds each departure of the service day that hasn't finished: line, departure time and state.
- [ ] A departure is not departed until its departure time, and a ghost bus from then. With no profile, the ghost bus is finished when its window closes, and it leaves the response.
- [ ] These changes come from the backend's clock and change the response.
- [ ] A line whose estimates don't show says so. With no finished nightly run, that is every line.
- [ ] Once a line has no departure left today, it gives its next first departure and the service day that is on. A line with no departure at all today says nothing.
- [ ] A departure on such a line has no stop times.

The stop sheet:

- [ ] A stop sheet has one row per stop passage a rider can board, for each departure that serves the stop. A row with no arrival time is placed by its departure time.
- [ ] A trip's end gets no row, and a line's first stop shows only its departures.
- [ ] A stop a trip passes twice gets two rows. `doguYurtlar` on Sarı-Kırmızı is one stop passage and one row. An out-and-back adds no row: `havacilik` has one.
- [ ] A row is named by the section the bus departs the stop on: "Kırmızı Ring", not "Sarı-Kırmızı Ring". At `doguYurtlar` that is "Kırmızı Ring".
- [ ] Kırmızı rows name the departure by its first section: "departs 17:05 as Sarı Ring".
- [ ] At a stop its section passes twice, a row says "to Doğu Yurtlar", then "to A2 Metro Çıkışı": the first of the section's headsigns after that stop passage. Rows at other stops carry no headsign.
- [ ] Departures that haven't departed sit under a "Not departed yet" heading: every remaining one of the service day. A row reads "departs Doğu Yurtlar at 19:00", naming the line's first stop, with "Estimates for Lacivert Ring aren't reliable enough to show."
- [ ] A ghost bus's row reads "running · position unknown" with the same sentence. It stays at every stop until the ghost bus is finished, and the ghost bus has no pin.
- [ ] A finished line reads "Mor Ring finished for today · first tomorrow 20:30", naming the service day its next first departure is on. A line that doesn't run today isn't mentioned.
- [ ] Rider copy says "departed" and "departs" everywhere.
- [ ] Tests cover which stop passages get a row and how each is named, on all six lines.
- [ ] Checked in a phone-sized browser window with the clock set to a default weekday and a weekend day: the first stops, `doguYurtlar`, `havacilik` and a stop Gri passes twice.
