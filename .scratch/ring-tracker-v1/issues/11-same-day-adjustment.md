# Do today's tracked trips improve ghost-bus estimates?

Type: research
Status: open
Blocked by: 17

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
