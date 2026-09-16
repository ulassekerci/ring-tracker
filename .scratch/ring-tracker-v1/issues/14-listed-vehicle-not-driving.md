# What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?

Type: grilling
Status: open
Blocked by: 10, 13

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) adopted the draft assigned-bus rules: a listing gets the departure due about 8 min later. It loses that departure only if the vehicle is still in the garage 3 min after departure time, or hasn't started by the end of the window.

[Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md) found a ring bus, 06 GE 5352, that ran a temporary extra service with its own route at about 17:00, on 30 weekdays from 2025-11-12 to 2026-01-13. The runs carried Sarı-Kırmızı's color. Which listing it had isn't logged; on 9 of the days its first row is in the garage at 16:52.

- If it was listed at ~16:57, it gets the 17:05. It isn't in the garage 3 min after departure time, so the garage check never fires, and the 17:05 becomes a ghost bus only when the window closes at 17:15. Should an assigned bus lose its departure sooner, for example once it's well away from the first stop without having come within 150 m?
- If it was listed at ~16:52 (upstream's phantom 17:00), it gets nothing. Does anything else need to stop it counting as an expected vehicle?
- Spring's ~16:52 listing (06 DF 8063, often sitting in the garage for about 50 min) is the other known case of a listed vehicle that drives nothing. Should one rule cover both?
- How does the map show a listed vehicle that isn't driving any departure, on a route no line has, while upstream gives it a line's color? This ties in with [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).

Blocked by [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), whose replay shows where the rule goes wrong in spring and summer, and by [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md), which decides whether a run like this can ever start a departure.

## Comments

From [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), replaying Spring and Summer School 2026 (4,816 covered departures):

- **Listed vehicles that drive nothing are common**: 214 of 1,758 spring listings (12%) and 32 of 522 Summer School listings (6%).
  - The 86 of them assigned a departure caused 52 of the draft rule's 132 missed ghost buses.
  - Missed ghost buses are shown as waiting or due back for the whole window, p50 10 min.
- **Spring's ~16:52 listing is always 06 DF 8063** (56 weekday listings, 30 drove nothing).
  - Under 8 ± 1 min it assigns nothing, so it causes no missed ghost bus.
  - When the vehicle then drives the 17:05 (5 times) or 17:35 (3) without being listed again, that departure is a false ghost bus for about a minute.
- **Loss conditions the replay supports**, against the draft rule's 174 false and 132 missed:
  - Unlisted after arriving back: the 65 missed ghost buses it catches are noticed earlier, wrong minutes 1,077 → 667, +3 false. Losing on any unlisting instead adds 24 false.
  - Over 1.5 km from the first stop at +3 min: −138 wrong minutes, +1 false. None of 22 such vehicles started, and 53 of 82 within 150 m did.
    - 06 DN 6789 was parked 5.3 km away all day on 2026-04-29.
    - A run like 06 GE 5352's winter extra service would likely trip it, but these periods have none.
  - Back in the garage later in the window: −23 wrong minutes, no new false ones.
- **These interact with [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md).** The replay measured them together there. Its script has every change as a parameter (`rule.py`), so a combination can be rerun in seconds.
