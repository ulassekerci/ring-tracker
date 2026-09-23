# Does a tracked bus's own pace improve its arrival estimates?

Type: research
Status: open

## Question

[Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md) found that a trip's pace follows its vehicle, not the day. Other vehicles' trips that service day correlate with a trip's pace at 0.10 at most on its own line. The same vehicle's other trips within 2 h correlate at 0.37–0.56. Scaling the profile by the vehicle's own earlier trips that day cut arrival p90 by 13% on test weeks (3.4 → 2.9 min, on 78% of trips): 19% on Lacivert, 15% on Sarı-Kırmızı. A ghost bus can't use that, but a tracked bus's vehicle is known.

Does scaling a tracked bus's profile by its own pace improve the arrival estimates of [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) enough to go into v1?

- **Baseline**: ticket 06's predictor for tracked trips and its bar: arrival p90 ≤ 2 min up to 10 min ahead, ≤ 4 min beyond, and otherwise stops left. Report per line and semester status, and by how far ahead the stop is.
- **Signals**: the vehicle's earlier trips that service day, and its pace so far on this trip. Try a few windows, fades and shrinkages, chosen on odd ISO weeks and judged on even ones, as ticket 11 did.
- **Earlier days**: Sarı-Kırmızı trips by the same vehicle 1–7 days apart correlate at 0.46. Other lines are at 0.09–0.18. Does the vehicle's pace on earlier days add anything, and on which lines?
- **Adopt only if** it cuts tracked-bus arrival p90 by at least 15% on the lines and horizons it applies to, or lets a line, semester status or horizon that fails ticket 06's bar pass without making another fail.
- **Where it applies**: how often a tracked bus has earlier trips by its own vehicle that service day, per line and semester status.
- Reuse ticket 11's trips, passages, baseline and sweep. Findings: branch `research/same-day-adjustment`, file `.scratch/ring-tracker-v1/research/same-day-adjustment.md`, scripts in `.scratch/ring-tracker-v1/research/same-day-adjustment/`.
