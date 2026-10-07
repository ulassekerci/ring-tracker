# 52: The profile, and the replay as a ghost bus

Status: ready-for-agent
Blocked by: 51

## What to build

The predictor's base: how long after its departure time a bus usually gets to each stop, learned from past tracked trips. And the nightly check that decides which lines know enough to show estimates.

- **The profile** of a departure is built from the past trips that count for it. Its median is the estimate.
- **The replay** runs every night after the derivation. It walks through the last 365 days, predicts each day from earlier days only, and scores each tracked trip as if its tracker died at departure.
- **Its results** say, per line and semester status, how many trips it scored and whether estimates show.

The pace comes with [53](53-the-pace-and-the-replay-as-a-tracked-bus.md), the range with [54](54-the-range-and-its-factors.md). The live side reads the results from [57](57-estimates-for-departures-that-havent-started.md) on. The backend will build every profile with this same code.

Rules and numbers: [part 5](../spec.md#5-the-predictor), What it learns from, The profile, the first Estimates line, and The replay. Detail: [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md). Python versions are on the `research/profile-tuning` and `research/same-day-adjustment` branches, as a reference.

## Acceptance criteria

The profile:

- [ ] It learns from tracked trips only, through their stop passages. In semester and out of semester are learned apart, by `semesters.json`.
- [ ] For one departure, the trips that count are the tracked trips of the same line and semester status from the last 182 calendar days. If fewer than 8 of them exist, all of the line's history in that status counts.
- [ ] Of those, the trips whose departure is within ±30 min of this one's service time. With fewer than 8, the window widens to the 8 trips nearest in service time, with trips tied at the edge included.
- [ ] With no past trips in that status, the departure has no profile and no estimate.
- [ ] The profile is, for each stop passage, how long after the departure time those trips got there. Its median is the estimate, and between stops it is read along the route.
- [ ] A departure no vehicle has started is estimated at each stop as its departure time plus the profile's median time to the stop.
- [ ] No estimate is adjusted by other vehicles' trips that day.

The replay:

- [ ] It runs in the nightly run, after the derivation, from scratch, over the last 365 days.
- [ ] It predicts each day from earlier days only.
- [ ] As a ghost bus, each tracked trip is scored on arrival error at each stop. A trip with no profile isn't scored.
- [ ] A new SQL file creates the one table its results go in: per line and semester status, the count of scored trips and whether estimates show.
- [ ] A line and semester status starts showing estimates at 30 scored trips and stops only under 20.
- [ ] The results are written in the nightly run's transaction.
- [ ] Tests on made-up trips cover each profile rule, the walk forward, and a count moving between 19, 20, 29 and 30.
- [ ] Run over the imported record, it is compared with the research, and each difference is explained:
  - ghost-bus arrival error p90 is 3.4 min overall, and 3.7 min for Gri Sabah out of semester;
  - Kahverengi, Lacivert and Gri Akşam out of semester have 17–29 scored trips and show no estimates.
- [ ] How long the replay takes is reported. The research replays took 7–10 s for a year.

## Comments

Notes for the builder, from reading the research code on 2026-10-07. Nothing here was measured again, so check it before relying on it:

- **The 3.4 min in the comparison may be the old profile's.** It looks like the figure from before the 182-day rule. With the 182-day rule the research seems to give 3.3 min. If your run confirms that, correct the number in the criterion itself.
- **The research code and this ticket differ on a departure with no past trips in its semester status.** The Python falls back to the other semester status. This ticket and the spec say it has no profile. That can explain a difference in the scored-trip counts.
