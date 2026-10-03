# Do today's tracked trips improve ghost-bus estimates?

Type: research
Status: resolved
Blocked by: 17

Findings: branch `research/same-day-adjustment` (commit `d28a5bf`), file `.scratch/ring-tracker-v1/research/same-day-adjustment.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/same-day-adjustment/` on that branch.

## Question

The v1 predictor from [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) learns only from earlier days. On a slow day, a ghost bus is probably running late like the tracked trips around it. Does adjusting ghost-bus estimates by how today's tracked trips are running improve them enough to go into v1?

- **Baseline**: that ticket's predictor and replay. Walk forward through the logs, score tracked trips as if their tracker died at departure, and report per line and semester status.
- **Adopt only if** it cuts ghost-bus arrival p90 by at least 15% on the lines and times it applies to. Report position p90 too.
- **Which signal**: same line only or all lines, how far back today counts, and how an adjustment fades over time. Try a few, without tuning on the test days.
- **Where it applies**: how often a ghost bus has enough same-day tracked trips to adjust from, per line and semester status. Ghost buses cluster by vehicle and day, so some lines may have little to go on.
- Use that ticket's stop passage rules:
  - merge repeated rows first
  - project fixes and place stops as [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md) settles
  - drop a passage whose fix gap is over 60 s
  - take the last stop from the trip's arrival
- Blocked by [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md): the path there is fine, but the old projection dropped good fixes at the doguYurtlar and havacilik out-and-backs and timed stop passages there early.

## Answer

**No. v1 keeps the predictor from [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) with no same-day adjustment.** The best adjustment from other vehicles' trips was chosen on tuning weeks. On test weeks, where it applies, it makes ghost-bus arrival p90 **4% worse** (3.4 → 3.5 min) for both scopes, same line and all lines. The bar was a 15% cut. Position p90 gets 2% worse (1,191 → 1,217 m). The ticket's premise doesn't hold: **a slow trip means a slow vehicle, not a slow day**, and a ghost bus hides its vehicle.

### How it was measured

- **Tracked trips**: 6,387 of 10,061 departures, 2025-09-25..2026-09-13 (`trips.py`).
  - Starts follow ticket 18's start rule: schedule window, then sequencing, then geometry.
  - Rows are the union of `ring_history`, `ring_archive` and the 2026-01-18 backup (`extract.sh`).
- **Stop passages** follow this ticket's rules and the projection from [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md) (`passages.py`).
  - On the legacy logs the first stop's passage is the leave-event. A trip's rows start at its last fix within 150 m of the first stop, and on 92–100% of trips per line that fix is already past the stop.
- **Baseline**: ticket 06's predictor as written, walked forward. 6,256 trips are scored as ghost buses from their departure time (`baseline.py`).
- **Adjustment** (`sdlib.py`):
  - The profile after the leave time is stretched by `pace = (Σ w·o + K) / (Σ w·p + K)`.
  - Each item is a pair of consecutive passages on another vehicle's trip that service day. It took `o` seconds against `p` in its own profile.
  - Items are weighted `w = 2^(−age/h)` inside a window `W`.
  - It applies when at least 5 min of profile time has been read.
- **Sweep**: 256 variants, chosen on odd ISO weeks and judged on even ones (`tune.py`, `out/report.txt`).
  - Scope: same line or all lines.
  - W: 30, 60 or 120 min, or the whole day so far.
  - h: none, 15, 30 or 60 min.
  - K: 0, 5, 15 or 30 min.
  - Items clipped at 3× or not.

Test weeks, on the trips each variant applies to:

| scope | chosen | tuning weeks | applies | arrival p90, issued at departure | arrival p90, issued each minute | position p90 |
|---|---|---|---|---|---|---|
| same line | W 120, h 15, K 30, clip 3 | −0.2% | 55% | 3.5 → 3.7 min (−4%) | −5% | 1,239 → 1,268 m (−2%) |
| all lines | W 120, h 15, K 30, clip 3 | +0.1% | 75% | 3.4 → 3.5 min (−4%) | −4% | 1,191 → 1,217 m (−2%) |

