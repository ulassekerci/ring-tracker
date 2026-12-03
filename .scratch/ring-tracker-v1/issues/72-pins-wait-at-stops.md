# 72: Pins wait at stops

Status: resolved

## What to build

A pin waits at a stop for as long as buses usually do, instead of creeping on towards the next stop while its bus waits.

Today a pin's way has one point per stop: where the stop is reached, 40 m before it, at that stop's time. Between two such points it drives at a steady speed, so the time a bus waits at a stop is spread over the whole drive to the next one. A bus reaches A at 10:00:00, waits 30 s and reaches B at 10:01:30. Its pin leaves A at once and is 28% of the way to B at 10:00:25. A fix at 10:00:25 says "at A", and the pin goes back. Going back feels wrong; a pin that catches up forward feels fine.

- **The backend sends when each stop is departed too.** The profile already learns a median time at both marks of every stop but the last: reached (40 m before the stop) and departed (40 m after). It sends only the reached ones, and the first stop's departed one.
  - A departure's stop times gain a departed time at every stop but the first and last, made by the same formula as the reached times. A tracked bus's pace then stretches the time it waits at a stop as well as its driving.
  - They go wherever stop times go today: a tracked departure, a ghost bus that lost its tracking (those of its last fix), and a departure no vehicle has started, whatever its state.
  - Departed times have no range. Rows still show the reached time and its range.
- **The pin waits at the stop itself.** The page works this out from the times it gets:
  - It is 40 m before the stop at the reached time, driving at the speed of the stretch before.
  - It then waits at the stop, and leaves in time to be 40 m past it at the departed time, at the speed of the stretch after.
  - Where the two times leave no time to wait, it drives the 80 m at a steady speed from the reached time to the departed time. A stop reached at 10:00:00 and departed at 10:00:07, where each 40 m takes 5 s at those speeds, is driven through in 7 s.
  - Tracked and ghost pins alike. A pin never holds on for a fix: it goes by its times alone. A bus that departs a stop sends its next fix a while later, so a pin that held on until that fix would wait too long and then jump ahead.

Nothing else changes:

- The first stop's time is still when it is departed, so a ghost pin is still 40 m past it at its departure time.
- A pin still stays where its line's last stop is reached, 40 m before it.
- A stop's row still drops once a fix has the bus more than 40 m past the stop. A pin that leaves the stop by its times, before such a fix, can be past the stop while its row still reads "now", as it can today.

Rules: [part 5](../spec.md#5-the-predictor) for the departed times and [part 7](../spec.md#7-the-two-responses-and-the-page), "Pins glide, tracked and ghost alike", for the pin. Both say all of this once it is built.

## Acceptance criteria

- [x] Every departure that is sent stop times also gets a departed time at every stop but the first and last, made as its reached times are: a tracked bus's scaled by its pace.
- [x] A pin waits at a stop from where the reached time puts it to where the departed time does, at the speeds of the stretches before and after, and drives the 80 m steadily through a stop where those leave no time to wait. Tracked and ghost alike, it never holds on for a fix.
- [x] The first stop, the last stop and when a row drops work as before.
- [x] `pnpm dummy` sends departed times from its own profile, its buses waiting at some stops and driving through others.
- [x] Part 5 and part 7 say all of this.
- [x] Checked in a phone-sized browser window against `pnpm dummy`, on a stop a bus waits at and one it drives through, with a tracked pin and a ghost pin.
