# What window, trip minimum and range should the predictor's profile use?

Type: research
Status: resolved

Findings: branch `research/profile-tuning` (commit `5abefec`), file `.scratch/ring-tracker-v1/research/profile-tuning.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/profile-tuning/` on that branch.

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) learns a line's profile from past trips that departed within ±30 min, falls back to all of the line's trips in that semester status with fewer than 8, and leaves both numbers to the replay. Neither has been tuned. [Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md) and [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md) ran the replay with them as written.

- **Window and trip minimum.** Gri Sabah out of semester is the only line and status that fails a bar: ghost-bus arrival p90 5.5 min and position p90 2,076 m, and tracked arrival p90 beyond 10 min 4.36 min with the pace. 43 of its 59 trips fall back to all of its out-of-semester trips, and that profile runs 3–9 min longer than the trips it predicts. Which window and minimum pass it, and what do they do to every other line and status?
- **The range under the pace.** Ticket 06 shows a p10–p90 range with every estimate, and the map reads it out ("usually 2–3 min", "probably between A and B"). Ticket 20 stretches only the median. How should the range stretch with the pace? Report how often arrivals fall inside it, which should be about 80%, for tracked buses and ghost buses, per line, semester status and horizon.
- **Anchor.** Anchoring a tracked estimate at the latest fix instead of the latest stop passage lowered ticket 06's p90 by 0–5%. Does it still help with the pace?
- Choose on odd ISO weeks and judge on even ones, as tickets 11 and 20 did.
- Reuse ticket 20's replay. Findings: branch `research/own-vehicle-pace`, file `.scratch/ring-tracker-v1/research/own-vehicle-pace.md`, scripts in `.scratch/ring-tracker-v1/research/own-vehicle-pace/`, building on `research/same-day-adjustment`.

## Answer

**Keep ±30 min and 8 trips, but count only the last 182 days, and widen the window instead of falling back to the whole status.** Gri Sabah out of semester's ghost-bus arrival p90 then falls from 5.5 to 3.7 min, and its tracked p90 beyond 10 min from 4.36 to 3.95. Every other line and semester status stays where it was. **The range** is the pool's own p10–p90, stretched by the pace and scaled per line, semester status and horizon, so that it holds about 80% of arrivals. **The anchor moves to the latest fix**, a small gain.

The settings were judged against the bars ticket 06 had then: ghost-bus arrival p90 ≤ 4 min and position p90 ≤ 1.5 km, tracked arrival p90 ≤ 2 min up to 10 min ahead and ≤ 4 min beyond. v1 hides nothing by them ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). "Passes" and "fails" below, and in the findings on the branch, say only which side of those numbers a result fell.

### Which past trips count

For one departure:

1. Past tracked trips of the same line and semester status from the last 182 calendar days. If fewer than 8 of them are in that status, all history counts.
2. The trips whose departure is within ±30 min of this one's service time.
3. With fewer than 8, the window widens until it holds 8: the 8 trips nearest in service time, with trips tied at the edge included.

With no past trips in that status, the departure has no profile. It gets no estimate and the replay doesn't score it.

The median and the pace work as before.

### Why Gri Sabah out of semester ran long

- **Its trips got faster, and its pools kept its slowest ones.** Its 14 trips in September 2025, before Fall 2025 began, took a median 44.4 min from departure to arrival. Later trips took 34–40 min.
- **Its pools fell back to everything.** Its Summer School departures are every 2 hours on weekends, so ±30 min rarely holds 8 past trips. 43 of its 59 profiles fell back to all of its out-of-semester trips, and each held all 14 September trips.
- **The age cut is the fix, not the window.** None of the 66 window, minimum and fallback rules passes the cell on tuning weeks. Even a profile built in hindsight from the cell's own ±30 min trips reaches only 1,612 m. Only a profile that follows the month passes position (1,231 m in hindsight).

### The sweep

123 rules, each with every profile and ticket 20's pace rebuilt walk-forward. Chosen on odd ISO weeks, judged on even ones (`sweep.py`, `choose.py`).

