# Sarı-Kırmızı's route geometry near isBank and havacilik

Measured on 2026-09-17 for [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](../../issues/12-sari-kirmizi-geometry.md).
Everything was read-only SELECTs against `ring_history` (853,783 rows, 6,366 trips, the full log to 2026-09-13).

**The geometry is not wrong. `data/geojson/` is unchanged.** The off-route fixes are good fixes
that the projection threw away at two out-and-backs.

## 1. The drawn paths agree with each other

The same roads are traced once per line geojson, so the five lines that serve each stop are five
independent drawings of the same stretch. Sampling each line's path every 4 m within 250 m of the
stop and measuring to every other line's path:

| stop | path sampled | distance to the other four lines' paths |
|---|---|---|
| isBank | ~1,060 m per line | p50 0 m, **max 0 m** |
| havacilik | 800–1,600 m per line | p50 0 m, **max 0 m** |

The files are identical there, vertex for vertex. Sarı-Kırmızı is not the odd one out, so a
redraw would have to be justified against the buses, not against the other lines.

## 2. The buses agree with the drawn path

Reprojecting every trip (the `research/timetable-baseline-accuracy` `geom.py` / `project.py`,
unchanged; the rebuilt geometry matches that branch's `geometry.txt` exactly) and recording, for
each fix, both distances:

- `d_window` — distance to the path **inside the projection's forward search window**, which is what
  `project.py` reports and what the 80 m filter tests
- `d_true` — distance to the nearest point of the **whole** path

| | p50 | p90 | max |
|---|---|---|---|
| `d_window` of the dropped fixes | 154 m | 277 m | 2,329 m |
| `d_true` of the same fixes | **2 m** | 6 m | 1,383 m |

**14,742 of the 14,876 dropped fixes (99.1%) are within 80 m of the path; 98.7% are within 25 m.**
The filter was measuring the window, not the route.

## 3. What the window does: it jumps across out-and-backs

Classifying every dropped fix by where its true along-route position sits relative to the window:

| | |
|---|---|
| **behind** the window — the bus is on a stretch the window has already passed | 14,395 (96.7%) |
| ahead of the window — the projection lagging | 361 (2.4%) |
| genuinely off-route (>80 m from the path) | 134 (0.9%) |

The mechanism, traced on a clean Sarı-Kırmızı trip (`zxllY17eNZajbz67ixXZC`, 2026-02-25, coverage
1.0 — full trace in [out/trace_leapfrog.txt](out/trace_leapfrog.txt)). The doguYurtlar out-and-back
leaves the route at isBank (s=7456), runs down to doguYurtlar (s=7869) and comes back past isBank (s=8204):

```
   t+s           window   s kept   d_win   true s  true d  what
  1125  [  7296,   8276]     7440       4     7440     3.7
  1156  [  7390,   8370]     8021       4     7616     4.4     <- jumps to the way back
  1180  [  7971,   8421]     8021     134     7818     2.4     DROPPED (2 m from the path)
  1190  [  7971,   8621]     8021      82     7878     1.4     DROPPED (1 m from the path)
  ...                                                          (10 more, all 0-4 m off)
  1232  [  7971,  11021]     8021       2     7975     1.6
```

At t+1156 the bus is really at s=7616, on the way down. The way back is drawn on top of it and is
inside the forward window, so `s` snaps to 8021 — past the stretch the bus has not driven yet.
From then on the window's floor is 7971, the whole bottom of the out-and-back (7725–7975, **doguYurtlar
itself at 7869**) sits behind it, and every fix there is dropped though it is 0–4 m from the road.

## 4. So the two places are the two out-and-backs

Dropped fixes by nearest stop:

| nearest stop | dropped fixes | share | `d_true` p50 | within 80 m of the path |
|---|---|---|---|---|
| **doguYurtlar** (the out-and-back from isBank) | 8,069 | 54.2% | 3 m | 100.0% |
| **havacilik** (the out-and-back) | 5,742 | 38.6% | 2 m | 100.0% |
| a2Metro | 171 | 1.1% | 3 m | 73.7% |
| a1Kapisi | 112 | 0.8% | 3 m | 58.9% |
| garajlar | 78 | 0.5% | 75 m | 75.6% |

Together the two out-and-backs are 92.8%. Only 33 dropped fixes have `isBank` as their nearest stop:
the earlier "around isBank" is this out-and-back, whose nearest listed stop is doguYurtlar 335 m along it.

**The havacilik out-and-back is involved, and it is not the only one.** Both hotspots are places where
the path doubles back: havacilik, whose two directions are drawn 0.4–0.6 m apart but pass the stop 301 m
apart along the route, and the out-and-back down to doguYurtlar, which passes isBank's spot twice 748 m
apart along the route. The effect is not specific to Sarı-Kırmızı — every line that drives those
out-and-backs shows it (havacilik: Sarı-Kırmızı
2,980, Mor 1,247, Lacivert 642, Gri Sabah 591, Gri Akşam 282), all with `d_true` p50 2 m. Sarı-Kırmızı
dominates only because it runs the most trips.

