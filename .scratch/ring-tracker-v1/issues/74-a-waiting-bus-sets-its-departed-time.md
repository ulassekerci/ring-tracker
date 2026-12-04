# 74: A waiting bus sets when it departs the stop

Status: resolved
Blocked by: 72

## What to build

A bus that waits at a stop longer than usual stops pulling its pin back. Since [Pins wait at stops](72-pins-wait-at-stops.md) a pin departs a stop by its departed time alone, and a fix inside the stop's 80 m is read as if the bus drove through at an even pace. A bus standing at the stop then counts as halfway through its usual wait. A bus reaches Jeoloji, 40 m before it, at 16:35:50, and a fix at 16:36:00 has it standing at the stop. Its pin departs about 16:36:05, the next fix at 16:36:15 still has it at the stop, and the pin goes back. From a fix like that it happens 60% of the time.

[Comparing ways to predict how long a bus waits at a stop](73-comparing-ways-to-predict-waits-at-stops.md) found the fix: ask how long buses that have already waited this long go on waiting.

- **A fix shows the bus waiting** when its speed (`sp`) is exactly 0 and it is inside a middle stop's 80 m along the line's path, before the departed mark, as the stop passage's marks are measured. Not straight-line: that picks the wrong stop on out-and-backs. A fix with no speed counts as not waiting.
  - Upstream's speeds are whole numbers, and a waiting bus says exactly 0. The backend reads only the position today, so it starts reading `sp` from `observations`.
- **Its departed time comes from past trips.** For a tracked bus whose latest fix shows it waiting at stop k:
  - Take when this bus reached stop k: its own reached stop passage, or the fix's time where it has none yet.
  - It has been there for the fix's time minus that.
  - Of the departure's profile trips, keep those whose 80 m at stop k took longer than that.
  - The departed time is the reached time plus the 70th percentile of how long those took. The pace doesn't stretch it, and the past trips aren't split by the bus's door count: that gains 0.3 m.
  - With fewer than 5 such trips, the pin departs 10 s past the fix: the departed time is when a pin that departs then is 40 m past the stop, at the speed of the stretch after, and never earlier than 72's.
- **The stops after move by the same amount**: each reached and departed time after stop k moves by the new departed time minus 72's. Ranges are built outward from their estimates, so they move with them, unchanged in width.
- **The rest is unchanged.** It applies to the latest fix only, the next fix decides afresh, and every other fix keeps 72's times.
  - A ghost bus that lost its tracking keeps the times of its last fix, this rule included. A ghost bus that never started has no fixes, so nothing changes for it.
  - The pin works as 72 built it. It needs nothing new: it gets later times.
  - Rows still show the reached time and its range, and still drop at the departed stop passage.
- **The nightly replay doesn't use it.** `trip_fixes` keeps no speeds, and the range factors are fitted without the rule. 72's factors still hold 80.0% and 79.9% of arrivals under it.

On held-out weeks the pin is off by 32 m on average instead of 42 m. It goes back more than 10 m at 21% of fixes instead of 33%, and from a waiting fix at 27% instead of 60%. It jumps forward more than 50 m about as often as 72's does: 15.9% of fixes instead of 15.4%.

Rules: [part 5](../spec.md#5-the-predictor) for the departed time of a waiting bus, and that the replay doesn't use it. [Part 7](../spec.md#7-the-two-responses-and-the-page) for what moves the stop times it sends. Both say all of this once it is built.

## Acceptance criteria

- [x] The backend reads each fix's speed. A tracked bus whose latest fix is at speed 0 inside a middle stop's 80 m, along the path and before the departed mark, gets that stop's departed time from the departure's profile trips that took longer than it has been there: its reached time plus their 70th percentile, or 10 s past the fix with fewer than 5 trips.
- [x] The reached and departed times of every stop after it move by the same amount, and their ranges with them.
- [x] A fix with no speed, a moving fix, and a fix at 0 outside a middle stop's 80 m keep 72's times.
- [x] A ghost bus that lost its tracking carries its last fix's times. The nightly replay and its factors are unchanged.
- [x] `pnpm dummy` has a bus that waits at a stop longer than its profile, with fixes at 0 there.
- [x] Part 5 and part 7 say all of this.
- [x] Checked in a phone-sized browser window against `pnpm dummy`: the pin of a bus that waits longer than usual stays at the stop between fixes, and the rows after it move later.
