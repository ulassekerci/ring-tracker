# 56: Assigned buses: waiting and due

Status: ready-for-agent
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

- [ ] A listing makes its vehicle expected for the departure due 0 to 9 min after the listing opened. With two departures in that stretch, it gets the one due closest to 8 min after the listing opened. At the same time, the one whose first stop is nearest the vehicle.
- [ ] A vehicle is expected for at most one departure at a time. A departure can have several expected vehicles.
- [ ] A listing that assigns nothing makes its vehicle expected for nothing until the vehicle finishes a trip.
- [ ] A new listing decides afresh, also for a vehicle that was expected for a departure or had lost one. Being replaced this way is not a loss.
- [ ] An expected vehicle that hasn't started its departure loses it at the first of: 3 min after the departure time; another vehicle starting the departure; upstream unlisting it; its start being taken back because it went into the garage or step 4 rejected it.
- [ ] After a loss the vehicle is expected for nothing until it next finishes a trip or a new listing assigns it a departure. Meanwhile it is an unmatched vehicle, and it can still start the departure it lost.
- [ ] A vehicle whose start was taken back at the first stop hasn't lost the departure. It reads as a waiting bus again, and from +3 min as an unmatched vehicle.

A departure's states:

- [ ] Due: its departure time has passed, no vehicle has started it, and a vehicle is expected to drive it. At most 3 min.
- [ ] Ghost bus, with no vehicle having started it: from the departure time when no vehicle is expected for it then; from the moment its last expected vehicle is lost before +3 min; otherwise from +3 min. It is placed as if it departed on time.
- [ ] A start always wins: it turns a not-departed, due or ghost-bus departure into a tracked one, whichever vehicle it is.
- [ ] The 3 min is one number in the code, the same for every line.

The response:

- [ ] A departure names the listed vehicles expected for it, nearest its first stop first, by their latest fix.
- [ ] A waiting vehicle adds where its latest fix is and when it was listed. It also says where that fix is: inside the garage polygon, within 150 m of its departure's first stop, or anywhere else. One fix inside the polygon is enough here.
- [ ] An unmatched vehicle that lost a departure names it, while that departure's window is open, and says where its latest fix is in the same way.

The page:

- [ ] A waiting bus is a ⏱ pin where the bus is, at the garage or anywhere else, until it starts its departure or loses it. Every expected vehicle that is waiting has its own pin.
- [ ] A waiting row reads "departs 20:30" and one of:
  - "Bus is at the garage, departs A1 Kapısı at 20:30.", only while its latest fix is inside the garage;
  - "Bus is waiting at A2 Metro Çıkışı, departs at 15:30.", within 150 m of the first stop;
  - "Bus is on its way to A1 Kapısı, departs at 18:20.", anywhere else.
- [ ] A due row reads "due 20:30" and "Bus is waiting at A1 Kapısı, due to depart now."
- [ ] A waiting or due row describes the first expected vehicle the response names.
- [ ] A late start reads "departed 20:32 (2 min late)".
- [ ] A waiting bus's sheet reads Departure, Plate, Bus, Doors and Listed at, and the map draws the whole of its departure's first section. A due bus's status reads "Not departed · due 20:30, departs now · waiting at A1 Kapısı".
- [ ] An unmatched vehicle that lost a departure, while that departure's window is open, reads "No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed." Its status reads "Listed, waiting at A1 Kapısı" within 150 m of that departure's first stop, and "Listed" anywhere else.
- [ ] With [57](57-estimates-for-departures-that-havent-started.md) built: a waiting row leads with minutes to the stop, and a due row with minutes as if the bus departed now.
- [ ] Tests on made-up records cover each assignment rule, each way of losing a departure, the three ways a ghost bus begins, and a restart in each state.
- [ ] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables: a bus waiting at the garage, on its way, at the first stop, due, and one that never departs.

## Comments

Note for the builder, from building 55 on 2026-10-10:

- **"departed 20:32 (2 min late)" is on the page already**, in a tracked row and in the vehicle sheet's status. The user asked for it with 55, and for the brackets. It is `copy.tracked.start` and `formatStart` in `apps/web/src/time.ts`: the minutes between the start and the departure time as the page reads the two. So that criterion is to check here, with an assigned bus that starts late, not to build.
- **A route line is one section's**, since 55: what is left of the section a tracked bus is on, as `routeLeft` in `apps/web/src/path.ts` gives it. The user asked for that of a tracked bus. So a waiting bus's line was changed here and in the spec from "the whole line" to the whole of its departure's first section, which the user hasn't said: ask before building it.
