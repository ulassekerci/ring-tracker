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
- **Mor Ring's 00:30 has no tracked history.** It runs every weekday night, but the feed never lists it: it was logged on 1 of 193 nights. It is a ghost bus every time, so the predictor has nothing from that departure to learn from. The schedule file lists it like any other departure, with no "never tracked" flag.
