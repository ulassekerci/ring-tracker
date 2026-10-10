# 54: The range and its factors

Status: ready-for-agent
Blocked by: 53

## What to build

Every tracked and ghost-bus estimate comes with a range: the stretch of time the bus will most likely arrive in. The nightly run refits how wide the ranges are, so that each end misses one arrival in ten.

- **The range** is built outward from the estimate, from the spread of the same past trips the median comes from.
- **The factors** `f_low` and `f_high` scale each side. The replay fits them every night on the same 365 days and stores them with its results.

The page shows the ranges from [58](58-estimates-for-tracked-buses.md) and [59](59-ghost-buses-on-the-map.md) on.

Rules and numbers: [part 5](../spec.md#5-the-predictor), The range, and the factors in The replay. Detail: [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md).

## Acceptance criteria

- [ ] A departure that is not departed or due gets no range.
- [ ] Ghost bus: over the profile's trips, the p10, p50 and p90 of the time from the departure time to the stop. The range runs from the estimate minus `f_low × (p50 − p10)` to the estimate plus `f_high × (p90 − p50)`.
- [ ] Tracked bus: over those trips, the p10, p50 and p90 of the time from the latest known stop passage to the stop. The range runs from the estimate minus `pace × f_low × (p50 − p10)` to the estimate plus `pace × f_high × (p90 − p50)`.
- [ ] A range never starts before now or ends before the estimate.
- [ ] The factors are fitted so that each end misses 10% of arrivals, per line, semester status and horizon (up to 10 min ahead, and beyond), for tracked buses and for ghost buses.
- [ ] A line and status with under 30 trips in a horizon gets the pooled factors.
- [ ] The horizon is taken from the estimate the map shows. A ghost bus that never started counts it from its departure time, not from now.
- [ ] The replay refits the factors every night on the scored trips of the same 365 days, and stores them in its results table, in the nightly run's transaction.
- [ ] Tests on made-up trips cover both formulas, the two limits on a range, the pooled factors and the horizon rule.
- [ ] Run over the imported record, the share of arrivals inside the range is reported per line, semester status and horizon, and compared with the research: ranges up to 5 min wide held 77–80% of arrivals, and wider ones 75–92%. Each difference is explained.
- [ ] The replay holds less in memory and gives the same figures, as the note below says. Its peak and how long it takes are reported: they were 770 MB and 18–19 s.

## Comments

Note for the builder, from building [53](53-the-pace-and-the-replay-as-a-tracked-bus.md) on 2026-10-10. The user asked for it. The savings are estimates from 53's measurements, so measure them:

- **The replay peaks at 770 MB on the imported record**, of which about 430 MB is in use at once. With a 256 MB heap the run fails. `/usr/bin/time -v pnpm nightly-run` shows the peak.
- **The user wants it lowered wherever no figure changes.** A slower replay is fine. The server has 24 GB, so nothing depends on it yet.
- **Walk day by day, not line by line.** `replay` builds every trip's profile first and keeps it, because a pace reads its vehicle's trips on other lines. A pace needs only those trips' pairs, of that service day and the 7 before. So for each service day: build its trips' profiles and pairs, score its trips, and drop the profiles. About 100 MB, and no slower.
- **Hold each arrival error once.** Each is in its line and semester status's list, again in the list for all lines, and `percentile` sorts a copy. That is about 210 MB for 8.8 million tracked estimates, where one list sorted in place is 70 MB. This ticket changes what the replay keeps of each estimate, so settle this with the factors' fit.
- **Read a trip's fixes when its day is scored.** `readHistory` holds all 624,000 at once, each as an object, and no profile reads them. About 40 MB, for one more query per day.
- **Check that no figure changed** by running the code from before and the code from after on the same database on the same day. Every figure the report prints must be the same.
