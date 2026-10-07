# 50: Stop passages

Status: ready-for-agent
Blocked by: 48

## What to build

For each tracked trip, when the bus reached and departed each stop of its line. These times are all the predictor learns from.

The derivation command writes them next to the trips, for the same date range. The live side will run the same rule on today's trips ([58](58-estimates-for-tracked-buses.md)), so it works fix by fix.

Rules and numbers: [part 4](../spec.md#4-derivation), Stop passages; a fix's time in [part 3](../spec.md#3-the-record). Detail: [What is a trip's stop passage at its first stop?](26-first-stop-passage.md), [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md), [Which stops and passages get an arrival row?](25-arrival-estimate-stops.md). A Python version of the first-stop rule is on the `research/first-stop-passage` branch, as a reference.

## Acceptance criteria

- [ ] A new SQL file creates the stop-passages table: one row per trip and position in its line's stop order, with a reached and a departed time.
- [ ] A stop the line visits twice gets two passages. The stop two sections share is one.
- [ ] Reached is the moment the bus passes 40 m before the stop along the route, departed the moment it passes 40 m after. Both are interpolated in time between the two fixes around them.
- [ ] A fix's time is `timestamp` minus `ago` where the row has `ago`, and `timestamp` otherwise.
- [ ] A passage is dropped when the fixes around it are over 60 s apart. The trip's other passages stay.
- [ ] The first stop has only a departed time: the moment the bus gets 40 m from the stop's point, straight-line.
  - It takes the vehicle's fixes within 150 m of the first stop right before the leave-event.
  - It picks the last one within 40 m of the stop's point and the fix after it, and interpolates in time between them.
  - Over 60 s apart, the passage is dropped. With no fix within 40 m, the trip has no first-stop passage.
- [ ] The last stop has only a reached time: the trip's arrival.
- [ ] A lost trip keeps its passages up to where it was lost.
- [ ] The derivation command writes the passages of the days it derives in the same transaction as their trips, replacing what was there.
- [ ] Fed one fix at a time, the rule gives the same passages as when run over the whole trip.
- [ ] Tests cover: an interpolated passage, a dropped one, a stop visited twice, `havacilik` timed on the way back, a first stop with no fix within 40 m, and a lost trip.
- [ ] Run over the imported record, it is compared with the research, and each difference is explained:
  - the first-stop passage is bracketed within 60 s on 99.1% of `a2Metro` trips, 99.1% of `a1Kapisi` trips and 97.8% of `doguYurtlar` trips;
  - it comes about 40 s before the leave-event;
  - the 60 s rule drops about 0.2% of the passages between the first and last stop.
