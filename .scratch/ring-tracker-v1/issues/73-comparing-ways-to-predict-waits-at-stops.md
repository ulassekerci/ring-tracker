# 73: Comparing ways to predict how long a bus waits at a stop

Type: research
Blocked by: 72

## Question

With [Pins wait at stops](72-pins-wait-at-stops.md), a pin leaves a stop by its departed time alone. A bus that waits longer than usual still pulls its pin back. A bus reaches Jeoloji, 40 m before it, at 16:35:50, and its departed time says 16:36:10, so its pin leaves the stop at about 16:36:05. The bus really departs at 16:37:00. A fix at 16:36:30 still has it on the stop, and the pin goes back.

Compare ways to predict how long a bus waits at a stop, measured against the record, and look for better ones along the way. Should a fix that shows the bus waiting change when it is expected to depart, and the stops after? Or is ticket 72 alone enough?

- **Upstream gives each fix a speed.** The `observations` table holds it as `sp`, which can be null, and the backend reads only the position today. A fix at speed 0 near a stop might say the bus is waiting there. Check how far that holds: whether a waiting bus's fixes say exactly 0, and how often a fix has no speed.
- **Build a replay over the record.** Place each version's pin from a trip's fix, at the time of its next fix, and set it against that fix: how far off it is, how often it goes back more than 10 m and how often it jumps forward more than 50 m, at a stop and over all fixes. For a bus waiting at a stop, also how far its expected departure is from when it really departed.
- **Versions, simplest first:**
  - today's pin, before ticket 72;
  - ticket 72 alone, changing nothing on a fix that shows the bus waiting;
  - a fix that shows the bus waiting keeps the bus at the stop 10 s past the fix;
  - a fix that shows the bus waiting sets the departed time from past trips at that stop: of those whose 80 m took longer than this bus has been there so far, the median, with a fallback where too few trips are left;
  - any better idea the record suggests while these are measured.
  - Also a pin that holds on at the stop until a fix has the bus past it, to check the reason ticket 72 gives against that.
- **What a winning version must also settle:**
  - When a stop's departed time moves, the stops after it move with it: by how much, counted against the estimate that fix gives anyway. Every new fix of a waiting bus already moves its estimates later, since they count from the fix's time.
  - Whether the ranges of those stops move with them.
  - Whether the nightly replay, and so the fitted range factors, see it. `trip_fixes` keeps no speeds.
  - What "near a stop" is: along the line's path, as the stop passage's marks are, or straight-line.
  - Which past trips count: the departure's profile, or all of its line's in the same semester status.
  - What a fix with no speed counts as.
- **Ghost buses** have no fixes, so this changes nothing for a ghost bus that never started. A ghost bus that lost its tracking keeps the estimates of its last fix, so it would carry whatever that fix did.
