# 49: Rejecting and confirming a start

Status: ready-for-agent
Blocked by: 48

## What to build

The last two steps of the start rule, so that a vehicle driving past a first stop on another line's road, or pulling out and going back to the garage, doesn't become a trip.

- **Step 4, road geometry**, can only reject a start. It reads which line's road the vehicle takes away from the first stop.
- **Step 5, confirm**: the vehicle's progress along the route passes the line's 3rd stop within 25 min.

Example: a vehicle pulls away from `a2Metro` at 16:39, inside the 16:40 Sarı-Kırmızı's window.

- **It passes `boteOutbound` at 16:41.** The start confirms and the 16:40 is a tracked trip.
- **It drives into the garage at 16:44 and stays.** The start is taken back, and the 16:40 is a ghost bus.

The derivation runs these steps as the live side will ([55](55-tracked-buses-on-the-map.md)): a start stands from its leave-event and is taken back on evidence. The one difference is a start that never confirms and was never taken back. The live side keeps it, and the derivation declines it.

Rules and numbers: [part 4](../spec.md#4-derivation), Starts steps 4–5 and the lines under them, and Trips; [part 6](../spec.md#6-live-rules), A start, and a start taken back. Detail: [How is a start's line decided without upstream colors?](18-start-line-without-colors.md), [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md). Python versions are on the `research/progress-confirm` and `research/live-start-declined` branches, as a reference.

## Acceptance criteria

Step 4:

- [ ] It runs only where another line running that day passes within 150 m of this first stop. Gri Sabah and Gri Akşam count as one line.
- [ ] It takes the plain distance from each following observation to each running line's continuation sections: the sections the line drives away from this stop on. At `doguYurtlar` Sarı doesn't count and Kırmızı does. This is distance to the path, not the projection.
- [ ] The first fix within 80 m of exactly one line and over 150 m from every other decides. If that line isn't the candidate, the start is rejected. It never picks another line's departure.
- [ ] Scanning stops when the vehicle comes back within 200 m of the first stop.

Step 5:

- [ ] A start confirms when the vehicle's progress along the line's route passes the line's 3rd stop, within 25 min, and before the vehicle is in the garage or back within 200 m of the first stop.
- [ ] No fix is needed at the stop: with one fix before it and one after, the start confirms on the later fix.
- [ ] It follows a trip across a resume.

What the derivation stores:

- [ ] A start that step 4 rejects makes no trip, whenever the rejection comes.
- [ ] A start whose vehicle is in the garage, or back within 200 m of the first stop, before it confirms makes no trip.
- [ ] A departure whose start was taken back can be started again, by any vehicle.
- [ ] A start that never confirms, and was never taken back, is declined: no trip.
- [ ] A start that loses its listing before it confirms and never resumes isn't a trip, and its departure is a ghost bus.
- [ ] Tests on made-up records cover each of these, and a start at `doguYurtlar` inside a Lacivert window whose vehicle follows Kırmızı's road where the two part.
- [ ] Run over 2025-09-25..2026-09-13 of the imported record, it is compared with the research's last table: 6,393 starts, 6,392 tracked of 10,061 departures, and leave-event to confirm p50 1.6, p90 2.4 and max 12.5 min. Each difference is explained.
