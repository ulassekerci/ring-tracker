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