- The least-bad variants shrink the most and fade the fastest. Unshrunk 30-min windows are 26–28% worse.
- Choosing a variant per line and semester status doesn't help. Every tuning-week gain above 5% vanishes or reverses on test weeks:
  - Sarı-Kırmızı out of semester: +8.7% on tuning weeks, −7.8% on test weeks.
  - Lacivert in semester: +8.0%, then −1.8%.
- No test-week cell with at least 30 trips gains more than 5% (Kahverengi in semester).

### Why: the vehicle, not the day

Correlation of log pace between two trips on the same service day (`pace_signal.py`):

| pair | ≤ 30 min apart | 30–60 | 60–120 | > 240 |
|---|---|---|---|---|
| other vehicle, same line | −0.05 | 0.09 | 0.08 | 0.04 |
| other vehicle, other line | 0.22 | 0.12 | 0.05 | 0.04 |
| same vehicle | 0.56 | 0.50 | 0.37 | 0.16 |

- **What that correlation allows.** At correlation r, the most any adjustment can shrink the pace spread by is √(1 − r²). Here that is under 3%. A 15% cut needs r ≥ 0.53.
- **The room is there.** A ghost bus that knew its own pace would see arrival p90 fall 43–71% per line and semester status. Other vehicles' trips just don't carry that information.
- **All lines adds little** because the lines mostly run at different hours: Sarı-Kırmızı by day, Lacivert and Kahverengi 18:00–20:00, Mor after 20:30. Not one Sarı-Kırmızı or Gri Sabah trip has another line's passage earlier that day.
- **Same line is rare.** Off Sarı-Kırmızı, only 0.3–16% of tracked trips have another vehicle's passage on their line earlier that day.
- **The vehicle's own trips work, but a ghost bus can't use them.** Scaling by the trip's own vehicle's earlier trips that day cuts arrival p90 by 13% on test weeks (3.4 → 2.9 min, on 78% of trips): 19% on Lacivert, 15% on Sarı-Kırmızı. A ghost bus's vehicle is usually unknown and its tracker is dead. At most 26% (in semester) and 29% (out) of real ghost buses had a vehicle on their line with a tracked trip in the 2 h before and none after. The logs can't tell whether that vehicle is the ghost bus with a dead tracker or a bus whose shift ended.

### Where it would apply

There are 2,704 real ghost buses: untracked departures that aren't blind (`coverage.py`). 87–100% share their service day with another ghost bus of the same line.

Share with at least 5 min of other vehicles' evidence at the departure time, reading the whole day so far:

| scope | all | Sarı-Kırmızı in / out | Kahverengi in / out | Lacivert in / out | Mor in / out | Gri Sabah in / out | Gri Akşam in / out |
|---|---|---|---|---|---|---|---|
| same line | 54% | 93% / 92% | 5% / 0% | 10% / 23% | 34% / 20% | 55% / 55% | 20% / 0% |
| all lines | 93% | 93% / 92% | 100% / 100% | 100% / 100% | 100% / 100% | 55% / 55% | 88% / 100% |

Coverage is close to the simulated ghost buses' (58% and 88%), so the verdict holds for real ghost buses: the evidence is there, it just doesn't predict their pace.

### Ticket 06's replay, run for the first time

- Every line and semester status is within the ghost-bus bar ticket 06 had then (arrival p90 ≤ 4 min, position p90 ≤ 1.5 km) except **Gri Sabah out of semester**: arrival p90 5.5 min and position p90 2,076 m, on 59 trips. v1 has no such bar ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).
- Overall: arrival p90 3.4 min, position p90 1,216 m.
- Kahverengi, Lacivert and Gri Akşam out of semester have under 30 trips each. Gri Akşam out of semester is 8.8 min and 2,844 m on 29 trips.
- The 30-min window and the 8-trip minimum are still untuned, as ticket 06 leaves them to the replay.
- Output: `out/baseline.txt`.

### Also seen

- **Gri Akşam loses 41 of its 184 tracked trips (22%) before they arrive**, every one because the listing ended. Other lines lose 1–6%. The cause wasn't examined.
