# 53: The pace, and the replay as a tracked bus

Status: ready-for-agent
Blocked by: 52

## What to build

A tracked bus's estimates count from its latest fix, and stretch with how fast this vehicle is driving today.

- **The estimate** at a stop ahead is `t_f + pace × (O[stop] − O(s_f))`: the fix's time, plus the profile's median time from where the bus is to the stop, times the pace.
- **The pace** compares this vehicle's stop-to-stop times today with the profile's.
- **The replay** now also scores each tracked trip as a tracked bus, on arrival error at each stop ahead.

Example: a bus has taken 12 min over a stretch the profile gives 10 min, and its vehicle has no earlier trips to read. Leaving the weights out, its pace is `(12 + 10 × 1) / (10 + 10)` = 1.1, so a stop the profile puts 5 min ahead is estimated 5.5 min ahead.

The live side will run this same code on each fix ([58](58-estimates-for-tracked-buses.md)).

Rules and numbers: [part 5](../spec.md#5-the-predictor), the tracked-bus line of Estimates, The pace, and The replay. Detail: [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md). A Python version is on the `research/own-vehicle-pace` branch, as a reference.

## Acceptance criteria

- [ ] A tracked bus is estimated from its latest fix: `t_f + pace × (O[stop] − O(s_f))`, where `t_f` and `s_f` are the fix's time and progress along the route and `O` is the profile's median.
- [ ] The pace reads this trip's stop passages so far, and the stop passages of the vehicle's earlier trips that service day, on any line.
- [ ] Each pair of consecutive stop passages took `o` seconds against `p` in its own trip's profile. `o` is clipped to between `p/3` and `3p`.
- [ ] Each pair counts `w = 2^(−age / 30 min)`.
- [ ] The pace is `(Σ w·o + 10 min × prior) / (Σ w·p + 10 min)`.
- [ ] The prior is the vehicle's pace on this line over the 7 service days before, from pairs within ±60 min of the departure's service time: `(Σ o + 30 min) / (Σ p + 30 min)`.
- [ ] The pace applies when at least 5 min of profile time has been read, from today or from the 7 days before. Otherwise it is 1.
- [ ] The replay scores each tracked trip as a tracked bus too: on arrival error at each stop ahead, with the pace, predicting each day from earlier days only.
- [ ] Tests on made-up trips cover the clip, the weights, the prior and the 5-min rule.
- [ ] Run over the imported record, it is compared with the research, and each difference is explained: tracked-bus arrival error p90 is 1.19 min up to 10 min ahead and 3.33 min beyond.

## Comments

Note for the builder, from reading the research code on 2026-10-07. Nothing here was measured again, so check it before relying on it:

- **The comparison numbers may be the replay without the pace.** 1.19 min and 3.33 min look like the research's figures for a tracked bus estimated from its latest fix with the pace left at 1. With the pace, the research seems to give about 0.98 min up to 10 min ahead and about 2.65 min beyond. Find the with-pace figures on the `research/own-vehicle-pace` branch, and correct the numbers in the criterion itself.
