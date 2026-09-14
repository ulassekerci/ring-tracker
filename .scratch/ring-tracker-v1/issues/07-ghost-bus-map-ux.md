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
