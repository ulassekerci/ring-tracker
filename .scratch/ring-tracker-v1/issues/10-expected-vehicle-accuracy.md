# How often does the expected-vehicle rule get ghost buses wrong?

Type: research
Status: open

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) decided that, live, a departure is a ghost bus from its departure time unless a vehicle is expected to drive it:

- its assigned bus, under the draft rules in that ticket's comments, or
- a vehicle on a trip of the same line that is due back at the first stop before the departure's window closes.

If the expected vehicle loses the departure (still in the garage 3 min after departure time, or not started by the end of the window), the departure becomes a ghost bus then.

Nobody has measured how good that call is. Replay it on the legacy logs for spring 2026 and Summer School 2026, as if live:

- **False ghost buses**: departures called a ghost bus that a vehicle then started. How many, and for how long was the wrong ghost bus shown?
- **Missed ghost buses**: departures with an expected vehicle that turned out to be ghost buses. How many, and how long until the rule noticed?
- Split both by line, semester status and which kind of expected vehicle it was.
- The legacy logs have no listings. Infer them as [presence.py](../assets/logger-storage/presence.py) did.
- "Due back" needs an arrival estimate for the returning trip. Use the line's median trip duration in that semester status, from departures within ±30 min.
- Which parts of the rule cause most errors? Would a different garage wait (3 min) or listing offset (8 ± 1 min) fix them?
- Is the call good enough to show a ghost bus from its departure time, or does the map need a softer state until the window closes? The answer feeds [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).

## Comments

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **A case this replay can't see: an assigned bus that leaves for another service.** It keeps its departure until the window closes. In Nov 2025–Jan 2026, 06 GE 5352 ran a temporary extra service at about 17:00; whether upstream listed it is unknown.
  - Spring and Summer School have no such runs, and fall 2025's garage rows are only in the 2026-01-18 backup.
  - It's handled in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md).
