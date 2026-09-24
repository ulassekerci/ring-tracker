# What window, trip minimum and range should the predictor's profile use?

Research for [What window, trip minimum and range should the predictor's profile use?](../issues/21-profile-tuning.md). Code and outputs are in [`profile-tuning/`](profile-tuning/). Each script's docstring says how to run it and what it reads. [`ptlib.py`](profile-tuning/ptlib.py) is shared code. The run order is `sweep.py`, `choose.py`, `gray_pool.py`, `judge.py`, `semester_start.py`, `range.py`, `anchor.py`. The inputs are ticket 20's extract, copied unchanged from [`own-vehicle-pace/`](own-vehicle-pace/). That extract is ticket 11's.

## Answer

**Keep ±30 min and 8 trips. When the window is short, widen it instead of falling back to the whole status. Count only the last 182 days.** The rule, for one departure:

1. Take past tracked trips of the same line and semester status from the last 182 calendar days. If fewer than 8 of them are in that status, use all history, as now.
2. Use the trips whose departure's service time is within ±30 min of this one's.
3. With fewer than 8 of them, widen the window until it holds 8. That means the 8 trips nearest in service time, and trips tied at the edge all count.
4. If the line has no past trips in that status, use the other status by the same steps, as now.

This drops ticket 06's "All history counts, with no age cut-off or weighting". The median and the pace work as before.

- **Gri Sabah out of semester, all weeks** (59 trips on 14 service days). Numbers go from ticket 06 → the 182-day rule:
  - ghost-bus arrival p90: 5.5 → **3.7 min**;
  - ghost-bus position p90: 2,076 → **1,632 m**;
  - tracked p90 with the pace, up to 10 min: 1.33 → 1.25 min;
  - tracked p90 with the pace, beyond 10 min: 4.36 → **3.95 min**.
  - **It now passes arrival and both tracked bars. It still fails position.**
  - Beyond 10 min passes by 0.05 min. Its 90% interval is 3.02–5.04. If the horizon comes from the rule's own paced estimate, as the map would split it, the number is 4.06 and fails.
  - Resampled over its service days, the gain against ticket 06 is clear:
    - arrival −1.80 min (−2.51 to −0.94);
    - position −444 m (−620 to −284);
    - beyond 10 min −0.42 min (−0.90 to −0.08).
  - Test weeks alone have 25 trips, so the cell isn't held to the bar there: 6.6 → 4.0 min, 2,338 → 1,659 m, 1.36 → 1.27, 5.10 → 4.55.
- **Every other line and status stays where it was.**
  - On test weeks, the other held cells change by a mean −0.5% over the four bar numbers. The worst is +4.0%: Gri Sabah in-semester position, 1,363 → 1,417 m. No new fails.
  - Pooled on test weeks: 3.4 min, 1,233 m, 0.99 min and 2.69 min. That is the same as ticket 06.
- **No window or minimum passes it on its own.** None of the 66 window, minimum and fallback rules passes Gri Sabah out on tuning weeks.
  - The cell's trip time drifts from month to month. Its slow September 2025 trips filled every fallback pool.
  - Even an in-sample ±30 min profile, which sees future trips, gets position 1,612 m. The fix is the age cut, not the window.
- **Why 182 days, not the tuning-week choice of 42 days.** The pre-set procedure in `choose.py` picked 42 days. It passes Gri Sabah out on tuning weeks, but that didn't hold on test weeks (4.3 min, 1,741 m, 4.57 min).
  - At the start of Spring 2026, 42 days makes Sarı-Kırmızı in semester 5–9% worse. The 182-day rule is unchanged there.
  - 182 days is better on the other cells on tuning weeks (−1.1% against −0.6%). On test weeks it is at least as good (−0.5% against −0.3%).
  - The switch was made after seeing the test weeks. See [Caveats](#caveats).
- **Range: build it from the same pool, stretch it by the pace, and calibrate each tail per cell.**
  - Take the pool's p10–p90 of the time from the latest known stop passage to the stop. Stretch each tail by the pace. Scale each tail by a factor per line, status and horizon, fitted on tuning weeks so that each tail misses 10%.
  - Test-week coverage, tracked: **80%** up to 10 min (median width 1.3 min) and **79%** beyond (3.6 min).
  - Test-week coverage, ghost: **79%** and **79%** (2.0 and 5.2 min), with the same per-cell factors on the literal p10–p90.
  - Held cells are at 76–85% tracked and 70–85% ghost. Out-of-semester cells, whose profiles are off, fall short.
- **Anchor: the fix still helps, a little.** With the pace, counting from the latest fix instead of the latest stop passage lowers test-week p90:
  - up to 10 min by 2.1% (1.9–2.4);
  - beyond 10 min by 0.9% (0.6–1.1).
  - It changes no pass or fail.
- **The pace's gain shrinks slightly and ends at the same p90.**
  - Up to 10 min: 16.9% → 16.4%. Beyond 10 min: 19.3% → 18.7%.
  - The paced p90s are unchanged at 0.99 and 2.69 min. The new profile does part of what the pace did.

### How it was measured

- **Data.** Ticket 20's extract, copied unchanged: trips, stop passages and ticket 06 profiles, 2025-09-25..2026-09-13.
- **Scored trips.** 6,256 trips have a ticket 06 profile from at least 8 past trips. They are scored under every rule, so every rule is judged on the same trips. 6,255 of them have a stop ahead for the tracked replay.
- **Rules** ([`ptlib.py`](profile-tuning/ptlib.py)). A rule says which past trips make a profile.
  - Past trips always come from earlier service days, so every profile is walked forward.
  - The profile is still the median of (stop passage − departure time), filled along the route and made non-decreasing.
- **Ghost-bus replay** (ticket 11's `sdlib`). Arrival error at every reached stop, issued at the departure time, and position error along the route each minute.
  - Bar: arrival p90 ≤ 4 min and position p90 ≤ 1.5 km.
- **Tracked replay** (ticket 20's `trlib` and `judge`). Every minute from the leave-event, at every usable stop ahead, anchored at the latest known stop passage.
  - Ticket 20's pace is rebuilt under each rule. Its pairs are read against each trip's own profile.
  - Bar: p90 ≤ 2 min up to 10 min ahead, and ≤ 4 min beyond.
- **Horizon.** Taken from ticket 06's unpaced estimate, as ticket 20 did, so every rule is scored on the same estimates in each band. [`judge.py`](profile-tuning/judge.py) also shows each rule's own paced horizon. It changes pooled numbers by at most 0.02 min.
- **Split.** Rules were chosen on odd ISO weeks and judged on even ones.
  - A cell is held to the bar with at least 30 trips in that split.
  - Gri Sabah out of semester has 34 tuning-week trips and 25 test-week trips. It is held on tuning weeks and on all weeks, but not on test weeks.
- **Scores in [`choose.py`](profile-tuning/choose.py).**
  - "Mean" is the mean change against ticket 06 over the held cells other than Gri Sabah out, times the four bar numbers, taken as exp(mean log ratio) − 1.
  - "Gap" is Gri Sabah out's largest p90 ÷ its bar. At most 1.00 passes.

### Why Gri Sabah out of semester runs long

Ticket 06's rule, walked forward over the cell's 59 trips ([`out/gray_pool.txt`](profile-tuning/out/gray_pool.txt)).

- **Its trips got faster, and its pools kept its slowest ones.** Median departure-to-arrival time by period:

  | period | trips arrived | median (min) | share of pool trip-uses: ticket 06 | 182 days |
  |---|---|---|---|---|
  | Sep 2025, before Fall 2025 began | 14 | 44.4 | 39% | 9% |
  | Jun 2026 | 2 | 35.2 | 10% | 14% |
  | Summer School, Jul 2026 | 9 | 39.8 | 24% | 36% |
  | Summer School, Aug 2026 | 27 | 36.3 | 27% | 39% |
  | Summer School, Sep 2026 | 10 | 34.3 | 0% | 1% |

- **Ticket 06's pools fall back to everything.** In the data, this cell's Summer School departures are every 2 hours on Saturdays and Sundays, from 08:30 to 18:30. So ±30 min rarely holds 8 past trips.
  - 43 of the 59 profiles fell back to all times of the status. Each of those held all 14 September 2025 trips.
  - Those 43 profiles said 37.7–44.4 min from departure to arrival. The 34 of those trips that arrived took a median 36.7 min.
  - 11 of the 59 trips were lost before the end, including every 18:30 trip. They are scored at the stops they reached.
- **The 182-day rule drops September 2025 from 25 July on.**
  - Before that, on 28 June and 19 July, the last 182 days held fewer than 8 out-of-semester trips. All history counted, and widening took the nearest 8, mostly from September 2025.
  - 48 of the 59 profiles widened, 9 filled the ±30 min window, and 2 used all times.
- **How good a profile of this cell can get.** Profiles are built in-sample from all 59 trips, future ones included, and scored on the same trips:

  | profile | arrival p90 | position p90 |
  |---|---|---|
  | in-sample, whole status | 3.9 min | 1,703 m |
  | in-sample, ±30 min | 3.6 min | 1,612 m |
  | in-sample, ±30 min, same schedule | 3.6 min | 1,784 m |
  | in-sample, ±30 min, same month | 2.4 min | 1,231 m |
  | walk-forward, ticket 06 | 5.5 min | 2,076 m |
  | walk-forward, 42 days | 3.6 min | 1,566 m |
  | walk-forward, 182 days | 3.7 min | 1,632 m |

  - The 182-day rule is within 0.1 min and 20 m of the in-sample ±30 min profile.
  - Only a profile that follows the month passes position. No walk-forward rule tried here does that.

### The sweep

123 rules, each with every profile and ticket 20's pace rebuilt walk-forward ([`sweep.py`](profile-tuning/sweep.py), [`out/sweep.txt`](profile-tuning/out/sweep.txt), [`out/choose.txt`](profile-tuning/out/choose.txt)).

- **The ticket's knobs** (66 rules):
  - window ±15, 20, 30, 45, 60 or 90 min;
  - minimum 4, 8, 12, 20 or 30 trips;
  - fallback to all of the status (ticket 06) or widen until the minimum;
  - the N trips nearest in service time;
  - the whole status.
- **Beyond the knobs:**
  - only the last D days, with D from 14 to 182;
  - the N most recent trips;
  - the same schedule first;
  - recency in the fallback only.
- **Choice on tuning weeks.** No new fails on the other cells. Then Gri Sabah out passes, if any rule does. Then the lowest mean on the other cells.

**The knobs are flat.**

- None of the 66 passes Gri Sabah out on tuning weeks.
- Over all weeks, Gri Sabah out stays at:
  - arrival 5.1–6.1 min;
  - position 1,931–2,191 m;
  - beyond 10 min 4.36–4.66 min.
- The other cells move by −1.1% to +2.3% (tuning-week mean).
- The best, ±15 min, 30 trips, then widen, has a mean of −1.1% on tuning weeks and −1.0% on test weeks.
  - Its gain is mostly Sarı-Kırmızı in semester. On test weeks that cell goes 3.7 → 3.5 min, 1,264 → 1,195 m, 1.05 → 1.00 and 2.83 → 2.68.
  - Gri Sabah out gets slightly worse beyond 10 min (4.53 over all weeks).

**The age cut does the work.** At ±30 min and 8 trips:

| rule | Gri Sabah out, all weeks: arrival / position / ≤ 10 / > 10 | gap | other cells: tuning mean | test mean (worst) |
|---|---|---|---|---|
| then all (ticket 06) | 5.5 / 2,076 / 1.33 / 4.36 | 1.38 | 0 | 0 |
| then widen | 5.1 / 2,006 / 1.44 / 4.37 | 1.34 | −0.6% | +0.4% (+2.9%) |
| then all, last 182 days | 4.0 / 1,708 / 1.20 / 4.28 | 1.14 | −0.8% | −0.8% (+1.5%) |
| then widen over the last 182 days (fallback only) | 3.9 / 1,681 / 1.27 / 4.06 | 1.12 | −0.9% | +0.0% (+2.8%) |
| **then widen, last 182 days** | **3.7 / 1,632 / 1.25 / 3.95** | **1.09** | **−1.1%** | **−0.5% (+4.0%)** |
| then widen, last 42 days | 3.6 / 1,566 / 1.27 / 3.97 | 1.04 | −0.6% | −0.3% (+5.6%) |
| then widen, last 28 days | 3.5 / 1,498 / 1.28 / 4.17 | 1.04 | −0.4% | +0.9% (+7.6%) |
| ±15 min, 30 trips, then widen, last 182 days | 4.2 / 1,712 / 1.23 / 4.43 | 1.14 | −1.7% | −1.7% (+8.8%) |

- **None of the 123 rules passes all four of Gri Sabah out's numbers over all weeks.** The smallest gap is 1.04, for the last 28 or 42 days.
- **Six rules pass it on tuning weeks.** `choose.py` picked the one with the lowest other-cell mean: last 42 days, gap 0.98. On test weeks its gap is 1.16.
- **Shorter cuts help Gri Sabah out and hurt elsewhere.** With a cut of 14 or 28 days, the worst other cell gets 7.5–15.8% worse on test weeks.
- **±15 min, 30 trips over the last 182 days is the best for the other cells** (−1.7%). It gives Gri Sabah out back on test weeks: 5.2 min, 1,916 m, 5.19 min.
- **Same schedule first and the N most recent don't pass Gri Sabah out.** Their gaps over all weeks are 1.16–1.34.

### Why 182 days and not 42

In-semester trips at the start of Spring 2026, the only semester start with history before it ([`semester_start.py`](profile-tuning/semester_start.py), [`out/semester_start.txt`](profile-tuning/out/semester_start.txt)). Each cell reads ghost arrival, position, tracked up to 10 min and beyond. Both splits are included.

| period | line | trips | ticket 06 | 42 days | 91 days | 182 days |
|---|---|---|---|---|---|---|
| first 3 weeks | Sarı-Kırmızı | 341 | 3.9 / 1,348 / 1.27 / 3.48 | 4.2 / 1,474 / 1.36 / 3.64 | 3.9 / 1,339 / 1.27 / 3.46 | 3.9 / 1,348 / 1.27 / 3.48 |
| first 3 weeks | all lines | 592 | 3.5 / 1,298 / 1.16 / 3.20 | 3.7 / 1,338 / 1.24 / 3.36 | 3.4 / 1,277 / 1.17 / 3.20 | 3.5 / 1,298 / 1.16 / 3.20 |
| rest of spring | all lines | 2,155 | 3.1 / 1,105 / 0.92 / 2.43 | 3.1 / 1,111 / 0.95 / 2.43 | 3.0 / 1,102 / 0.94 / 2.42 | 3.0 / 1,101 / 0.92 / 2.42 |

- **On 16 February 2026 the last 42 days hold only the last two weeks of Fall 2025 in semester.** The new semester's first days then take over. Sarı-Kırmızı gets 5–9% worse for three weeks.
- **The last 182 days hold all of Fall 2025 there**, so the rule equals ticket 06.
- **91 days is fine at the start.** Later in the spring it is slightly worse than 182 days on Kahverengi and Mor (Mor 3.3 min and 1,361 m, against 3.2 and 1,306).
- **Elsewhere 182 days is as good as 42 or better.**
  - On tuning weeks the other-cell mean is −1.1% against −0.6%, and the worst is +1.8% against +5.9%.
  - On test weeks it is −0.5% against −0.3%. The worst is +4.0% against +5.6%, and Gri Sabah out's gap is 1.14 against 1.16.
  - 42 days wins only on Gri Sabah out's tuning weeks.

### The recommended rule, per line and semester status

Ticket 06 → the 182-day rule, with ticket 20's pace ([`out/judge.txt`](profile-tuning/out/judge.txt)). The tracked horizon comes from ticket 06's estimate. **Bold** marks a number over its bar.

Test (even) weeks:

| line | status | trips | ghost arrival p90 (min) | ghost position p90 (m) | tracked ≤ 10 min | tracked > 10 min |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 1,449 | 3.7 → 3.8 | 1,264 → 1,271 | 1.05 → 1.05 | 2.83 → 2.83 |
| Sarı-Kırmızı | out | 330 | 2.5 → 2.5 | 1,079 → 1,076 | 0.81 → 0.81 | 1.83 → 1.84 |
| Kahverengi | in | 276 | 1.6 → 1.6 | 586 → 589 | 0.85 → 0.86 | 1.73 → 1.71 |
| Kahverengi | out | 6 | 1.8 → 1.6 | 687 → 630 | 0.88 → 0.82 | 1.44 → 1.22 |
| Lacivert | in | 225 | 2.9 → 2.8 | 966 → 936 | 0.93 → 0.92 | 2.07 → 2.05 |
| Lacivert | out | 12 | 1.9 → 2.1 | 751 → 795 | 0.81 → 0.84 | 1.35 → 1.62 |
| Mor | in | 269 | 3.1 → 3.1 | 1,213 → 1,218 | 0.96 → 0.96 | 2.42 → 2.41 |
| Mor | out | 79 | 2.7 → 2.6 | 1,100 → 1,060 | 0.79 → 0.76 | 1.80 → 1.70 |
| Gri Sabah | in | 200 | 3.4 → 3.5 | 1,363 → 1,417 | 1.01 → 1.02 | 2.80 → 2.81 |
| Gri Sabah | out | 25 | **6.6** → 4.0 | **2,338 → 1,659** | 1.36 → 1.27 | **5.10 → 4.55** |
| Gri Akşam | in | 97 | 3.3 → 3.3 | 1,240 → 1,263 | 0.93 → 0.94 | 2.57 → 2.60 |
| Gri Akşam | out | 17 | **10.8 → 10.4** | **3,348 → 3,264** | 1.32 → 1.23 | **5.97 → 5.96** |
| all | | 2,985 | 3.4 → 3.4 | 1,232 → 1,233 | 0.99 → 0.99 | 2.69 → 2.69 |

All weeks, the 182-day rule:

| line | status | trips | ghost arrival | ghost position | tracked ≤ 10 min | tracked > 10 min | bar |
|---|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 3,116 | 3.7 | 1,250 | 1.03 | 2.73 | passes |
| Sarı-Kırmızı | out | 682 | 2.5 | 1,072 | 0.82 | 1.83 | passes |
| Kahverengi | in | 599 | 1.7 | 639 | 0.87 | 1.75 | passes |
| Kahverengi | out | 18 | 1.3 | 539 | 0.71 | 1.13 | under 30 |
| Lacivert | in | 518 | 2.9 | 973 | 0.91 | 2.04 | passes |
| Lacivert | out | 17 | 2.0 | 737 | 0.85 | 1.73 | under 30 |
| Mor | in | 581 | 3.2 | 1,243 | 1.01 | 2.51 | passes |
| Mor | out | 183 | 2.3 | 996 | 0.76 | 1.67 | passes |
| Gri Sabah | in | 313 | 3.7 | 1,476 | 1.04 | 2.85 | passes |
| Gri Sabah | out | 59 | 3.7 | **1,632** | 1.25 | 3.95 | **fails position** |
| Gri Akşam | in | 141 | 3.2 | 1,207 | 0.94 | 2.57 | passes |
| Gri Akşam | out | 29 | **8.7** | **2,856** | 0.99 | **5.81** | under 30 |
| all | | 6,256 | 3.3 | 1,210 | 0.98 | 2.62 | passes |

Which cells pass each bar, over all weeks, among the 10 held cells:

- **Ghost arrival (≤ 4 min):** all 10. Ticket 06 failed Gri Sabah out at 5.5.
- **Ghost position (≤ 1.5 km):** 9 of 10. Gri Sabah out fails at 1,632 m. Gri Sabah in passes at 1,476 m, 24 m inside the bar.
- **Tracked up to 10 min (≤ 2 min):** all 10.
- **Tracked beyond 10 min (≤ 4 min):** all 10, Gri Sabah out narrowly at 3.95. Ticket 06 failed it at 4.36.

Two cells sit at the edge:

- **Gri Sabah in semester fails ghost position on tuning weeks under every one of the 123 rules** (1,525–1,727 m, 113 trips). Under this rule it also fails arrival there: 4.2 min and 1,600 m. It passes on test weeks (3.5 min, 1,417 m) and over all weeks.
- **Gri Akşam out of semester fails badly but has only 17–29 trips.** Its trips are lost before the end, as ticket 20 found.

### The pace's gain

Test weeks, all lines. Baseline (no pace) → pace, both from the same profiles ([`out/judge.txt`](profile-tuning/out/judge.txt)). The 90% intervals come from resampling test-week service days.

| profile | up to 10 min | beyond 10 min |
|---|---|---|
| ticket 06 (ticket 20) | 1.19 → 0.99: 16.9% (15.4–18.3) | 3.34 → 2.69: 19.3% (16.7–21.9) |
| ±15 min, 30 trips, then widen | 1.14 → 0.96: 16.0% (14.5–17.5) | 3.18 → 2.59: 18.4% (15.8–21.2) |
| last 42 days | 1.20 → 1.01: 16.1% (14.7–17.7) | 3.39 → 2.72: 19.7% (17.0–22.3) |
| **last 182 days (recommended)** | **1.18 → 0.99: 16.4% (15.0–17.9)** | **3.31 → 2.69: 18.7% (16.0–21.3)** |

- **The recommended rule lowers the unpaced baseline a little and keeps the paced p90 where it was.** The pace's cut drops by 0.5–0.6 points and still clears 15% pooled.
- **Per-cell pace cuts weren't recomputed.** Per-cell paced p90s are in the tables above.

### The range

**Nothing computes it now.**

- Ticket 06 says "The median is the estimate and p10–p90 is the range". It also says "Every estimate comes with its p10–p90 range and the number of past trips behind it".
- `sdlib.profiles` and `trlib` keep only the median.
- Ticket 20 says "The p10–p90 range wasn't measured".

[`range.py`](profile-tuning/range.py) builds it from the same pool as the median.

**The literal ranges:**

- **Ghost bus.** T + p10 to T + p90 of the pool's offsets at that stop, filled and made non-decreasing like the median. T is the departure time.
  - The position range is the stretch of route between where the p90 and p10 curves put the bus.
- **Tracked bus, segment.** The p10, p50 and p90 over pool trips of the time from the latest known stop passage to the stop.
  - The lower width is p50 − p10 and the upper width is p90 − p50.
  - A pool trip counts if it has both passages. With fewer than 5 such trips, the curves below answer. That was 0.0% of estimates.
- **Tracked bus, curves.** The p10 and p90 curves read forward like the median. They are cheaper but too narrow: a difference of two quantile curves isn't a quantile of the difference.

**How the range follows the pace.** `est` is ticket 20's paced estimate.

- **as is:** latest passage + p10 to latest passage + p90, with the pace ignored.
- **shift:** est − lower width to est + upper width.
- **stretch:** est − pace × lower width to est + pace × upper width.
- **calibrated:** stretch, with each tail scaled by one factor per horizon. The factor is fitted on tuning weeks so that the tail misses 10%.
- **calibrated per cell:** the same, with factors per line, status and horizon where the cell has at least 30 tuning-week trips in that horizon. Other cells get the pooled factors.
- **from errors:** est plus the tuning-week p10 and p90 of (true − est) ÷ time to go, times the time to go. It needs no pool.

Every rule keeps the range from starting before now or ending before the estimate. Ghost buses have no pace, so they get the literal range and the same two calibrations.

**Pooled coverage.** Test weeks under the 182-day profile ([`out/range.txt`](profile-tuning/out/range.txt)). Coverage is the share of true arrivals inside the range, with the share below and above in brackets. Width is median (p90) in min.

| range | up to 10 min: inside | width | beyond 10 min: inside | width |
|---|---|---|---|---|
| tracked, as is | 77% (12 / 12) | 1.3 (2.7) | 77% (12 / 11) | 4.3 (7.1) |
| tracked, shift | 80% (10 / 10) | 1.3 (2.7) | 83% (10 / 7) | 4.2 (7.0) |
| tracked, stretch | 80% (10 / 10) | 1.3 (2.7) | 83% (9 / 7) | 4.2 (7.0) |
| tracked, calibrated | 79% (10 / 11) | 1.3 (2.6) | 78% (11 / 11) | 3.6 (5.9) |
| **tracked, calibrated per cell** | **80% (10 / 10)** | **1.3 (2.6)** | **79% (10 / 11)** | **3.6 (6.0)** |
| tracked, from errors | 80% (10 / 10) | 1.4 (2.8) | 79% (10 / 11) | 3.6 (5.7) |
| tracked, curves, stretch | 62% (17 / 21) | 0.9 (2.2) | 75% (12 / 13) | 3.5 (6.2) |
| tracked, fix anchor, calibrated per cell | 80% (10 / 10) | 1.3 (2.5) | 79% (10 / 11) | 3.6 (5.9) |
| ghost, literal | 76% (13 / 11) | 1.9 (3.5) | 76% (15 / 9) | 5.1 (8.7) |
| ghost, calibrated | 79% (10 / 11) | 1.9 (3.6) | 79% (9 / 11) | 5.2 (8.8) |
| **ghost, calibrated per cell** | **79% (10 / 11)** | **2.0 (3.4)** | **79% (9 / 12)** | **5.2 (8.5)** |

- **The ghost position range** covers 75% as is (median width 1,404 m). With the pooled factors it covers 78% (1,476 m).
- **Pooled, plain stretch is nearly enough.** It covers 80% up to 10 min. Beyond 10 min it runs 0.6 min too wide, at 83%.
- **The cells differ.** Up to 10 min, stretch covers only 71–75% on Sarı-Kırmızı out, Mor out and the gray lines in semester. It covers 62–67% on the gray lines out of semester.
- **The profile rule moves the literal range.** Stretch covers 81% / 85% under ticket 06, 75% / 79% under 42 days, and 80% / 83% under 182 days.
  - After per-cell calibration, all three land at 79–80% / 78–79%.
  - The factors depend on the rule, so they must be refitted if it changes.
- **The tuning-week factors are fitted on the pace × width.**
  - Pooled tracked factors, lower / upper: 1.02 / 0.96 up to 10 min, and 0.94 / 0.77 beyond.
  - Pooled ghost factors: 1.14 / 0.98 and 1.21 / 0.88.
  - Per cell, tracked factors run from 0.69 to 1.60. Every factor above 1.3 is on a gray line, where the pool's spread understates the error.

**Per line and status.** Test weeks. Each cell is coverage up to 10 min / beyond 10 min, with median widths in min for the recommended ranges.

| line | status | trips | tracked, stretch | **tracked, cal. per cell** | ghost, literal | **ghost, cal. per cell** | position, calibrated |
|---|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 1,449 | 83% / 87% | 80% (1.4) / 79% (3.7) | 81% / 79% | 80% (1.8) / 79% (5.6) | 82% (1,719 m) |
| Sarı-Kırmızı | out | 330 | 75% / 78% | 78% (1.1) / 76% (2.6) | 73% / 73% | 77% (1.9) / 76% (3.8) | 72% (1,199 m) |
| Kahverengi | in | 276 | 82% / 79% | 82% (1.2) / 80% (3.1) | 79% / 77% | 84% (2.3) / 85% (3.7) | 79% (803 m) |
| Kahverengi | out | 6 | 83% / 100% | 83% (1.2) / 100% (2.7) | 94% / 53% | 100% (2.3) / 87% (3.5) | 94% (733 m) |
| Lacivert | in | 225 | 81% / 83% | 79% (1.2) / 79% (3.1) | 75% / 74% | 82% (1.9) / 83% (4.7) | 77% (1,255 m) |
| Lacivert | out | 12 | 59% / 57% | 59% (0.7) / 52% (1.7) | 26% / 22% | 29% (1.1) / 24% (2.7) | 24% (647 m) |
| Mor | in | 269 | 79% / 83% | 82% (1.5) / 83% (3.7) | 75% / 76% | 80% (2.1) / 84% (5.7) | 77% (1,560 m) |
| Mor | out | 79 | 72% / 76% | 79% (1.2) / 76% (2.5) | 63% / 63% | 70% (2.1) / 74% (3.7) | 68% (1,146 m) |
| Gri Sabah | in | 200 | 71% / 77% | 82% (1.6) / 81% (4.4) | 64% / 67% | 78% (2.4) / 83% (6.8) | 70% (1,502 m) |
| Gri Sabah | out | 25 | 67% / 68% | 79% (2.1) / 69% (4.7) | 50% / 71% | 58% (1.3) / 85% (6.8) | 73% (1,809 m) |
| Gri Akşam | in | 97 | 73% / 76% | 84% (1.5) / 85% (4.7) | 73% / 67% | 85% (2.6) / 76% (4.8) | 70% (1,322 m) |
| Gri Akşam | out | 17 | 62% / 44% | 62% (1.0) / 43% (3.4) | 43% / 25% | 50% (1.6) / 33% (5.5) | 40% (1,327 m) |
| all | | 2,985 | 80% / 83% | 80% (1.3) / 79% (3.6) | 76% / 76% | 79% (2.0) / 79% (5.2) | 78% (1,476 m) |

- **Per-cell factors hold up on test weeks.** Among held cells, tracked coverage is 76–85%, against 71–87% with stretch. Ghost coverage is 70–85%, against 63–81% literal. The gains are on the gray lines in semester and Mor out.
- **"From errors" is level pooled but uneven per cell.** For example, Sarı-Kırmızı out is 85% / 88% and Kahverengi in is 78% / 69%. It isn't recommended.
- **Out-of-semester cells whose profiles are off still miss.**
  - Tracked beyond 10 min: Gri Sabah out 69% (25 trips), Gri Akşam out 43% (17 trips) and Lacivert out 52% (12 trips).
  - Ghost: Mor out 70% / 74%.
  - Ghost position: 68% on Mor out and 70% on the gray lines in semester, with the pooled factors only.
- **Over all weeks the pattern is the same.** Tracked calibrated per cell covers 80% / 79%, and ghost 80% / 80%.

### Anchor

Counting a tracked estimate from the latest fix, `t_f + pace × (O[stop] − O(s_f))`, instead of the latest known stop passage ([`anchor.py`](profile-tuning/anchor.py), [`out/anchor.txt`](profile-tuning/out/anchor.txt)). Both anchors use the same pace, built from passages. The table is for test weeks, all lines, 182-day profile, with the 90% intervals from resampling test-week days.

| | up to 10 min | beyond 10 min |
|---|---|---|
| with the pace | 0.99 → 0.96: −2.1% (−2.4 to −1.9) | 2.69 → 2.66: −0.9% (−1.1 to −0.6) |
| without the pace | 1.18 → 1.14: −3.4% (−3.7 to −3.1) | 3.31 → 3.27: −1.2% (−1.4 to −1.0) |

- **The pace takes about a third of the fix anchor's gain up to 10 min**, and a quarter beyond.
- **On test weeks every held cell gains 1–3% up to 10 min.** Beyond 10 min, held cells change by −1% to +1% on either split.
- **Gri Sabah out, all weeks:** 1.25 → 1.18 and 3.95 → 3.91. No verdict changes.
- **Kahverengi out gets worse beyond 10 min:** +10% on test weeks (6 trips) and +14% over all weeks (18 trips). Ticket 06's profile shows the same (+5%, +10%).
- **The range doesn't need a separate rule for it.** The per-cell calibrated range around the fix-anchored estimate covers 80% / 79%. Its p90 width is 0.1 min narrower.
- **Verdict: a small, consistent gain.** Take it if the live side has the latest fix at hand, which it does.

### Caveats

- **Gri Sabah out of semester is 59 trips on 14 service days**, 25 of them on test weeks. It isn't held to the bar on test weeks. Its intervals are wide: beyond 10 min is 3.02–5.04.
- **The menu grew after the first results.**
  - Recency, same schedule and the N most recent were added after the first sweep and after `gray_pool.py` showed the cause.
  - Fallback-only recency and ±15 min / 30 trips with recency were added after the first choice.
  - Every choice still read tuning weeks only.
- **The switch from 42 to 182 days came after the test weeks were seen.**
  - It rests on [`semester_start.py`](profile-tuning/semester_start.py), which uses both splits.
  - The two rules differ by 0.2 points of mean on test weeks, so the test weeks no longer cleanly separate them.
- **Only one semester start could be tested: Spring 2026.**
  - Fall 2026 starts on 28 September 2026. Its last 182 days reach back to about 30 March 2026, which is most of Spring 2026 and none of Fall 2025. That is untested.
- **A cell with fewer than 8 trips in the last 182 days falls back to all history.**
  - Gri Sabah had no out-of-semester trips in the 2026 winter break. Its next summer will start from all history, as 28 June and 19 July did here.
- **The range factors are fitted on this year's odd weeks and tested on its even weeks.**
  - There are 36 tracked factors (9 cells × 2 horizons × 2 tails) and 36 ghost factors.
  - They depend on the profile rule and need refitting as history grows.
- **Live, the range needs each pool trip's passages, not only the median curve.** The segment quantiles read the time between two stops trip by trip.
- **The tracked horizon here comes from ticket 06's unpaced estimate**, as in ticket 20. Split by each rule's own paced estimate, Gri Sabah out beyond 10 min is 4.06 and fails. The other held cells move by at most 0.05 min.
- **The in-sample bound for Gri Sabah out is an upper bound on what a profile can do.** It sees future trips and the trip itself.

### What it does not settle

- **Gri Sabah out of semester still fails position** (1,632 m against 1,500 m).
  - Even an in-sample ±30 min profile gets 1,612 m. A same-month profile gets 1,231 m.
  - Passing needs a profile that follows the month. Options are a half-life weighting of recent trips, which wasn't swept (only hard cuts and the N most recent were), or ticket 11's same-day adjustment for this cell.
- **Why Gri Sabah's out-of-semester trips in September 2025 took 44.4 min against 34–40 min later.**
  - Whether the route or timetable differed then isn't in the data.
- **Gri Sabah in semester's ghost position sits 24 m inside the bar over all weeks.** It fails on tuning weeks under every rule.
- **Gri Akşam out of semester** is lost before the end on most trips (ticket 20), so its bars and its range (33–46% beyond 10 min) aren't measured on arrivals.
- **Whether per-cell range factors stay stable from one year to the next.**
- **How the Fall 2026 start goes under the 182-day cut.**
