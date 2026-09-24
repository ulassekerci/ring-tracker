# Do today's tracked trips improve ghost-bus estimates?

Research for [Do today's tracked trips improve ghost-bus estimates?](../issues/11-same-day-adjustment.md). Code and outputs are in [`same-day-adjustment/`](same-day-adjustment/). Each script's docstring says how to run it and what it reads. The run order is `extract.sh`, `trips.py`, `passages.py`, `baseline.py`, `pace_signal.py`, `tune.py`, `report.py`, `coverage.py`.

## Answer

**No. v1 keeps ticket 06's predictor with no same-day adjustment.** The best adjustment from other vehicles' trips was chosen on tuning weeks and judged on test weeks. Where it applies, it makes ghost-bus arrival p90 **4% worse** (3.4 → 3.5 min). That holds on both scopes, same line and all lines. The ticket asks for a 15% cut. Position p90 gets 2% worse (1,191 → 1,217 m). On test weeks, no line and semester status with at least 30 trips reaches 15%. The best is Kahverengi in semester at 5%.

The ticket's premise doesn't hold in the logs. **A slow trip means a slow vehicle, not a slow day.**

- Correlation of a trip's pace with other trips on the same service day:
  - Its own vehicle's other trips within 2 h: 0.37 to 0.56.
  - Other vehicles on its line: at most 0.10.
  - Other vehicles on other lines: at most 0.22.
- A ghost bus hides exactly the thing that predicts it: which vehicle it is.

### How it was measured

- **Trips.**
  - Starts: ticket 18's rule C under ticket 13's strict 150 m rule, matched to departures with ticket 01's alignment. The code comes from branch `research/start-line-without-colors` ([`trips.py`](same-day-adjustment/trips.py)).
  - Rows: ring_history, ring_archive and the 2026-01-18 backup, unioned on the legacy id ([`extract.sh`](same-day-adjustment/extract.sh)). The backup was read in one read-only session, and nothing was written to either database.
  - Coverage: 2025-09-25..2026-09-13, 6,387 tracked trips of 10,061 departures.
  - A trip ends at its arrival: the first row back within 200 m of the first stop after the confirm point. It is lost first if its listing ends or it starts a garage stay (at least 2 min, ticket 14).
- **Stop passages**, under ticket 06's rules ([`passages.py`](same-day-adjustment/passages.py)):
  - Repeated rows are merged first.
  - Fixes are projected with ticket 17's R4(15), heading from the previous fix.
  - A passage is timed where the trip crosses the stop's position − 40 m (reached) or + 40 m (departed).
  - A passage whose fix gap is over 60 s is dropped.
  - The last stop is the trip's arrival.
  - The first stop's departed passage is the leave-event, because the 40 m mark can't be measured there (see Caveats).
- **Baseline**: ticket 06 as written ([`sdlib.py`](same-day-adjustment/sdlib.py), [`baseline.py`](same-day-adjustment/baseline.py)).
  - The profile is the median offset from the departure time at each stop passage, over past tracked trips of the same line and semester status within ±30 min of the departure time.
  - With fewer than 8 such trips, all times of that status count. With none, the other status counts.
  - Walked forward: a trip is predicted only from earlier service days.
  - 6,256 trips have a profile from at least 8 past trips and are scored.
- **Ghost bus**: each scored trip is treated as if its tracker died at departure, counted from its departure time.
  - Arrival error: at every stop it reached. The primary metric is the estimate issued at the departure time (ticket 06's metric). A secondary metric is the estimate issued each minute until the stop is reached.
  - Position error: along-route metres each minute until arrival or loss. Minutes are excluded when the true position straddles a gap of over 60 s and over 50 m.
- **Adjustment** ([`sdlib.py`](same-day-adjustment/sdlib.py)):
  - Evidence: each pair of consecutive usable passages on today's tracked trips is one item: it took `o` seconds against `p` in its own baseline profile.
  - At issue time `t`, the ghost bus reads the items that ended in `(t − W, t]` and computes a pace from them: `pace = (Σ w·o + K) / (Σ w·p + K)`, where `w = 2^(−age / h)`.
  - Its profile after the leave offset is stretched by that pace.
  - It applies only when the undecayed profile time read is at least 5 min.
  - Its own vehicle's trips are always excluded: its tracker is dead all day, so they are ghost buses too.
- **Split**: signals were chosen on odd ISO weeks (3,271 trips) and judged on even ones (2,985). No choice looked at a test week.

### The signal is not there

A trip's own pace is its true time from the leave-event to its last usable passage, over its profile's time ([`out/pace_signal.txt`](same-day-adjustment/out/pace_signal.txt)). Its spread, sd of the log, is 0.07–0.14 per line and status.

The pace carries most of the error. If a ghost bus knew its own true pace, arrival p90 would fall 43–71% per line and status. It would fall 69–80% if it also knew its own leave time. The room exists, but today's other trips don't carry it.

Correlation of log pace between two trips on the same service day, by the gap between their departure times:

| pair | ≤ 30 min | 30–60 | 60–120 | 120–240 | > 240 |
|---|---|---|---|---|---|
| other vehicle, same line | −0.05 (2,641) | 0.09 (3,804) | 0.08 (5,581) | 0.04 (8,612) | 0.04 (7,716) |
| other vehicle, other line | 0.22 (1,166) | 0.12 (959) | 0.05 (2,244) | 0.03 (6,032) | 0.04 (25,781) |
| same vehicle | **0.56** (1,257) | **0.50** (3,411) | **0.37** (4,053) | 0.29 (5,871) | 0.16 (10,360) |

Pair counts are in brackets.

- **Departure lateness** carries over between vehicles even less: at most 0.12, pooled over lines. That is why the adjustment leaves the baseline's leave offset alone.
- **Today so far, at the departure time.** The pace of other vehicles' earlier trips that service day correlates with a trip's own pace at −0.07 in semester and 0.14 out of semester on its own line. On all lines it is −0.02 and 0.23.
- **What that correlation allows.** With correlation `r`, the best any use of the signal can do is shrink the pace spread by √(1 − r²):
  - 0.2% at r = 0.07.
  - 2.7% at r = 0.23.
  - A 15% cut needs r ≥ 0.53, even if pace were the whole error.
- **Why "all lines" adds little.** The default timetable in `data/schedule.json` puts the lines at different hours of the day:
  - Weekdays: Sarı-Kırmızı runs alone 09:00–17:35. Lacivert and Kahverengi share 18:00–20:00. Mor runs 20:30–00:30.
  - Weekends: Gri Sabah runs 08:30–18:30, then Gri Akşam 19:30–23:30.

  So all-lines evidence is mostly an earlier line, hours before. For Sarı-Kırmızı and Gri Sabah it is exactly the same-line evidence: not one of their trips had another line's passage earlier that service day ([`out/coverage.txt`](same-day-adjustment/out/coverage.txt)).
- **Why "same line" is rare off Sarı-Kırmızı.** Kahverengi, Lacivert, Mor and the gray lines mostly run one vehicle at a time. Only 0.3–16% of their tracked trips have another vehicle's same-line passage earlier that day. On Sarı-Kırmızı it is 92%.

### The sweep

Variants tried ([`tune.py`](same-day-adjustment/tune.py), [`out/report.txt`](same-day-adjustment/out/report.txt)):

| Setting | Values |
|---|---|
| Scope | same line, all lines |
| W (how far back today counts) | 30, 60, 120 min, whole service day |
| h (half-life) | none, 15, 30, 60 min |
| K (shrinkage) | 0, 5, 15, 30 min |
| Clip | none, each item to [p/3, 3p] |

That makes 256 variants. With K > 0, the adjustment fades back to the baseline as its evidence ages or leaves the window.

| scope | chosen on tuning weeks | tuning cut | test: applies | arrival p90 at T | live arrival p90 | position p90 |
|---|---|---|---|---|---|---|
| same line | W 120, h 15, K 30, clip 3 | −0.2% | 1,645 / 2,985 (55%) | 3.5 → 3.7 min (**−4%**) | 4.3 → 4.5 (−5%) | 1,239 → 1,268 m (−2%) |
| all lines | W 120, h 15, K 30, clip 3 | +0.1% | 2,243 / 2,985 (75%) | 3.4 → 3.5 min (**−4%**) | 4.2 → 4.3 (−4%) | 1,191 → 1,217 m (−2%) |

In these tables, a negative cut means the adjustment made estimates worse.

- **The best settings are the ones that do the least.** Every top variant has the strongest shrinkage (K 30) and the fastest fade (h 15).
- Unshrunk ones are far worse. W 30 min with K 0 makes tuning-week arrival p90 26–28% worse.
- Choosing by live arrival instead picks W whole day, h 15, K 30, clip 3. It scores −1.5% (same line) and −1.2% (all lines) on tuning weeks, and −3% to −5% on test weeks.
- **Choosing per line and status does not rescue it.** Best variant on that cell's tuning weeks, judged on its test weeks (arrival at T):

| line | status | scope | tuning cut | test trips | test cut |
|---|---|---|---|---|---|
| Sarı-Kırmızı | in | either | −0.2% | 1,312 | −4.6% |
| Sarı-Kırmızı | out | either | +8.7% | 276 | **−7.8%** |
| Kahverengi | in | all lines | +6.9% | 276 | +0.8% |
| Lacivert | in | all lines | +8.0% | 173 | −1.8% |
| Mor | in | all lines | −0.7% | 269 | −0.4% |
| Mor | out | all lines | +9.0% | 34 | −5.1% |

Every tuning-week gain above 5% vanishes or reverses on test weeks. That is what a signal with nothing in it looks like.

### Per line and semester status, test weeks

The table uses the all-lines variant above. The same-line variant is identical on Sarı-Kırmızı and applies to under 10% of trips elsewhere.

| line | status | applies | arrival p90 at T | cut | position p90 | cut |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 1,346 / 1,449 | 3.7 → 3.9 min | −4% | 1,261 → 1,302 m | −3% |
| Sarı-Kırmızı | out | 258 / 330 | 2.4 → 2.4 | 0% | 1,041 → 1,043 | 0% |
| Kahverengi | in | 256 / 276 | 1.6 → 1.5 | +5% | 587 → 570 | +3% |
| Kahverengi | out | 6 / 6 | 1.9 → 1.4 | (+22%, under 30) | 697 → 554 | |
| Lacivert | in | 211 / 225 | 2.9 → 2.8 | +2% | 963 → 946 | +2% |
| Lacivert | out | 6 / 12 | 1.5 → 1.5 | (0%, under 30) | 698 → 698 | |
| Mor | in | 107 / 269 | 3.0 → 3.1 | −1% | 1,113 → 1,123 | −1% |
| Mor | out | 34 / 79 | 2.5 → 2.5 | −3% | 1,017 → 1,038 | −2% |
| Gri Sabah | in | 12 / 200 | 2.4 → 2.3 | (+4%, under 30) | 909 → 906 | |
| Gri Sabah | out | 0 / 25 | – | – | – | |
| Gri Akşam | in | 7 / 97 | 1.7 → 1.5 | (+12%, under 30) | 611 → 594 | |
| Gri Akşam | out | 0 / 17 | – | – | – | |

### Where it would apply: real ghost buses

There are 2,704 real ghost buses: untracked departures that aren't blind ([`coverage.py`](same-day-adjustment/coverage.py), [`out/coverage.txt`](same-day-adjustment/out/coverage.txt)). They cluster as the ticket expected:

- 87–100% share their service day with another ghost bus of the same line.
- On the median Kahverengi or Lacivert ghost day, every departure is a ghost bus (6 of 6, and 5 of 5).

Share of real ghost buses with at least 5 min of other vehicles' evidence at the departure time:

| line | status | ghost buses | same line, 2 h | same line, whole day | all lines, 2 h | all lines, whole day |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 937 | 91% | 93% | 91% | 93% |
| Sarı-Kırmızı | out | 224 | 85% | 92% | 85% | 92% |
| Kahverengi | in | 330 | 5% | 5% | 87% | 100% |
| Kahverengi | out | 18 | 0% | 0% | 100% | 100% |
| Lacivert | in | 252 | 10% | 10% | 88% | 100% |
| Lacivert | out | 13 | 23% | 23% | 100% | 100% |
| Mor | in | 508 | 30% | 34% | 54% | 100% |
| Mor | out | 90 | 13% | 20% | 40% | 100% |
| Gri Sabah | in | 182 | 26% | 55% | 26% | 55% |
| Gri Sabah | out | 49 | 16% | 55% | 16% | 55% |
| Gri Akşam | in | 80 | 14% | 20% | 19% | 88% |
| Gri Akşam | out | 21 | 0% | 0% | 5% | 100% |
| all | | 2,704 | 49% | 54% | 73% | 93% |

- Where it applies over the whole day, the adjustment reads a median of 6 trips on the same line and 14 on all lines.
- The tracked trips scored as ghost buses have similar coverage: 56% and 58% same line, 78% and 88% all lines.
- So the sweep's verdict carries over to real ghost buses. There is evidence to read on most of them. The evidence just doesn't predict their pace.

### The vehicle, not the day

As a reference only, the same sweep was run on the trip's own vehicle's earlier trips that service day, with h none and clip none. A ghost bus can't use this: its vehicle is usually unknown, and its tracker is dead.

- **Best on tuning weeks:** W 120 min, K 15. On test weeks it cuts arrival p90 at T by **13%** (3.4 → 2.9 min, on 78% of trips), live arrival by 15% and position by 13%.
- **By line:** Lacivert in 19%, Sarı-Kırmızı in 15%, Gri Akşam in 13% and Mor out 26%, but Kahverengi in only 2%.
- It is the only signal anywhere near the bar. Its size fits its correlation: r = 0.37–0.56 gives about 7–17%.
- **Upper bound on where it could apply:** 26% (in) and 29% (out) of real ghost buses had a vehicle on their line with a tracked trip in the 2 h before and none after that service day. Such a vehicle is either the ghost bus with a tracker that died, or a bus whose shift ended. The logs can't tell which.
- **Sarı-Kırmızı's vehicles differ across days too.** Two trips by the same Sarı-Kırmızı vehicle 1–7 days apart, near the same time of day, correlate 0.46 (20,128 pairs). On the other lines this is 0.09–0.18, and −0.21 on Gri Akşam's 121 pairs. On those lines the vehicle effect is within the day.

### Baseline: ticket 06's replay

This is the first walk-forward run of ticket 06's predictor ([`out/baseline.txt`](same-day-adjustment/out/baseline.txt)). The ghost-bus bar is arrival p90 ≤ 4 min and position p90 ≤ 1.5 km, held on cells with at least 30 trips.

| line | status | trips | arrival p50 / p90 (min) | position p50 / p90 (m) | bar |
|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 3,116 | 1.0 / 3.7 | 353 / 1,249 | passes |
| Sarı-Kırmızı | out | 682 | 0.8 / 2.4 | 315 / 1,067 | passes |
| Kahverengi | in | 599 | 0.6 / 1.7 | 209 / 636 | passes |
| Kahverengi | out | 18 | 0.6 / 1.5 | 215 / 619 | under 30 |
| Lacivert | in | 518 | 0.9 / 2.9 | 296 / 999 | passes |
| Lacivert | out | 17 | 0.9 / 1.9 | 359 / 750 | under 30 |
| Mor | in | 581 | 0.9 / 3.1 | 329 / 1,239 | passes |
| Mor | out | 183 | 0.8 / 2.5 | 320 / 1,035 | passes |
| Gri Sabah | in | 313 | 1.1 / 3.8 | 441 / 1,487 | passes |
| Gri Sabah | out | 59 | 1.4 / 5.5 | 567 / 2,076 | **fails** |
| Gri Akşam | in | 141 | 1.0 / 3.2 | 373 / 1,206 | passes |
| Gri Akşam | out | 29 | 0.9 / 8.8 | 399 / 2,844 | under 30 |
| all | | 6,256 | 0.9 / 3.4 | 339 / 1,216 | passes |

- 128 usable trips had fewer than 8 past trips behind their profile and are not scored.
- Gri Akşam out of semester misses the bar on arrival and position but has only 29 trips.

### Caveats

- **The first stop's departed passage is the leave-event, not the 40 m mark.**
  - A trip's rows start at the last row within 150 m of the first stop (ticket 13). On 74–91% of trips per line, that row already projects past the 40 m mark, so the interpolated passage would be missing.
  - The leave-event is the first row over 150 m. Its along-route position is taken as the median true position at the leave-event, per line.
- **The apply threshold is fixed, not tuned.** It is 5 min of profile time read. The whole-day window already reads a median of 6–14 trips and still doesn't help.
- **The adjustment is one form: a pace multiplier on the profile after the leave offset.** The correlation bound above covers any linear use of the same evidence, whatever the form.
- **Selection used pooled arrival p90 at the departure time** across all lines and statuses, among variants applying to at least 30 tuning trips. It was repeated by live arrival and per cell, as above.
- **p90s in the sweep are read from 5 s and 20 m histograms.** The baseline read from them matches `baseline.py` to within 0.1 min and 10 m.
- **The simulated ghost buses exclude only their own vehicle.** A real ghost-bus day may have fewer other vehicles tracked. Coverage on real ghost buses is close to the simulation's, as above.
- **Ticket 06's 30 min window and 8-trip minimum are used as written and not tuned.**
- **The backup adds tracked trips.** With the 2026-01-18 backup's 57,483 rows, rule C tracks 6,387 departures. Ticket 18 counted 5,897 without them.

### What it does not settle

- **Whether a tracked bus's own earlier trips today improve tracked-bus estimates.** That is ticket 06's other bar: 2 min for stops up to 10 min ahead. The vehicle signal above is strong enough to be worth measuring there.
- **Why Sarı-Kırmızı vehicles keep their pace across days** (0.46). It could be the vehicle, its drivers, or a habit on the route. This matters before anyone builds per-vehicle profiles.
- **Gri Sabah out of semester fails the ghost-bus bar**: 5.5 min and 2,076 m on 59 trips. By ticket 06, that cell shows no ghost-bus pins or arrival estimates.
- **Gri Akşam loses 41 of its 184 tracked trips (22%) before arrival**, every one to its listing ending, none to the garage. Other lines lose 1–6% ([`out/trips.txt`](same-day-adjustment/out/trips.txt)). This research doesn't look into why its listings end early. Lost trips still count for position error up to their last fix, but they have no arrival.
