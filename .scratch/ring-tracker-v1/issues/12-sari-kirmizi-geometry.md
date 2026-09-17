# Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?

Type: task
Status: resolved

## Question

Measuring fix gaps for [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) dropped fixes more than 80 m off the route.
- Those dropped fixes caused 16–20% of the fix gaps over 60 s.
- They sat p50 191 m off the route, mostly on Sarı-Kırmızı trips around `isBank` and `havacilik` ([fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md)).

If the path in `data/geojson/` is wrong there, every stop passage on that stretch is misplaced or dropped.

- Plot the off-route fixes against Sarı-Kırmızı's two sections and find where the path and the buses part.
- Is it the path, a detour some trips take, or bad fixes? Check the other lines through those stops too.
- If the path is wrong, redraw it from the fixes and have the user check the change. Record what changed, and rerun the share of off-route fixes.
- `havacilik` sits on a turnaround the path passes twice, 300 m apart (see [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md)). Say whether that is involved.

## Answer

**No. The geometry is right and `data/geojson/` is unchanged.** The off-route fixes are good fixes the
projection threw away at two turnarounds. Full workings in
[findings.md](../assets/sari-kirmizi-geometry/findings.md), branch `research/sari-kirmizi-geometry`.

- **The path is not wrong.** Near both stops all five lines that serve them draw the same road
  vertex for vertex (~1 km of path each, p50 and max both 0 m apart), so Sarı-Kırmızı is not the odd
  one out. And the buses agree with the drawing: the dropped fixes sit **p50 2 m** from the path.
  99.1% are within 80 m of it, 98.7% within 25 m.
- **It is not a detour and not bad fixes.** It is the projection's forward-only search window
  `[s_prev - 50, s_prev + max(400 m, 30 m/s * dt)]`. 96.7% of dropped fixes sit *behind* the window;
  2.4% ahead of it; only 0.9% are genuinely more than 80 m off the path. The window snaps `s` onto a
  turnaround's return leg before the bus has driven the near leg, and from then on the stretch the bus
  is really on is behind the window and every fix there is dropped. Traced fix by fix on a
  coverage-1.0 trip in [out/trace_leapfrog.txt](../assets/sari-kirmizi-geometry/out/trace_leapfrog.txt).
- **Yes, the havacilik turnaround is involved — and there is a second one.** The two hotspots are the
  isBank→doguYurtlar→isBank spur (8,069 dropped fixes, 54.2%) and the havacilik out-and-back (5,742,
  38.6%); 92.8% together. "Around isBank" is that spur: only 33 dropped fixes have isBank as their
  nearest stop, because doguYurtlar sits 335 m along it. **Every line that drives those turnarounds
  shows it**, all with `d_true` p50 2 m — Sarı-Kırmızı dominates only by trip count, so this was never
  a Sarı-Kırmızı problem.
- **The share of off-route fixes, rerun** against the whole path: **0.022%** (134 of 620,411), against
  the filter's 2.398% — **111× too many**. Per line, 0.000% (Kahverengi) to 0.061% (Gri Akşam). None of
  the 134 is at isBank or havacilik; they are garage and off-campus rows at a1Kapisi, a2Metro, garajlar
  and ydyo.
- **What it cost.** Gaps over 60 s fall **38%** (7,619 → 4,803) once the good fixes are kept. 2,109 trips
  (33%) go blind through the doguYurtlar spur for a median 52 s, straddling the 60 s threshold that
  decides whether a passage is kept; 2,606 (41%) at havacilik, usually a single fix. So stop passages on
  those stretches *are* being lost — the harm this ticket expected from bad geometry, by a different cause.
- **No redraw, so nothing for the user to check.** `data/geojson/` is untouched.

Two things this ticket does **not** settle, both moved to
[Should the projection follow a bus through a turnaround?](17-turnaround-projection.md): what the
projection rule should be (judging distance against the whole path makes `s` non-monotonic at exactly
these turnarounds, so a corrected passage count needs the rule first), and which leg of a turnaround a
stop sits on — `geometry.txt` puts `havacilik` on the first leg for Sarı-Kırmızı and Lacivert and the
second for Mor and both Gri lines, on identical geometry.
