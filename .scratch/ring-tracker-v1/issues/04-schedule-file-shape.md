# What shape should the schedule file have?

Type: grilling
Status: resolved

## Question

It's settled that the schedule file is a default schedule plus an array of temporary schedules. What exactly goes in it?

- Are lines, sections, stops and stop minutes part of the schedule file, or kept separately? Should the `lines.json` shape be reused?
- How are weekday-only and weekend-only lines expressed?
- How are holidays listed, including half-day arife afternoons and bridge days, and who updates them when the reduced-service email arrives?
- How does a temporary schedule refer to lines? The summer file uses line names and `09.00`-style times.
- Does a temporary schedule need weekday or weekend rules per line? The summer file has none, but summer weekends ran only the gray lines.
- How is a date with no service at all expressed?
- Does Mor Ring's 00:30 departure really run? It was logged on only 1 of 193 nights (see [How common are ghost buses, and are they whole days or scattered trips?](02-ghost-bus-frequency.md)). If not, the default schedule is wrong, or "departures are never cancelled" has an exception.
- Was there service on 2026-07-06 to 07-12 (a clean blank in the logs), and during 2026-01-18 to 02-07, which has no rows? The answer decides whether those dates count as no-service days when replaying last year.
- What ran between the spring semester and summer school? The logs show unscheduled service on 2026-07-01 to 07-14: hourly Sarı-Kırmızı, and gray on temporary times before the 07-13 start (see [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md)). Does a stopgap schedule like that happen at every break, and does the file need to express it?
- Was the 17:05 Sarı-Kırmızı departure 17:00 in winter? 16 trips left around 17:00 between Nov 2025 and Jan 2026. If so, the default schedule has changed, or has a seasonal variant.

## Answer

Route data and the schedule live in separate files under `data/`, which moves into its own package when the pnpm monorepo is set up.

- **`data/lines.json` (route data)**:
  - Each line has an `id`, a `name` and `sections`. Each section has a `name`, `color`, `geojson` file and an ordered list of stop ids.
  - There are no departures, weekend flags or stop minutes. The minutes were the user's guesses, not measurements, so stop timing has to come from the logs.
  - Kahverengi's id is `brown`.
  - `stops.json`, `vehicles.json`, `semesters.json` and `geojson/` (with the campus and garage polygons) are copied next to it, so `data/` is self-contained.
- **`data/schedule.json`** has three parts:
  - **`default`**:
    - `weekdays` and `weekends` blocks, each mapping a line id to its HH:MM departures. A line missing from a block doesn't run on those days.
    - There is a single default. It becomes a list of dated versions only if METU ever changes the term timetable.
  - **`temporary`**:
    - Entries of `{ name, start, end, weekdays, weekends }`, sorted by start and never overlapping. An entry fully replaces the default.
    - `{ name, start, end, unknown: true }` marks service that ran on a timetable nobody has. Those days get holiday handling: live positions only, no ghost buses or estimates, and the replay skips them. Use it for past gaps, and for a future break when no email arrives.
    - `{ name, start, end, default: true }` says the default schedule runs over the range. Out of semester it is the only way the default applies ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)).
    - A date with no service would be an empty temporary schedule. There has never been one: service always runs, and gaps in the logs are logger or upstream failures.
  - **`holidays`**:
    - Entries of `{ name, start, end }`, sorted by start and never overlapping. One with no timetable entered is live positions only.
    - Once a holiday's email arrives, its entry gets `departures`: one block mapping a line id to its HH:MM departures, which runs on every day of the entry.
    - An arife is folded into its bayram's entry until the two have different timetables. Then the entry is split.
    - The user updates the list by hand, for example when a holiday is extended.
- **Precedence**: a service day's timetable comes from its holiday first, then a temporary schedule, then the default. Out of semester the default doesn't apply by itself: a day with no holiday and no temporary schedule is treated as `unknown`. All dates are service days, and both `start` and `end` are included.
- **Times**:
  - Files and UI use HH:MM. Code uses service time, counted from 06:00.
  - Mor Ring's Friday 00:30 departure is a weekday departure.
- **Entries so far**:
  - **Semester Break 2026** (2026-01-19 to 02-15): the announcement said 02-13, but the logs show the break timetable ran through that weekend. 01-17 is Fall's last day, on the default. 01-18 has no entry, so it is treated as `unknown`. Neither has logs.
  - **Summer Break 2026** (07-01 to 07-12): `unknown`.
  - **Summer School 2026** (07-13 to 09-13): as announced.
  - **Holidays**: from Cumhuriyet Bayramı 2025 (the logs start on 2025-09-25) through 2027.
- **Doubts settled**:
  - Mor Ring's 00:30 runs every weekday night, but upstream trip detection never lists it, so it is a ghost bus every time. The file doesn't flag it; see the note on [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md).
  - The semester break's gray 09:30 departure is real, so "6 adet" in the announcement is a typo.
  - The summer file's Gri Ring Gündüz and Gece are Gri Ring Sabah and Akşam.
  - Lacivert Ring's departures (18:00 to 20:00, every 30 minutes) are current.
  - Sarı-Kırmızı keeps 17:05 until [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md) is investigated.

## Comments

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **Sarı-Kırmızı keeps 17:05.** It never moved to 17:00 in winter: the ~17:00 starts were a temporary extra service. No 17:00 and no temporary schedule are needed.
