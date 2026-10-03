# Does a tracked bus's own pace improve its arrival estimates?

Type: research
Status: resolved

Findings: branch `research/own-vehicle-pace` (commit `1a7fbb1`), file `.scratch/ring-tracker-v1/research/own-vehicle-pace.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/own-vehicle-pace/` on that branch.

## Question

[Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md) found that a trip's pace follows its vehicle, not the day. Other vehicles' trips that service day correlate with a trip's pace at 0.10 at most on its own line. The same vehicle's other trips within 2 h correlate at 0.37–0.56. Scaling the profile by the vehicle's own earlier trips that day cut arrival p90 by 13% on test weeks (3.4 → 2.9 min, on 78% of trips): 19% on Lacivert, 15% on Sarı-Kırmızı. A ghost bus can't use that, but a tracked bus's vehicle is known.

Does scaling a tracked bus's profile by its own pace improve the arrival estimates of [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) enough to go into v1?

- **Baseline**: ticket 06's predictor for tracked trips and its bar: arrival p90 ≤ 2 min up to 10 min ahead, ≤ 4 min beyond, and otherwise stops left. Report per line and semester status, and by how far ahead the stop is.
- **Signals**: the vehicle's earlier trips that service day, and its pace so far on this trip. Try a few windows, fades and shrinkages, chosen on odd ISO weeks and judged on even ones, as ticket 11 did.
- **Earlier days**: Sarı-Kırmızı trips by the same vehicle 1–7 days apart correlate at 0.46. Other lines are at 0.09–0.18. Does the vehicle's pace on earlier days add anything, and on which lines?
- **Adopt only if** it cuts tracked-bus arrival p90 by at least 15% on the lines and horizons it applies to, or lets a line, semester status or horizon that fails ticket 06's bar pass without making another fail.
- **Where it applies**: how often a tracked bus has earlier trips by its own vehicle that service day, per line and semester status.
- Reuse ticket 11's trips, passages, baseline and sweep. Findings: branch `research/same-day-adjustment`, file `.scratch/ring-tracker-v1/research/same-day-adjustment.md`, scripts in `.scratch/ring-tracker-v1/research/same-day-adjustment/`.

## Answer

**Yes. In v1 a tracked bus's remaining profile is stretched by its vehicle's own pace.** The pace was chosen on odd ISO weeks and judged on even ones. On test weeks it cuts tracked-bus arrival p90 by **17%** up to 10 min ahead (1.19 → 0.99 min) and by **19%** beyond (3.34 → 2.69 min). Resampling test-week service days gives 90% intervals of 15.4–18.2% and 16.8–21.8%. It applies to 98.7% of estimates, and the rest keep ticket 06's estimate. **The 15% bar is met across all lines together, not on every line:** no line, semester status or horizon gets worse, but 6 of the 16 that are held to the bar gain less than 15%.

### The pace

- **What it reads**: this trip's stop passages so far, and the stop passages of the vehicle's earlier trips that service day, on any line.
- **Pairs**: each pair of consecutive stop passages took `o` seconds against `p` in its own trip's profile. `o` is clipped to between `p/3` and `3p`.
- **Weights**: each pair counts `w = 2^(−age / 30 min)`.
- **Pace**: `(Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`.
- **Prior**: the vehicle's pace on this line over the 7 service days before, from pairs within ±60 min of the departure's service time, shrunk towards 1: `(Σ o + 30 min) / (Σ p + 30 min)`.
- **Estimate**: the latest stop passage, plus the pace × the profile's time from that passage to the stop.
- **Applies** when at least 5 min of profile time has been read, from today or from the 7 days before.

### Against the bar

The lines, semester statuses and horizons that gain less than 15% on test weeks:

| line | status | up to 10 min | beyond 10 min | tuning weeks |
|---|---|---|---|---|
| Sarı-Kırmızı | out | 9.5% | 9.2% | 9.3% / 11.9% |
| Kahverengi | in | 9.0% | 6.1% | 20.3% / 21.1% |
| Gri Sabah | in | 13.6% | – | 17.7% |
| Gri Akşam | in | 14.8% | – | 16.1% |

- **Gri Sabah out of semester beyond 10 min goes from 5.71 to 4.36 min** over all weeks, on 59 trips. That is still over the 4 min ticket 06 then allowed beyond 10 min, the only line and status over it. v1 has no such bar ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)), so it shows minutes there like any other line.

### What each part adds

Test weeks, all lines. Ticket 06's estimate stands wherever a variant doesn't apply (`judge.py`, `out/judge.txt`).

| pace from | applies | up to 10 min | beyond 10 min |
|---|---|---|---|
| this trip so far | 68.8% | 14.0% | 8.8% |
| earlier trips that service day | 82.5% | 7.7% | 12.2% |
| both, shrunk towards 1 | 94.6% | 15.9% | 16.8% |
| **both, shrunk towards the 7 days before** | **98.7%** | **16.9%** | **19.3%** |

- **Earlier trips carry the first minutes.** In the first 2 min after the bus departs the first stop, the pace cuts 9% (up to 10 min) and 15% (beyond). This trip alone cuts nothing yet.
- **Earlier days help only on Sarı-Kırmızı in semester**, by 1.8 and 4.2 points. Across all lines they add 1.0 and 2.5 points. Elsewhere they change the cut by +1.0 to −2.4 points. Using them on Sarı-Kırmızı only gives the same overall cut (17.0%, 19.4%), so the 7-day prior applies to every line.
- **Choosing a pace per line doesn't hold up.** Kahverengi's own choice gained 24–30% on tuning weeks and 2–11% on test weeks (`report.py`, `out/report.txt`).

### Where it applies

84% of tracked trips have an earlier trip by their own vehicle that service day, with a median of 4 (`coverage.py`, `out/coverage.txt`).

| line | share with an earlier trip, in / out of semester |
|---|---|
| Sarı-Kırmızı | 79% / 72% |
| Gri Sabah | 82% / 73% |
| Mor | 99% / 86% |
| Kahverengi, Lacivert, Gri Akşam | 93–100% |

- On the evening lines, 72–78% of the earlier profile minutes come from another line. That is why the pace reads earlier trips on any line.
- 324 of 1,002 vehicle-days drove more than one line.

### Ticket 06's tracked-bus replay, run for the first time

From `tracked_baseline.py`, `out/tracked_baseline.txt`:

- **Every line and semester status is within the bar ticket 06 had then, except Gri Sabah out of semester beyond 10 min**: 5.71 min on 59 trips, median error +2.1 min. 43 of those 59 trips have too few past trips within ±30 min, so their profile falls back to all of Gri Sabah's out-of-semester trips, and it runs 3–9 min longer than the trips it predicts (`gray_out.py`, `out/gray_out.txt`).
- Across all lines: 1.19 min up to 10 min ahead, 3.33 min beyond.
- Gri Akşam out of semester is 2.23 and 10.47 min on 29 trips, too few to judge. 25 of those 29 lost their listing before arriving, including all 23 in Summer School 2026.

### Caveats

- Only the median was stretched. The p10–p90 range ticket 06 shows with every estimate wasn't measured.
- The estimate is anchored at the latest stop passage. Anchoring at the latest fix lowers ticket 06's p90 by 0–5% and wasn't tried with the pace.
- A stop passage counts as known once the first fix after it is in, at the legacy logs' fix cadence.
