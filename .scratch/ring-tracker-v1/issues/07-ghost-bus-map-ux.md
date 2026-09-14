# How should ghost buses and arrival estimates look on the map?

Type: prototype
Status: open
Blocked by: 03

## Question

On a phone at a stop, how does a rider tell a tracked vehicle from a ghost bus, and how do they see upcoming arrivals?

- How a ghost bus pin differs from a tracked pin, and how uncertainty shows.
- How a rider picks a stop and reads its next arrivals, tracked and ghost.
- What the map shows when a line has no departures in progress.

## Comments

From [What should the new logger store?](05-logger-storage.md):

- **Assigned buses are for the live map.** About 8 min before a departure, upstream lists the vehicle it expects to drive it, usually still in the garage. The map can show that a departure has a bus, and where it's waiting, before the bus leaves. Otherwise it only knows once the bus starts, a median 1.0–1.4 min after departure time. The draft rules and the back-to-back gap are in the comments on [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md).
- **Departure states in progress** (not due yet, bus waiting, driving) are live state and aren't stored. How they read to riders belongs here.
- **A listed bus isn't always a driving bus.** Upstream's timetable expects a Sarı-Kırmızı 17:00 on default weekdays that doesn't exist, so it lists a bus at about 16:52. On 21 of 47 spring weekdays that bus never left `a2Metro`, sometimes sitting listed in the garage for about 50 min.

From [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md):

- **Every estimate has a range and a trip count.** The predictor hands over an estimate, its p10–p90 range and how many past trips it's based on. For a ghost bus's position the range is a stretch of route. For an arrival it's a time range.
- **Departures that haven't started get estimates too**, counted from their departure time.
- **When a departure becomes a ghost bus.**
  - From its departure time, unless a vehicle is expected to drive it: its assigned bus, or a same-line vehicle due back at the first stop in time.
  - If that vehicle loses the departure, it becomes a ghost bus then.
  - How often this is wrong: [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md).
- **Some estimates are hidden, per line and semester status, when the replay says they miss the bar:**
  - **Ghost buses**: no pin and no ghost-bus arrival estimates. The map says the departure is running, position unknown. Tracked buses on the line are unaffected.
  - **Tracked buses**: arrival estimates are hidden for whichever horizon fails (up to 10 min ahead, or beyond). The map shows how many stops are left instead. Live pins always stay.
  - Which lines pass can change as history grows.
