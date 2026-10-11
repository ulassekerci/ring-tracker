# 56: Assigned buses: waiting and due

Status: resolved
Blocked by: 55

## What to build

Before a departure, the map shows the bus that is going to drive it, and says where that bus is.

- **A listing makes its vehicle expected** for the departure due 0 to 9 min after the listing opened. That is an assigned bus.
- **While it waits** it has a ⏱ pin where it is, and the departure's rows say "Bus is at the garage…", "Bus is waiting at A2 Metro Çıkışı…" or "Bus is on its way to A1 Kapısı…".
- **From the departure time** the departure is due, for at most 3 min.
- **A vehicle that doesn't start its departure loses it.** The departure becomes a ghost bus and the vehicle an unmatched vehicle.

Example: a bus is listed at 20:22 at the garage. It is expected for the 20:30 Mor Ring, and the rows read "Bus is at the garage, departs A1 Kapısı at 20:30."

- **It pulls away from A1 Kapısı at 20:32.** The 20:30 is tracked and reads "departed 20:32 (2 min late)".
- **It is still at the garage at 20:33.** It has lost the 20:30, which becomes a ghost bus. The bus shows as a dark "?" once it is outside the garage.

Continuing buses come with [60](60-continuing-buses.md). The minutes on waiting and due rows come from [57](57-estimates-for-departures-that-havent-started.md): whichever of the two tickets is built second checks them together.

