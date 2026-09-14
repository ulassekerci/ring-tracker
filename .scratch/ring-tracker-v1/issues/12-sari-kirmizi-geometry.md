# Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?

Type: task
Status: open

## Question

Measuring fix gaps for [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) dropped fixes more than 80 m off the route.
- Those dropped fixes caused 16–20% of the fix gaps over 60 s.
- They sat p50 191 m off the route, mostly on Sarı-Kırmızı trips around `isBank` and `havacilik` ([fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md)).

If the path in `data/geojson/` is wrong there, every stop passage on that stretch is misplaced or dropped.

- Plot the off-route fixes against Sarı-Kırmızı's two sections and find where the path and the buses part.
- Is it the path, a detour some trips take, or bad fixes? Check the other lines through those stops too.
- If the path is wrong, redraw it from the fixes and have the user check the change. Record what changed, and rerun the share of off-route fixes.
- `havacilik` sits on a turnaround the path passes twice, 300 m apart (see [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md)). Say whether that is involved.