| at ±30 min and 8 trips | Gri Sabah out, all weeks: ghost arrival / position / tracked ≤ 10 / > 10 | other cells, test weeks: mean (worst) |
|---|---|---|
| then all (ticket 06) | 5.5 / 2,076 / 1.33 / 4.36 | 0 |
| then widen | 5.1 / 2,006 / 1.44 / 4.37 | +0.4% (+2.9%) |
| then all, last 182 days | 4.0 / 1,708 / 1.20 / 4.28 | −0.8% (+1.5%) |
| **then widen, last 182 days** | **3.7 / 1,632 / 1.25 / 3.95** | **−0.5% (+4.0%)** |
| then widen, last 42 days | 3.6 / 1,566 / 1.27 / 3.97 | −0.3% (+5.6%) |
| then widen, last 28 days | 3.5 / 1,498 / 1.28 / 4.17 | +0.9% (+7.6%) |

- **Window and minimum on their own are flat.** Over all weeks they keep Gri Sabah out at 5.1–6.1 min, 1,931–2,191 m and 4.36–4.66 min beyond 10 min.
- **No rule passes all four of its numbers over all weeks.** Shorter age cuts help it and hurt elsewhere: 14 or 28 days make the worst other cell 7.5–15.8% worse on test weeks.
- **182 days, not 42.** The tuning weeks picked 42 days, which passed Gri Sabah out there but not on test weeks (4.3 min, 1,741 m, 4.57 min). At the start of Spring 2026, 42 days holds only the last two weeks of Fall 2025, and Sarı-Kırmızı gets 5–9% worse for three weeks. 182 days holds all of Fall 2025 and equals ticket 06 there (`semester_start.py`). It is also as good or better on the other cells on both splits.
- **±15 min and 30 trips** is best for the other cells (−1.7%), mostly on Sarı-Kırmızı in semester, but gives Gri Sabah out back on test weeks (5.2 min, 1,916 m, 5.19 min).

### Against the bars

All weeks, the 10 cells with at least 30 trips (`judge.py`):

| bar | passes | Gri Sabah out, ticket 06 → 182 days |
|---|---|---|
| ghost-bus arrival p90 ≤ 4 min | all 10 | 5.5 → 3.7 |
| ghost-bus position p90 ≤ 1.5 km | 9 of 10 | **2,076 → 1,632 m, fails** |
| tracked ≤ 10 min, p90 ≤ 2 min | all 10 | 1.33 → 1.25 |
| tracked > 10 min, p90 ≤ 4 min | all 10 | 4.36 → 3.95 |

- **Gri Sabah out's gain is real.** Resampled over its 14 service days: arrival −1.80 min (−2.51 to −0.94), position −444 m (−620 to −284), beyond 10 min −0.42 min (−0.90 to −0.08).
- **Its tracked beyond 10 min passes by 0.05 min**, with a 90% interval of 3.02–5.04 min. Split by the paced estimate's own horizon, as the map would split it, it is 4.06 and fails.
- **Other cells change by a mean −0.5% on test weeks.** The worst is Gri Sabah in-semester position, 1,363 → 1,417 m. Nothing that passed now fails.
- **Gri Sabah in semester sits on the position bar.** It fails on tuning weeks under every rule tried (1,525–1,727 m) and passes on test weeks and over all weeks, 24 m inside.
- **The pace's gain barely moves.** On test weeks it goes from 16.9% to 16.4% up to 10 min, and from 19.3% to 18.7% beyond. The paced p90s stay at 0.99 and 2.69 min, because the new profile does part of what the pace did.
- Gri Akşam out of semester (29 trips) is still far off: 8.7 min, 2,856 m and 5.81 min beyond 10 min. Most of its trips are lost before they arrive.

### The range

Nothing computed it before: the replays kept only the median. It is built from the same past trips as the median.