Rules and numbers: [part 6](../spec.md#6-live-rules), A departure's states, Expected vehicles, and A start, and a start taken back; [part 7](../spec.md#7-the-two-responses-and-the-page), the vehicle and departure lines of the live response, The map, The stop sheet and The vehicle sheet. Detail: [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md), [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md), [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md). The look is on branch `prototype/waiting-bus-after-departure`.

## Acceptance criteria

Expected vehicles:

- [x] A listing makes its vehicle expected for the departure due 0 to 9 min after the listing opened. With two departures in that stretch, it gets the one due closest to 8 min after the listing opened. At the same time, the one whose first stop is nearest the vehicle.
- [x] A vehicle is expected for at most one departure at a time. A departure can have several expected vehicles.
- [x] A listing that assigns nothing makes its vehicle expected for nothing until the vehicle finishes a trip.
- [x] A new listing decides afresh, also for a vehicle that was expected for a departure or had lost one. Being replaced this way is not a loss.
- [x] An expected vehicle that hasn't started its departure loses it at the first of: 3 min after the departure time; another vehicle starting the departure; upstream unlisting it; its start being taken back because it went into the garage or step 4 rejected it.
- [x] After a loss the vehicle is expected for nothing until it next finishes a trip or a new listing assigns it a departure. Meanwhile it is an unmatched vehicle, and it can still start the departure it lost.
- [x] A vehicle whose start was taken back at the first stop hasn't lost the departure. It reads as a waiting bus again, and from +3 min as an unmatched vehicle.

A departure's states:

- [x] Due: its departure time has passed, no vehicle has started it, and a vehicle is expected to drive it. At most 3 min.
- [x] Ghost bus, with no vehicle having started it: from the departure time when no vehicle is expected for it then; from the moment its last expected vehicle is lost before +3 min; otherwise from +3 min. It is placed as if it departed on time.
- [x] A start always wins: it turns a not-departed, due or ghost-bus departure into a tracked one, whichever vehicle it is.
- [x] The 3 min is one number in the code, the same for every line.

The response:

- [x] A departure names the listed vehicles expected for it, nearest its first stop first, by their latest fix.
- [x] A waiting vehicle adds where its latest fix is and when it was listed. It also says where that fix is: inside the garage polygon, within 150 m of its departure's first stop, or anywhere else. One fix inside the polygon is enough here.
- [x] An unmatched vehicle that lost a departure names it, while that departure's window is open, and says where its latest fix is in the same way.

The page:

- [x] A waiting bus is a ⏱ pin where the bus is, at the garage or anywhere else, until it starts its departure or loses it. Every expected vehicle that is waiting has its own pin.
- [x] A waiting row reads "departs 20:30" and one of:
  - "Bus is at the garage, departs A1 Kapısı at 20:30.", only while its latest fix is inside the garage;
  - "Bus is waiting at A2 Metro Çıkışı, departs at 15:30.", within 150 m of the first stop;
  - "Bus is on its way to A1 Kapısı, departs at 18:20.", anywhere else.
- [x] A due row reads "due 20:30" and "Bus is waiting at A1 Kapısı, due to depart now."
- [x] A waiting or due row describes the first expected vehicle the response names.
- [x] A late start reads "departed 20:32 (2 min late)".
- [x] A waiting bus's sheet reads Departure, Plate, Bus, Doors and Listed at, and the map draws the whole of its departure's first section. A due bus's status reads "Not departed · due 20:30, departs now · waiting at A1 Kapısı".
- [x] An unmatched vehicle that lost a departure, while that departure's window is open, reads "No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed." Its status reads "Listed, waiting at A1 Kapısı" within 150 m of that departure's first stop, and "Listed" anywhere else.
- [x] With [57](57-estimates-for-departures-that-havent-started.md) built: a waiting row leads with minutes to the stop, and a due row with minutes as if the bus departed now.
- [x] Tests on made-up records cover each assignment rule, each way of losing a departure, the three ways a ghost bus begins, and a restart in each state.
- [x] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables: a bus waiting at the garage, on its way, at the first stop, due, and one that never departs.

## Comments

Note for the builder, from building 55 on 2026-10-10:

- **"departed 20:32 (2 min late)" is on the page already**, in a tracked row and in the vehicle sheet's status. The user asked for it with 55, and for the brackets. It is `copy.tracked.start` and `formatStart` in `apps/web/src/time.ts`: the minutes between the start and the departure time as the page reads the two. So that criterion is to check here, with an assigned bus that starts late, not to build.
- **A route line is one section's**, since 55: what is left of the section a tracked bus is on, as `routeLeft` in `apps/web/src/path.ts` gives it. The user asked for that of a tracked bus. So a waiting bus's line was changed here and in the spec from "the whole line" to the whole of its departure's first section, which the user hasn't said: ask before building it.

Built on 2026-10-11:

- **The rules are the `Expected` class**, `apps/backend/src/expected/expected.ts`. `Today` gives it each row of the record after the trip rules have taken it. `Trips` tells it of a start and of a start taken back, and the backend's clock moves it on.
  - It is made of the record's rows, so a backend started mid-day holds the same. That is tested with a bus waiting, with its departure due, after it lost the departure and after it started it late.
  - **Every way of losing a departure leaves the same loss**, which only the vehicle's next listing takes away. So the clock may run ahead of the rows: a loss the clock made before a row was read comes out as it does from the rows in time order.
  - The 3 min is `lostAfter` there, and nowhere else. A departure is due while a vehicle is expected for it.
  - The 150 m is the trip rules' `atFirstStop`: the distance a leave-event is read by.
- **A waiting bus is shown wherever it is**: in the garage and outside the campus polygon too. A vehicle that lost its departure is an unmatched vehicle, so it is shown only outside the garage and inside the campus polygon.
- **What the spec didn't say, and the rules now do.** The user should know these.
  - **A vehicle that starts another departure than the one it is expected for stays expected for that one**, until it loses it at +3. That departure reads "due" for up to 3 min, and its rows say nothing about a bus, since the first vehicle the response names is on a trip. They say nothing also when a second expected vehicle is waiting, which has its own pin. In the whole imported record a waiting vehicle started another departure once, and 14 times a listing that opened during a trip assigned its vehicle a departure. The user chose on 2026-10-11 to leave it until [60](60-continuing-buses.md), whose rule alone says what a vehicle on a trip is expected for. Part 6 and 60 say so now.
  - **Of two departures as close to 8 min after a listing opened, the earlier.** It takes two departures 2 min apart or less. The spec says it now.
  - **Of two at the same time, the vehicle's first fix after the listing opened decides.** Until that fix the vehicle is expected for neither. The spec says it now.
  - **A listing that assigns a departure another vehicle has already started** makes its vehicle one that lost it, at once. It reads "It was due to drive the 20:30 Mor Ring and hasn't departed." while the window is open. The backend reads the two in either order and shows the same.
  - **A vehicle whose own start stands on a departure** is neither waiting for it nor has lost it, also once its trip has ended.
  - **An unlisting is always a loss, and a new listing always decides afresh.** The two exceptions for a blind spot are [61](61-lost-tracking-and-blind-spots-on-the-map.md)'s.
  - **"Until it next finishes a trip" changes nothing yet**: a vehicle that finishes a trip is expected for nothing until 60. A vehicle names the departure it lost until that departure's window closes or a new listing opens.
- **A listing that opens within a few seconds of a start being taken back by the clock** can be read differently by a backend that ran all day and one started later, as 55's note has it of the garage. Not seen in the record.
- **The response**, as part 7 has it:
  - A departure that hasn't started has `expected`, the plates, only while it names one. Its state can be `due`.
  - A waiting vehicle has `lat`, `lng`, `listedAt` and `at`: `garage`, `firstStop` or `elsewhere`. An unmatched vehicle that lost a departure has `lost`, its line and time, and `at`.
  - **A page loaded before this backend is deployed** shows a waiting bus as a "?", and a due departure above the heading as "departs A1 Kapısı at 20:30", until it is reloaded.
- **The page**:
  - **The ⏱ is lucide's `Timer`** in a pale circle with a grey ring, as the tracked mark is lucide's `Bus`. `WaitingMark` is the pin, the row's icon and the sheet's.
  - **The ring is dotted on a due row only**, as in the prototype. The pin and the sheet's title keep the solid ring while the departure is due. Part 7 says a row's icon matches the pin. The user should know this one.
  - **A due row has the dotted ⏱ with or without a bus to describe.**
  - Waiting and due rows are above the "Not departed yet" heading. They read "departs 20:30" or "due 20:30" at the right, where 57's minutes go.
  - Every row of a departure has its sentence. The prototype left it out of a second row.
  - **A due bus that isn't at the first stop** reads "Bus is at the garage, due to depart now." or "Bus is on its way to A1 Kapısı, due to depart now.", and its sheet "Not departed · due 20:30, departs now · at the garage". The spec has the first stop's wording only.
  - **A waiting bus's status names the first stop once**: "At the garage · departs A1 Kapısı at 20:30", "Waiting at A1 Kapısı · departs at 20:30", "On its way to A1 Kapısı · departs at 20:30". The prototype read "· departs A1 Kapısı at 20:30" in all three. The spec has these now. The user should know this one.
  - A vehicle that lost a departure names it by its line's first section: "the 17:05 Sarı Ring". The spec says so now. A plain unmatched vehicle has no line of status.
  - The pin is read out as "Mor Ring 06 BK 1001, waiting".
  - **A waiting bus has no pin until the route data has arrived**, as its line names it.
  - **The route line is the whole of the departure's first section**, which the user chose here when asked.
- **Two lines of part 7 disagree about a due row with no bus to describe, on a line whose estimates don't show.** One says it reads its minutes and "due 20:30". The other says a due row there reads "departs Doğu Yurtlar at 19:00". It reads "due 19:00" alone now, with the sentence about estimates. The user should know this one.
- **"Waiting bus" has no entry in `GLOSSARY.md`**, and the code names it now: `WaitingVehicle`, `kind: 'waiting'`.
- **"With 57 built" is left for [57](57-estimates-for-departures-that-havent-started.md)**, which is built second.
- **Recorded days through the rules**: 2026-09-10 to 2026-10-09 of the imported record, as one `Today` given a read every 10 s. Run by a script that isn't kept.
  - A vehicle began waiting 184 times and went from waiting to tracked 165 times. 7 times one was shown as having lost its departure. Departures were due for 224 min in all.
  - **The 17:05 Sarı-Kırmızı's assigned bus pulls away from A2 Metro Çıkışı at about 17:00**, on 2026-09-28, 09-30, 10-01 and 10-07. That is before the window opens at 17:02, so it is no start, and the stored trips have the 17:05 as a ghost bus on all four days. The page reads "Bus is on its way to A2 Metro Çıkışı, departs at 17:05" of a bus that is driving away, then "due to depart now" until 17:08. The user should know this one.
  - **Memory**: the script's heap was 17 to 21 MB after a collection at each day's end, with that day's rows in it, the same on the last day as on the first. So what the rules keep doesn't grow from day to day. It peaked at 62 MB. The backend's own process wasn't measured.
- **In the browser**, 375 × 812, with 2026-09-28's rows copied into a throwaway database's tables as a logger writes them, second by second, and a backend whose clock was set to that day:
  - **At the garage**: 06 DN 6789, listed 18:12, read "At the garage · departs A1 Kapısı at 18:20" under Kahverengi Ring.
  - **On its way, then at the first stop**: 06 DV 5326 read "On its way to A2 Metro Çıkışı · departs at 17:35", and A2 Metro Çıkışı's row "Bus is waiting at A2 Metro Çıkışı, departs at 17:35." once it was within 150 m.
  - **Due**: at 17:35 the row read "due 17:35" with the dotted ⏱ and "Bus is waiting at A2 Metro Çıkışı, due to depart now.", and the sheet "Not departed · due 17:35, departs now · waiting at A2 Metro Çıkışı". The open sheet became "Tracked · departed 17:36 (1 min late)" with the next answer after the start.
  - **One that never departs**: 06 DF 8063 and the 17:05. From 17:08 its sheet read "Unknown Ring", "Listed" and "No arrival estimate. It was due to drive the 17:05 Sarı Ring and hasn't departed."
  - **Lost at the first stop, then a late start**: 06 DN 6789 read "Listed, waiting at A1 Kapısı" from 18:23, and "Tracked · departed 18:23 (3 min late)" under Kahverengi Ring once it pulled away.
  - **The route line** of 06 DV 5326 waiting in the garage ran yellow from A2 Metro Çıkışı to Doğu Yurtlar, with no red.
  - **Not seen in the browser**: two vehicles expected for one departure, and a start taken back. Both are in the tests.

With [57](57-estimates-for-departures-that-havent-started.md) built, on 2026-10-11:

- **A waiting row leads with the minutes to the stop** over "departs 20:30", and a due row with the minutes as if the bus departed now over "due 20:30". Both keep their sentence. A row whose departure has no stop times reads as before.
- Seen in the browser with 2026-10-08's 20:30 Mor Ring: 57's notes have it.
