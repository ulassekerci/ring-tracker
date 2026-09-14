# Which ghost-bus predictor, and what accuracy is good enough?

Type: grilling
Status: open
Blocked by: 02, 03

## Question

Given how common ghost buses are and how the timetable-only baseline performs, which predictor should v1 use to place ghost buses and estimate arrivals?

- Which approach, and what accuracy bar must it clear in a replay against the legacy logs before shipping?
- Are holiday logs excluded from the data it learns from, or kept with a holiday flag?
- What uncertainty does the predictor hand to the map?
- Should history be kept separately for in-semester and out-of-semester periods? A profile trained on a different kind of period can do worse than the timetable, and out-of-semester trips are faster.

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **The stop minutes were guesses.** The `mins` in `lines.json` were the user's estimates, not measurements, and they've been removed. The timetable baseline in [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md) used them. So "the timetable runs too slow" (Sarı-Kırmızı 31.8 min against a timetabled 37.9) measures those guesses, not a published timetable. Any stop timing the predictor needs has to come from the logs.
- **Mor Ring's 00:30 has no tracked history.** It runs every weekday night, but upstream never lists it: it was logged on 1 of 193 nights. It is a ghost bus every time, so the predictor has nothing from that departure to learn from. The schedule file lists it like any other departure, with no "never tracked" flag.

From [What should the new logger store?](05-logger-storage.md):

- **What history looks like.** Trips are derived nightly, one per departure, with a status: tracked, ghost bus or uncovered.
  - Uncovered departures overlapped a logger or upstream outage, so they aren't evidence of a ghost bus.
  - Tracked trips have `plate`, `started_at`, `finished_at` and an end (arrived or lost).
  - Stop passages give when each trip reached and left each stop, interpolated along the route. That's the stop timing this ticket needs.
  - Nothing derived exists for today until the nightly run.
- **Holidays and `unknown` days have no trips.** Their observations are kept, and the derivation can be extended if the predictor wants them.
- **Assigned buses (live only, draft rules, not decided).** Upstream lists a vehicle about 8 min before the departure it expects it to drive, so a departure can be known to have a working bus before it leaves.
  - A listing gets the departure due at `listed_at` + 8 min ± 1 in our timetable. Upstream's phantom Sarı-Kırmızı 17:00 listing, at about 16:52, gets nothing.
  - It loses the departure if the vehicle is still in the garage 3 min after departure time, or hasn't started by the end of the window.
  - The vehicle that starts a departure drives it, assigned or not. If two are assigned one departure, the first to start drives it.
  - After a coverage gap, a plate listed before the gap keeps its assignment. A plate first seen after the gap gets none.
  - **Gap in the signal:** a vehicle driving back-to-back trips is never assigned its next departure, because upstream doesn't list it again. That was 1,020 of 2,277 matched spring trips. So a departure with no assigned bus isn't necessarily a ghost bus, and how strong that signal is hasn't been measured.