- **A departure that is not departed or due** gets no range.
- **Ghost bus**: over those trips, the p10, p50 and p90 of the time from the departure time to the stop. The range is the estimate minus `f_low × (p50 − p10)` to the estimate plus `f_high × (p90 − p50)`.
- **Tracked bus**: over those trips, the p10, p50 and p90 of the time from the latest known stop passage to the stop. The range is the estimate minus `pace × f_low × (p50 − p10)` to the estimate plus `pace × f_high × (p90 − p50)`.
  - A difference of two quantile curves isn't a quantile of the difference. So the widths are read trip by trip, and the live side needs each past trip's stop passages, not only the median curve.
- **Factors** are fitted so that each end misses 10%, per line, semester status and horizon, where the line and status has at least 30 trips in that horizon. The others get the pooled factors. That is 36 factors for tracked buses and 36 for ghost buses. v1 refits them every night on all weeks of the last 365 days ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). The numbers below are from factors fitted on tuning weeks.
  - The horizon is taken from the estimate the map shows. A ghost bus that never started counts it from its departure time, not from now: a stop the profile puts 15 min into the trip is beyond 10 min for the whole trip.
- A range never starts before now or ends before the estimate.
- **A ghost bus's position range** is the stretch of route between the last stop whose range has ended and the first stop whose range hasn't begun. The page reads it from the stop ranges it holds.
- Both formulas build the range outward from the estimate, so a ghost pin is always inside its position range.

Test weeks, share of arrivals inside the range, with the median width (`range.py`):

| | up to 10 min | beyond 10 min |
|---|---|---|
| tracked bus | 80% (1.3 min) | 79% (3.6 min) |
| ghost bus | 79% (2.0 min) | 79% (5.2 min) |
| ghost bus position, between the p10 and p90 curves | 78% (1,476 m) | |

- **Per cell**, tracked is at 76–85% and ghost at 70–85%.
- **The position row is `range.py`'s stretch**: the route between where the p10 and p90 curves put the bus, with the pooled factors. The stretch between stops that v1 shows isn't measured.
- **Plain stretch, with no factors, is right pooled but not per cell.** It gives 80% and 83%, but the gray lines fall to 62–75%, where the pool's spread understates the error.
- **Out-of-semester cells whose profiles are off still fall short.** Beyond 10 min, tracked Gri Sabah out is at 69%. Ghost Mor out is at 70–74%. Gri Akşam out is at 33–46%.

### Anchor

`t_f + pace × (O[stop] − O(s_f))`, from the latest fix at time `t_f` and along-route position `s_f`, with the profile `O` read along the route between passages. The pace is still built from stop passages (`anchor.py`).

| test weeks, all lines | up to 10 min | beyond 10 min |
|---|---|---|
| with the pace | 0.99 → 0.96 min, −2.1% | 2.69 → 2.66 min, −0.9% |
| without the pace | 1.18 → 1.14 min, −3.4% | 3.31 → 3.27 min, −1.2% |

- Every held cell gains 1–3% up to 10 min. Beyond 10 min they move −1% to +1%.
- Kahverengi out of semester gets 10–14% worse beyond 10 min, on 6–18 trips.
- The same range works around it: 80% and 79%.

### Caveats

- **Gri Sabah out of semester is 59 trips on 14 service days**, 25 of them on test weeks, so its intervals are wide.
- **The menu grew after the first results.** Age cuts were added after the first sweep showed the cause. The switch from 42 to 182 days came after the test weeks were seen, and rests on the semester start, which uses both splits.
- **Only one semester start could be tested**, Spring 2026. Fall 2026 starts on 2026-09-28. Its last 182 days reach back to 2026-03-30: most of Spring 2026 and none of Fall 2025.
- **A cell with fewer than 8 trips in the last 182 days uses all history.** Gri Sabah had no out-of-semester trips in the 2026 winter break, so its next summer starts from all history again.
- **Not tried**: weighting recent trips by a half-life instead of a hard cut. Only a profile that follows the month passed Gri Sabah out's position.
- Why Gri Sabah's out-of-semester trips took 44.4 min in September 2025 isn't in the data.