## 5. The true off-route rate

Judging "off-route" against the whole path, which is what the phrase means:

| | fixes | off-route | share |
|---|---|---|---|
| **all lines** | 620,411 | **134** | **0.022%** |
| Sarı-Kırmızı Ring | 419,455 | 112 | 0.027% |
| Gri Ring Akşam | 17,974 | 11 | 0.061% |
| Lacivert Ring | 40,539 | 7 | 0.017% |
| Mor Ring | 66,049 | 2 | 0.003% |
| Gri Ring Sabah | 49,237 | 2 | 0.004% |
| Kahverengi Ring | 27,157 | 0 | 0.000% |

The 80 m window filter dropped 2.398% — **111× too many**. None of the 134 genuine off-route fixes is
at isBank or havacilik; they are at a1Kapisi (46, p50 1,115 m from the path, 664 m from the stop),
a2Metro (45), garajlar (19) and ydyo (7) — garage and off-campus rows, which is what should be there.

## 6. What it cost

**Fix gaps.** Gaps between consecutive kept fixes, over the four fix-gaps.md periods:

| filter | n | >30 s | >45 s | >60 s |
|---|---|---|---|---|
| 80 m window (what fix-gaps.md measured) | 566,973 | 10.00% | 1.89% | 1.34% |
| 80 m from the path | 580,947 | 9.53% | 1.18% | 0.83% |

**Gaps over 60 s fall by 38% (7,619 → 4,803)** once the good fixes are kept. fix-gaps.md attributed
16% (spring+summer 20%) of its over-60 s gaps to this filter; that was counted over gaps *around
passages*, a different denominator, so the two are not directly comparable — but the effect is larger
than it looked.

**Blind stretches.** Runs of thrown-away good fixes, by where they sit:

| out-and-back | runs | trips hit (of 6,364) | blind span p50 | p90 | max |
|---|---|---|---|---|---|
| doguYurtlar | 2,111 | 2,109 (33%) | 52 s | 82 s | 1,492 s |
| havacilik | 2,722 | 2,606 (41%) | 0 s | 94 s | 539 s |

A third of all trips go blind in the doguYurtlar out-and-back for a median 52 s — straddling the 60 s
threshold that decides whether a stop passage is kept. This is the harm the ticket expected from bad
geometry, arriving by a different route.

## 7. Not measured here

Whether correcting this changes stop passage *times* is not answered. Judging distance against the
whole path makes `s` non-monotonic at exactly these out-and-backs, so a corrected passage count needs a
projection that stays monotonic while still following a bus down and back — an algorithm choice, not a
measurement. That is [Should the projection follow a bus through an out-and-back?](../../issues/17-turnaround-projection.md).

## 8. A second finding: which pass of an out-and-back a stop sits on

`geometry.txt` places `havacilik` on different directions of the same out-and-back depending on the
line: Sarı-Kırmızı and Lacivert on the way out (s=3023, s=5071), Mor and the first visit of both Gri
lines on the way back (s=7753, s=3324), and the second Gri visit on the way out again (s=12214 Akşam,
s=13315 Sabah). The geometry is identical, so the stop moves ~300 m along the
route for no physical reason. The DP that chose this minimised mismatch against the per-stop `mins`,
which [What shape should the schedule file have?](../../issues/04-schedule-file-shape.md) removed as the
user's guesses. Whoever places stops from the logs needs a rule for which pass of an out-and-back a stop
belongs to; it is folded into the out-and-back ticket.

## Files

Scripts expect a scratch layout (`venv`, `lib/` with `geom.py` and `project.py` from
`research/timetable-baseline-accuracy`, `data/history.csv` from that branch's `extract.sh`,
`ringdata/` built by `make_ringdata.py`, `out/`). Treat them as a record of the method.

- [compare_tight.py](compare_tight.py) → [out/compare_tight.txt](out/compare_tight.txt) — section 1, the paths against each other
- [compare_paths.py](compare_paths.py) — the same over a 500 m radius, where coverage differences show up as false divergence
- [offroute.py](offroute.py) → [out/summary1.txt](out/summary1.txt) — sections 2 and 4, `d_window` vs `d_true` per dropped fix
- [classify.py](classify.py) → [out/classify.txt](out/classify.txt) — section 3, the behind/ahead/off-route split
- [trace2.py](trace2.py) → [out/trace_leapfrog.txt](out/trace_leapfrog.txt) — section 3, the traced jump
- [rerun.py](rerun.py) → [out/rerun.txt](out/rerun.txt) — sections 5 and 6, the true rate and the gaps
- [blind.py](blind.py) → [out/blind.txt](out/blind.txt) — section 6, the blind stretches
