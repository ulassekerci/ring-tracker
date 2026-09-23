# Does a tracked bus's own pace improve its arrival estimates?

Research for [Does a tracked bus's own pace improve its arrival estimates?](../issues/20-own-vehicle-pace.md). Code and outputs are in [`own-vehicle-pace/`](own-vehicle-pace/). Each script's docstring says how to run it and what it reads. The run order is `tracked_baseline.py`, `own_pace_signal.py`, `tune.py`, `report.py`, `judge.py`, `coverage.py`, `gray_out.py`. The inputs are ticket 11's extract, copied unchanged from [`same-day-adjustment/`](same-day-adjustment/).

## Answer

**Yes. v1 stretches a tracked bus's remaining profile by its vehicle's own pace.** The pace was chosen on tuning weeks and judged on test weeks. On test weeks it cuts tracked-bus arrival p90 by **17%** for stops up to 10 min ahead (1.19 → 0.99 min) and by **19%** beyond (3.34 → 2.69 min). Resampling test-week service days gives 90% intervals of 15.4–18.2% and 16.8–21.8%. It applies to 98.7% of estimates. The rest keep ticket 06's estimate.

The pace:

- **What it reads.** This trip's stop passages so far, and the stop passages of the vehicle's earlier trips that service day, on any line. Each pair of consecutive stop passages took `o` seconds against `p` in its own trip's profile. `o` is clipped to between `p / 3` and `3p`.
- **Weights.** Each pair counts `w = 2^(−age / 30 min)`, with age counted from when its later passage became known.
- **Formula.** `pace = (Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`.
- **Prior.** The vehicle's own pace on this line over the 7 service days before. It uses pairs within ±60 min of the departure's service time, shrunk towards 1 by 30 min: `(Σ o + 30 min) / (Σ p + 30 min)`. With no such pairs, the prior is 1.
- **Estimate.** For a stop ahead: the latest known stop passage, plus `pace` × the profile's time from that passage to the stop.
- **When it applies.** At least 5 min of profile time is read from today's pairs, or from the 7 days before. Otherwise ticket 06's estimate stands.

Against the ticket's two tests:

- **At least a 15% cut: met pooled, not on every line.** 10 of the 16 test-week cells held to the bar reach 15%. None gets worse. These fall short:
  - Sarı-Kırmızı out of semester: 9.5% up to 10 min, 9.2% beyond. It is short on tuning weeks too (9.3%, 11.9%).
  - Kahverengi in semester: 9.0% and 6.1%. It had 20.3% and 21.1% on tuning weeks.
  - Gri Sabah in semester up to 10 min: 13.6%.
  - Gri Akşam in semester up to 10 min: 14.8%.
- **A failing cell passes: no.** The one failing cell, Gri Sabah out of semester beyond 10 min, goes from 5.71 to 4.36 min over all weeks (59 trips). That is still over 4 min, so it keeps showing how many stops remain instead of estimates beyond 10 min.

**The vehicle's pace on earlier days helps only on Sarı-Kırmızı in semester.** There it adds 1.8 points up to 10 min and 4.2 beyond. Pooled, it adds 1.0 and 2.5 points. On every other held cell it changes the cut by +1.0 to −2.4 points. Using it on Sarı-Kırmızı only gives the same pooled cut (17.0%, 19.4%).

**Where it applies.** 84% of tracked trips have an earlier trip by their own vehicle that service day, with a median of 4 earlier trips. This is 72–79% on Sarı-Kırmızı, 73% on Gri Sabah out of semester and 82–100% elsewhere. For a vehicle's first trip of the day, the pace starts from the 7 days before and adds the trip's own stop passages as they come in. 72% of all trips have the 7 days before, and 87–88% on Sarı-Kırmızı.

### How it was measured

- **Data.** Ticket 11's extract, copied unchanged: trips, stop passages and ticket 06 profiles ([`same-day-adjustment.md`](same-day-adjustment.md) has how they were built).
  - 6,387 tracked trips of 10,061 departures, 2025-09-25..2026-09-13.
  - 6,256 trips have a profile from at least 8 past trips. 6,255 of them have a stop ahead to score.
  - The copy reproduces ticket 11's ghost-bus baseline (`baseline.txt`) exactly.
- **Tracked estimates** ([`trlib.py`](own-vehicle-pace/trlib.py)): ticket 06 as written. "A tracked trip is counted from its latest stop passage."
  - Issue times: every minute on the departure's grid, from the first minute at or after the leave-event until the trip arrives or is lost. 178,195 issue times.
  - Stops ahead: every stop passage the trip reached with a usable true time after the issue time, plus the arrival. 2,667,082 estimates.
  - A stop passage becomes known when the first fix at or after its crossing is in. The leave-event is known at once.
  - Estimate: `latest known passage + O[stop] − O[passage]`, with `O` the profile's median offset from the departure time. It is never earlier than the issue time. That moved 9,295 estimates (0.3%).
- **Horizon.** How far ahead the baseline's estimate puts the stop: up to 10 min or beyond, as ticket 06's bar splits it. Every variant is scored on the baseline's horizon, so both sides score the same estimates. Bucketing by each variant's own estimate gives the same cuts (17%, 19%).
- **Split.** Signals were chosen on odd ISO weeks (3,271 trips) and judged on even ones (2,984). No choice looked at a test week.
- **Score.** p90 of |estimate − true time| over every estimate in a cell. Cells with fewer than 30 trips are shown but not held to the bar.

### Ticket 06's tracked-bus replay, run for the first time

Walked forward over all weeks, with no own pace ([`out/tracked_baseline.txt`](own-vehicle-pace/out/tracked_baseline.txt)). The bar is arrival p90 ≤ 2 min up to 10 min ahead and ≤ 4 min beyond.

| line | status | trips | up to 10 min: p90 | beyond 10 min: p90 | bar |
|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 3,116 | 1.26 | 3.48 | passes |
| Sarı-Kırmızı | out | 682 | 0.91 | 2.04 | passes |
| Kahverengi | in | 599 | 1.03 | 2.09 | passes |
| Kahverengi | out | 18 | 1.03 | 1.86 | under 30 |
| Lacivert | in | 518 | 1.16 | 2.59 | passes |
| Lacivert | out | 17 | 0.95 | 1.83 | under 30 |
| Mor | in | 581 | 1.20 | 2.93 | passes |
| Mor | out | 183 | 0.95 | 2.22 | passes |
| Gri Sabah | in | 312 | 1.22 | 3.59 | passes |
| Gri Sabah | out | 59 | 1.75 | **5.71** | **fails beyond 10 min** |
| Gri Akşam | in | 141 | 1.10 | 3.24 | passes |
| Gri Akşam | out | 29 | 2.23 | 10.47 | under 30 |
| all | | 6,255 | 1.19 | 3.33 | passes |

- Gri Sabah out of semester beyond 10 min estimates too late: the median error is +2.1 min, so the bus arrives earlier than estimated. Gri Akşam out of semester is +6.0 min on 29 trips. See [Gray lines out of semester](#gray-lines-out-of-semester).
- Error by how far ahead the estimate puts the stop, all lines: p90 0.44 min at 0–2 min, 0.87 at 2–5, 1.54 at 5–10, 2.31 at 10–15, 3.08 at 15–20, 4.12 at 20–30 and 5.57 beyond 30 min.
- Anchoring at the latest fix instead of the latest stop passage lowers p90 by 0–5% on held cells (pooled 1.19 → 1.15 and 3.33 → 3.29).

### The signal

Correlation of a signal's log pace with the trip's log remaining pace ([`out/own_pace_signal.txt`](own-vehicle-pace/out/own_pace_signal.txt)). Each signal counts where it has at least 5 min of profile time, and the share it covers is in brackets.

| line | status | at the leave-event: earlier trips that service day | at the leave-event: 7 days before, ±60 min | halfway through the trip: this trip so far |
|---|---|---|---|---|
| Sarı-Kırmızı | in | 0.58 (79%) | 0.58 (88%) | 0.54 |
| Sarı-Kırmızı | out | 0.43 (72%) | 0.37 (87%) | 0.44 |
| Kahverengi | in | 0.27 (97%) | 0.12 (46%) | 0.53 |
| Lacivert | in | 0.24 (98%) | 0.10 (50%) | 0.55 |
| Mor | in | 0.30 (99%) | 0.04 (58%) | 0.54 |
| Mor | out | 0.61 (86%) | 0.32 (57%) | 0.67 |
| Gri Sabah | in | 0.42 (82%) | 0.21 (37%) | 0.64 |
| Gri Sabah | out | 0.28 (73%) | too few (20%) | 0.54 |
| Gri Akşam | in | 0.53 (96%) | −0.23 (32%) | 0.59 |
| Gri Akşam | out | 0.76 (93%) | too few (7%) | 0.79 |
| all | in | 0.46 (86%) | 0.42 (72%) | 0.54 |
| all | out | 0.57 (76%) | 0.41 (73%) | 0.60 |

- **Earlier days add to today only on Sarı-Kırmızı.** Where both are available at the leave-event, the best linear mix of today's and the 7 days before lifts the correlation from 0.57 to 0.61 on Sarı-Kırmızı and by at most 0.07 elsewhere. That is in-sample, so it is an upper bound.
- **The room is large.** Stretching every estimate by the trip's true remaining pace would cut p90 by 45% up to 10 min and 73% beyond. No predictor knows that pace, but it bounds what any single stretch can do.

### The sweep

1,464 variants on the tuning weeks ([`tune.py`](own-vehicle-pace/tune.py), [`out/report.txt`](own-vehicle-pace/out/report.txt)):

- Source: this trip so far, the vehicle's earlier trips that service day, or both.
- Window for the earlier trips: 60 min, 120 min or the whole day so far.
- Half-life h: none, 15, 30 or 60 min.
- Shrinkage K: 0, 2, 5, 10, 20 or 30 min.
- Clip at 3× or none.
- Prior: 1, or the vehicle's pace on its line over the 7 or 28 days before, at any service time or within ±60 min.
- Also the earlier days alone, with no same-day pairs.

The p90s in the sweep come from 5 s histograms.

- **Chosen for both horizons:** both sources, whole day, h 30, K 10, clip 3, prior from the 7 days before within ±60 min. It had a 20.7% mean cut on tuning weeks.
  - Chosen for up to 10 min alone: W 120, h 15.
  - Chosen for beyond 10 min alone: h 60, K 20.
  - Their test cuts are 17% and 19%, the same as the single choice, so one pace serves both horizons.
- **The top dozen variants are within 0.5 points of each other.** All of them clip at 3×, shrink with K 10–20 and use the earlier-days prior.
- **The worst are unshrunk 60-min windows of earlier trips alone**, at −1.5% to +0.9%.
- **Choosing per line and semester status doesn't hold up.**
  - Kahverengi in semester chose variants that gained 24–30% on tuning weeks and 2–11% on test weeks.
  - The per-cell choices that look best on test weeks are read only where they apply. Mor in semester beyond 10 min chose this trip alone (h 15, K 5). That cuts 26.2% where it applies, but 8.1% over all estimates, against the single pace's 15.4%.

### What each part adds

Test weeks, all lines, exact p90 over all estimates, with the baseline wherever a variant doesn't apply ([`out/judge.txt`](own-vehicle-pace/out/judge.txt)). The 90% intervals come from resampling the 134 test-week service days.

| pace from | applies to | up to 10 min | beyond 10 min |
|---|---|---|---|
| this trip so far (h 15, K 5) | 68.8% | 14.0% | 8.8% |
| earlier trips that service day (whole day, h 60, K 10) | 82.5% | 7.7% | 12.2% |
| both, shrunk towards 1 | 94.6% | 15.9% (14.5–17.1) | 16.8% (14.3–19.4) |
| **both, shrunk towards the 7 days before (chosen)** | **98.7%** | **16.9% (15.4–18.2)** | **19.3% (16.8–21.8)** |
| the chosen on Sarı-Kırmızı, both shrunk towards 1 elsewhere | – | 17.0% (15.5–18.3) | 19.4% (16.9–22.0) |

- **Earlier trips that service day carry the first minutes.** This trip so far has nothing to read then.

  | minutes since the leave-event | up to 10 min: chosen / this trip only | beyond 10 min: chosen / this trip only |
  |---|---|---|
  | 0–2 | 9% / 0% | 15% / 0% |
  | 2–5 | 13% / 1% | 18% / 1% |
  | 5–10 | 15% / 16% | 21% / 15% |
  | 10–20 | 19% / 17% | 22% / 17% |
  | 20 and over | 20% / 19% | 21% / 17% |

- **Earlier trips that service day add 1.9 points up to 10 min (1.3–2.5) and 8.0 beyond (6.4–9.6)**, on top of this trip so far.
- **The 7 days before add 1.0 points (0.6–1.3) and 2.5 (1.7–3.4)**, on top of both.
  - On Sarı-Kırmızı in semester they add 1.8 (1.3–2.3) and 4.2 (3.0–5.3).
  - On every other held cell they range from +1.0 (Mor out, up to 10 min) to −2.4 (Mor in, beyond 10 min).

### The chosen pace, per line and semester status

Arrival p90 in min, baseline → pace, and the cut. The last column is the cut on tuning weeks, up to 10 min and beyond.

| line | status | test trips | up to 10 min | beyond 10 min | tuning-week cuts |
|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 1,449 | 1.28 → 1.05 (17.4%) | 3.50 → 2.83 (19.2%) | 19.0% / 23.1% |
| Sarı-Kırmızı | out | 330 | 0.90 → 0.81 (9.5%) | 2.02 → 1.83 (9.2%) | 9.3% / 11.9% |
| Kahverengi | in | 276 | 0.94 → 0.85 (9.0%) | 1.85 → 1.73 (6.1%) | 20.3% / 21.1% |
| Lacivert | in | 225 | 1.15 → 0.93 (19.4%) | 2.57 → 2.07 (19.6%) | 22.3% / 21.7% |
| Mor | in | 269 | 1.16 → 0.96 (16.9%) | 2.86 → 2.42 (15.4%) | 14.8% / 13.9% |
| Mor | out | 79 | 0.98 → 0.79 (19.2%) | 2.33 → 1.80 (22.8%) | 19.0% / 23.0% |
| Gri Sabah | in | 199 | 1.17 → 1.01 (13.6%) | 3.34 → 2.80 (16.1%) | 17.7% / 22.7% |
| Gri Sabah | out | 25 | 1.91 → 1.36 (28.5%) | 6.40 → 5.10 (20.3%) | 19.0% / 17.8% |
| Gri Akşam | in | 97 | 1.09 → 0.93 (14.8%) | 3.30 → 2.57 (22.0%) | 16.1% / 20.7% |
| Gri Akşam | out | 17 | 2.57 → 1.32 (48.8%) | 10.70 → 5.97 (44.2%) | 17.3% / 19.0% |
| all | | 2,984 | 1.19 → 0.99 (16.9%) | 3.34 → 2.69 (19.3%) | 18.1% / 22.5% |

- Kahverengi and Lacivert out of semester have 6 and 12 test trips. Both improve.
- **Over all weeks, every held cell that passed still passes, and Gri Sabah out of semester beyond 10 min still fails** (5.71 → 4.36 min).
  - Gri Akşam out of semester beyond 10 min goes from 10.47 to 5.82 min, on 29 trips.
  - The pace was chosen on the odd weeks, so the all-weeks figures aren't a clean test. The test-week figures are above.
- **Sarı-Kırmızı out of semester is short on both splits.** Its trips vary less (sd of log remaining pace 0.068 against 0.099 in semester), so there is less to correct. Its baseline p90 is already the lowest of any held cell, on both horizons.

### Where it applies

Scored tracked trips, all weeks, at the leave-event ([`out/coverage.txt`](own-vehicle-pace/out/coverage.txt)). "Earlier trip" means a tracked trip by the same vehicle that service day whose leave-event came first, on any line.

| line | status | trips | with an earlier trip | median earlier trips | earlier trips on another line | 7 days before, ±60 min | estimates where the pace applies |
|---|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 3,116 | 79% | 3 | 0% | 88% | 98.9% |
| Sarı-Kırmızı | out | 682 | 72% | 2 | 0% | 87% | 98.0% |
| Kahverengi | in | 599 | 97% | 7 | 88% | 46% | 98.5% |
| Kahverengi | out | 18 | 94% | 7 | 71% | 33% | 95.3% |
| Lacivert | in | 518 | 98% | 7 | 92% | 50% | 99.4% |
| Lacivert | out | 17 | 100% | 8 | 100% | 59% | 100.0% |
| Mor | in | 581 | 99% | 10 | 98% | 58% | 99.9% |
| Mor | out | 183 | 86% | 4 | 57% | 56% | 97.8% |
| Gri Sabah | in | 312 | 82% | 4 | 0% | 37% | 96.7% |
| Gri Sabah | out | 59 | 73% | 2 | 0% | 20% | 93.7% |
| Gri Akşam | in | 141 | 96% | 10 | 90% | 32% | 99.5% |
| Gri Akşam | out | 29 | 93% | 6 | 85% | 7% | 95.4% |
| all | | 6,255 | 84% | 4 | 34% | 72% | 98.7% |

- **One earlier trip is enough.** The share of trips with at least 5 min of earlier profile time at the leave-event matches the share with an earlier trip, cell by cell. The median is 129 min.
- **"Earlier trips on another line"** is the share of trips with earlier trips that have at least one on another line.
  - On Kahverengi, Lacivert, Mor and Gri Akşam in semester, 72–78% of the earlier profile minutes come from another line. On Mor out of semester it is 38%.
  - Sarı-Kırmızı and Gri Sabah never do.
  - 324 of 1,002 vehicle-days (32%) drove more than one line, across 12 vehicles.
- **The share of estimates each part covers**, all lines: this trip so far 68%, earlier trips that service day 82%, the 7 days before 72% of trips.
- **Where nothing applies**, 1.3% of estimates keep ticket 06's estimate. These are a vehicle's first trip of the day with no pairs on its line in the 7 days before, in its first 5 min.

### Gray lines out of semester

Why these cells miss the bar ([`out/gray_out.txt`](own-vehicle-pace/out/gray_out.txt)):

- **Their profiles are longer than the trips.**
  - Gri Sabah out-of-semester trips took a median 32.7–38.6 min per month from the leave-event to arrival. Their profiles said 36.4–42.8 min.
  - 43 of its 59 profiles fell back to all service times, because fewer than 8 past out-of-semester trips departed within ±30 min.
  - In semester the two differ by 0.4–4.6 min per month, and from December on nearly all profiles come from ±30 min.
- **Gri Akşam out of semester almost never arrives.** 25 of its 29 scored trips were lost first, including all 23 in Summer School 2026. Their estimates are scored at the stops they reached before they were lost.
  - 20 of its 29 profiles fell back to all service times.
  - Its 4 arrived trips, in June 2026, took a median 29.1 min against a profile of 42.6 min.
- The own pace pulls both towards the truth (Gri Sabah 5.71 → 4.36, Gri Akşam 10.47 → 5.82) but doesn't close the gap.

### Caveats

- **The first stop's passage is the leave-event**, as in ticket 11. Its position is the line's median true position at the leave-event.
- **Live, the pace needs the vehicle's stop passages from earlier that service day and from the 7 days before.** The replay reads them from the extract. The live side must keep today's in memory or re-derive them after a restart.
- **The earlier trips' pairs use their true passage times, not when they became known.** They end before this trip's leave-event, so this moves at most the last pair, by one fix gap.
- **The 5 min apply threshold is fixed, not tuned.** It is ticket 11's.
- **Only the passage anchor was swept.** A fix anchor lowers the baseline's p90 by 0–5% and wasn't combined with the pace.
- **The p10–p90 range wasn't measured.** Ticket 06 shows the range with every estimate. Here only the median was stretched.
- **The profile is the median of offsets from the departure time.** The profile time between two stops is the difference of two medians, not a median of stop-to-stop times. After the profile is made non-decreasing it can be 0. Such pairs are skipped.
- **The sweep's p90s come from 5 s histograms.** `judge.py` scores the chosen pace and three simpler ones exactly. The two agree within 0.03 min.
- **Ticket 06's 30 min window and 8-trip minimum are used as written.**

### What it does not settle

- **Gri Sabah out of semester beyond 10 min still fails.** Its profiles fall back to all service times and run 3–9 min longer than its trips. Whether tuning ticket 06's 30 min window and 8-trip minimum fixes it belongs to ticket 06's replay, not to the own pace.
- **Gri Akşam loses every Summer School 2026 trip before arrival** (23 of 23 scored). Ticket 11 found 22% lost over the year, all to listings ending. Only 4 of its 29 out-of-semester trips arrived.
- **How to stretch the p10–p90 range with the pace.** The map shows the range with every estimate.
- **Whether live stop passages keep the known-time lag measured here.** It assumes the new logger's fix cadence matches the legacy logs'.
- **Why Sarı-Kırmızı out of semester gains only 9%.** Its trips vary less. Nothing here says whether a different form would do better there.
