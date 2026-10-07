# 46: A day with no timetable

Status: ready-for-agent
Blocked by: 45

## What to build

On a holiday, or a day whose timetable is unavailable, the map says so and shows live buses only.

- **A banner on the map** names the holiday or says that the timetable is unavailable.
- **Every pin is an unmatched vehicle's**, and its sheet says why it has no line.
- **A stop sheet lists no buses.** It says when the timetable is back and each line's first departure at that stop.
- **On the eve**, a finished line doesn't name a first departure for tomorrow, and one line says that tomorrow has no timetable.

Rules and numbers: [part 6](../spec.md#6-live-rules), A day with no timetable; [part 7](../spec.md#7-the-two-responses-and-the-page), the day in the live response, A day with no timetable, and the upstream banner in Losing contact. Detail: [What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md). The look is on branch `prototype/no-timetable-day`.

## Acceptance criteria

The response:

- [ ] A day with no timetable has no departures. Every listed vehicle outside the garage and inside the campus polygon is an unmatched vehicle.
- [ ] The response carries the day only when today or tomorrow has no timetable.
- [ ] For today: the holiday's name or that the timetable is unavailable. When a later day with a timetable is entered, also the date the timetable is back and each line's first departure that day.
- [ ] For tomorrow: the same kind and name.
- [ ] Before a day with no timetable, a finished line's next first departure is left out.
- [ ] The live side never drops or changes a timetable by what the buses do.

The page:

- [ ] On a holiday the banner reads "**Cumhuriyet Bayramı** · no timetable today. Buses are shown live, without their line or arrival times."
- [ ] Otherwise it reads "**Timetable unavailable** today. Buses are shown live, without their line or arrival times."
- [ ] The stop finder stays at the bottom of the map.
- [ ] A pin's sheet reads "Unknown Ring", "Line unknown · Cumhuriyet Bayramı" or "Line unknown · timetable unavailable", then "No timetable today, so no line and no arrival estimate."
- [ ] A stop sheet reads "No timetable today, so no arrival times here.", then when the timetable is back and each line's first departure at this stop, such as "Timetable back Mon 28 Sept: Sarı-Kırmızı Ring first 09:00 …". If no line stops there, it says so.
- [ ] With no later timetable entered, the stop sheet stops after its first sentence.
- [ ] On the eve, a finished line reads only "Sarı-Kırmızı Ring finished for today". One line under the finished lines reads "No timetable tomorrow (Cumhuriyet Bayramı)" or "Timetable unavailable tomorrow".
- [ ] While upstream can't be reached, the banner under the day's banner reads only "Live positions unavailable right now."
- [ ] Tests set the clock to: 2026-10-28 (Cumhuriyet Bayramı), 2026-10-27 (its eve), 2026-09-20 (timetable unavailable, back Mon 28 Sept) and a day after the last semester, with no later timetable.
- [ ] Checked in a phone-sized browser window on a holiday and on a day whose timetable is unavailable.
