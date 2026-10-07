# What does the map show on a holiday or a day with no known timetable?

Type: prototype
Status: resolved

## Question

On a holiday, and on a day an `unknown` temporary schedule covers, the map shows live data only: no ghost buses and no arrival estimates ([What shape should the schedule file have?](04-schedule-file-shape.md)). Today, 2026-09-25, is one: September 2026 runs on a timetable nobody has until 09-27.

- **There are no departures to match.** Without a timetable no start becomes a trip, and upstream colors aren't trusted ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)). So every listed vehicle outside the garage on campus is an unmatched vehicle, a dark "?" titled "Unknown Ring" ([What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md)). Is a map of "?" pins what riders should see, or may upstream's color name the line on these days only, as a guess? How wrong were the colors on holidays and `unknown` days in the logs?
- **How does the map say there are no estimates today?** Where does it say it, and does it name the holiday or say the timetable is unknown?
- **The stop sheet.** It has no departures to list. What does a stop show: nothing, the vehicles nearby, or a note?
- **The line finishing and starting.** On a normal day a finished line reads "first tomorrow 18:00". Does a holiday's eve or the day after show tomorrow's first departure?
- The last prototype is on branch `prototype/waiting-bus-after-departure` and can be extended.

## Answer

**Live buses only, and none of them named: every one is a dark "?".** This is round 2's variant A, "Grey and quiet", which is how the rules already stand. The prototype is on branch `prototype/no-timetable-day`. Its README and `checks/` are in [assets/no-timetable-day/](../assets/no-timetable-day/README.md).

- **Pins.** Every listed vehicle outside the garage on campus is an unmatched vehicle. Its pin has the prototype's look: a dark fill, a dotted ring and a pale "?". It is never drawn in Gri Ring's grey, so it can't be taken for a Gri bus. Buses in the garage or off campus aren't drawn.
  - Its sheet: "Unknown Ring", "Line unknown · Cumhuriyet Bayramı" (or "· timetable unavailable"), then "No timetable today, so no line and no arrival estimate."
- **No line from upstream's color, not even as a guess** (variant B). The colors were right on 389 of the 397 trips on these days in the logs. All 8 wrong ones were on 30 Aug, a Gri bus in Sarı-Kırmızı colors by day and Mor's at night. A wrong color shows a wrong line, and there is no timetable to catch it.
- **No line from the route either** (variant C). [How is a start's line decided without upstream colors?](18-start-line-without-colors.md) names a line from the timetable, and its geometry can only reject a start, never choose between lines. On a day with no departures, no bus departing a first stop makes a start. Naming lines here would take a new system used only on these days:
  - choosing between two lines starting at one stop (Sarı-Kırmızı or Gri at `a2Metro`, Kahverengi or Mor at `a1Kapisi`), which the timetable always separates;
  - taking the name back when a bus goes off route;
  - open trips without departures, or a Sarı-Kırmızı bus starting its Kırmızı section at `doguYurtlar` reads as Lacivert, as it did for 8 min on 24 Sep;
  - Gri Sabah against Gri Akşam.

  Riders would still see "?" for much of each trip: the route names Sarı-Kırmızı about 12 min after it departs and Gri about 20 min after (over half its trip). The user adds each temporary schedule as soon as its email arrives, which keeps these days few. The logged year had 21 holiday days and 26 days of `unknown` temporary schedules.
- **A banner on the map says what kind of day it is**. The find pill stays at the bottom of the map:
  - on a holiday, "**Cumhuriyet Bayramı** · no timetable today. Buses are shown live, without their line or arrival times.";
  - on an `unknown` day, "**Timetable unavailable** today. Buses are shown live, without their line or arrival times."
- **The stop sheet lists no buses.** It says "No timetable today, so no arrival times here." Then it gives when the timetable is back and each line's first departure at this stop, such as "Timetable back Mon 28 Sept: Sarı-Kırmızı Ring first 09:00 …". If no line stops there, it says so. With no later timetable entered, it stops after its first sentence.
- **On the eve**, a timetable day before a holiday or an `unknown` day, the stop sheet is [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md)'s with one change: a finished line reads only "Sarı-Kırmızı Ring finished for today". One line under the finished lines reads "No timetable tomorrow (Cumhuriyet Bayramı)", or "Timetable unavailable tomorrow", written once, not on every line. The day after is an ordinary timetable day.

### Why not the others

- **B "The color names the line"** named the 30 Aug Gri bus as Sarı-Kırmızı for 20 min each trip.
- **C "The route names the line"** needs line detection that nothing else in v1 needs, for a few days a year. It still leaves most Sarı-Kırmızı and Gri trips as "?" for their first 12–20 min.

### What the logs say

From `checks/` over the import's rows to 2026-09-13, plus `ring_history` and `ring_archive` from 09-14:

- `colors.py` → `out/colors.txt`: the upstream color against the line group the geometry shows. It named another group on 8 of 82 holiday trips and 0 of 315 `unknown`-day trips, against 102 of 6,082 on timetable days.
- `days.py` → `out/days.txt`: every listing, trip and off-route run on the five replayed days. Part 2 is how soon the route alone names a trip's group: Lacivert at once, Mor p50 3.4 min, Kahverengi 4.3, Sarı-Kırmızı 12.1, Gri 20.4.
- `replay.py` → the prototype's `src/replay.json` and `out/replay.txt`: B's and C's labels trip by trip.
