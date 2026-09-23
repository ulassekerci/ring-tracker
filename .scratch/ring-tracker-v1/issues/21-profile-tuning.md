# What window, trip minimum and range should the predictor's profile use?

Type: research
Status: open

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) learns a line's profile from past trips that departed within ±30 min, falls back to all of the line's trips in that semester status with fewer than 8, and leaves both numbers to the replay. Neither has been tuned. [Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md) and [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md) ran the replay with them as written.

- **Window and trip minimum.** Gri Sabah out of semester is the only line and status that fails a bar: ghost-bus arrival p90 5.5 min and position p90 2,076 m, and tracked arrival p90 beyond 10 min 4.36 min with the pace. 43 of its 59 trips fall back to all of its out-of-semester trips, and that profile runs 3–9 min longer than the trips it predicts. Which window and minimum pass it, and what do they do to every other line and status?
- **The range under the pace.** Ticket 06 shows a p10–p90 range with every estimate, and the map reads it out ("usually 2–3 min", "probably between A and B"). Ticket 20 stretches only the median. How should the range stretch with the pace? Report how often arrivals fall inside it, which should be about 80%, for tracked buses and ghost buses, per line, semester status and horizon.
- **Anchor.** Anchoring a tracked estimate at the latest fix instead of the latest stop passage lowered ticket 06's p90 by 0–5%. Does it still help with the pace?
- Choose on odd ISO weeks and judge on even ones, as tickets 11 and 20 did.
- Reuse ticket 20's replay. Findings: branch `research/own-vehicle-pace`, file `.scratch/ring-tracker-v1/research/own-vehicle-pace.md`, scripts in `.scratch/ring-tracker-v1/research/own-vehicle-pace/`, building on `research/same-day-adjustment`.
