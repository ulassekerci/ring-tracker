# 38: `data/` loader and `pnpm check-data`

Status: resolved
Blocked by: 37

## What to build

The code that reads `data/` and answers, for any service day: which timetable it has, its departures in service time, each departure's window, and each line's first and 3rd stop.

- **`pnpm check-data`** runs that code by itself. The backend will run the same code when it starts.
- **Three additions to `data/`** that the spec leaves for this moment: the headsigns, a `default: true` entry and the readme.

The loader's last check, stops placed in order along a path, comes with [39](39-stops-on-paths-and-projection.md).

Rules and numbers: [part 2](../spec.md#2-data), and Editing `data/` in [part 9](../spec.md#9-timetable-edits-and-reminders). Detail: [What shape should the schedule file have?](04-schedule-file-shape.md), [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md), [How does the user change a timetable without disrupting service?](35-timetable-editing.md), [How is a start's line decided without upstream colors?](18-start-line-without-colors.md).

## Acceptance criteria

- [x] It loads `lines.json`, `stops.json`, `vehicles.json`, `semesters.json`, `schedule.json`, every section's path and the campus and garage polygons. A file it can't load fails with a message that names the file and what is wrong.
- [x] A service day runs from 06:00 to 06:00 Europe/Istanbul, is named after the date it starts on, and is a weekday or a weekend day by that date. Mor Ring's Friday-night 00:30 is a weekday departure of Friday's service day.
- [x] Departures are held in service time, so 00:30 comes after 23:50.
- [x] In semester: its holiday first, then a temporary schedule, then the default. Out of semester: its holiday first, then a temporary schedule, and with neither the day has no timetable. A day after the last semester in `semesters.json` is out of semester.
- [x] A `default: true` entry runs the default schedule over its range. A line missing from a block doesn't run on those days.
- [x] A day with no timetable has no departures, and says whether it is a holiday, with its name, or a day whose timetable is unavailable.
- [x] Each line's window is fixed in code, as in the spec's table. Its first stop and 3rd stop are read from `lines.json`.
- [x] Tests cover at least: 2026-10-07 (default weekdays), 2026-07-14 (Summer School 2026), 2026-07-15 (a holiday inside a temporary schedule), 2026-07-05 (unknown), 2026-01-18 (out of semester with no entry), 2026-06-25 (the new `default: true` entry) and a day after the last semester.
- [x] `pnpm check-data` passes on the files as committed.
- [x] It fails, naming the entry, on each of these:
  - temporary entries that overlap or aren't sorted by start;
  - a timetable where lines sharing a first stop have departure windows that overlap;
  - a headsign that isn't one of its section's stops;
  - a stop a section passes twice that would get the same headsign, or none, on both its stop passages.
- [x] Windows are compared by service time, not by clock string: Mor Ring's 23:50 and 00:30 are 40 min apart, and Kahverengi's 20:00 against Mor's 20:30 passes.
- [x] `lines.json` has `headsigns` on the two Gri sections: `doguYurtlar`, then `a2Metro`.
- [x] `schedule.json` has a `default: true` entry for 2026-06-20..06-30, in its place by start date.
- [x] `data/README.md` says what each file holds, its fields and how to change it, written for people.
  - It carries the rules for entering a timetable.
  - It says that the garage polygon must not grow toward the road by `garajlar` and `kolej` ([part 6](../spec.md#6-live-rules), Unmatched vehicles).
  - It ends with the steps: run the check, commit to `main`, push.
- [x] One line in `CLAUDE.md` points to the readme.

## Comments

- **The loader is `apps/backend/src/data/`.** `loadData()` gives the lines, the stops, the vehicles, the two polygons and `serviceDay(date)`. `loadData` takes another directory, which the tests use.
- **Service time is a class, `ServiceTime`**: the seconds from a service day's 06:00, and nothing else. 09:00 is 10800, 23:50 is 64200 and 00:30 is 66600.
  - **It doesn't know which service day it is on.** A time that does is a luxon `DateTime`. `ServiceTime.fromLuxon()` reads one, `serviceDayOf()` names its service day, and `toLuxon(day)` gives one back: Friday's 00:30 is Saturday 00:30 on the calendar.
  - It is made with `new ServiceTime(seconds)`, `now()`, `fromLuxon()` or `fromFormat(text, 'HH:mm')`, and gives `seconds`, `diff()`, `plus()`, `minus()`, `toHuman()` and `toJSON()`. Two of them compare with `<` and `>`.
  - It is held to the millisecond. A line's window is in seconds.
  - A departure's time and both ends of its window are each one. A timetable's departures are built once, when `data/` loads, and every service day on that timetable gets the same ones.
  - **The shape is the user's**, from a prototype of their own. Four things differ from it:
    - 06:00 is Istanbul's, whatever zone the `DateTime` is in;
    - it keeps milliseconds, where the prototype kept whole seconds;
    - `diff()` keeps its sign, as luxon's does;
    - whether a day is a weekend is asked of the service day, `isWeekend(day)`, since the seconds can't tell.
- **A day with no timetable says `holiday`, with its name, or `unavailable`.** A day an `unknown` entry covers and an out-of-semester day with no entry both read `unavailable`. The 09:00 check ([62](62-the-ntfy-messages.md)) needs to tell them apart, and nothing does yet.
- **Headsigns are loaded as one per stop of the section**, set only at a stop the section passes twice.
  - A section's last stop doesn't count as a second pass. Kahverengi, Lacivert and Mor start and end at the same stop and need no headsigns.
  - The check also rejects headsigns that don't end with the section's last stop, or aren't in the order the section reaches them. With that, a stop passage can't be left with no headsign unless the section has none at all.
- **Windows that only touch count as overlapping.** Kahverengi 20:17 against Mor 20:30 fails, and 20:16 passes.
- **The check rejects more than the spec lists**, each naming where it is:
  - a missing file, a file that isn't JSON, and a field that is missing or of the wrong kind;
  - a section stop `stops.json` doesn't have, two lines with one id, a line with no window in the code, a section that doesn't start where the one before it ends, and a line with under 3 stops;
  - a block that names a line `lines.json` doesn't have, a time that isn't HH:MM, a date that isn't a real YYYY-MM-DD, an entry that ends before it starts, a departure listed twice on one line, and a temporary entry that is not exactly one of the three kinds;
  - a path that isn't one `LineString`, a polygon file that isn't a `Polygon`, and a point that isn't `[longitude, latitude]`. A point with a third number, an altitude, is rejected too.
- **It stops at the first thing wrong.** A file with two mistakes takes two runs.
- **`pnpm check-data` takes a directory after it**, and loads that instead of `data/`. Only its test uses this, on a copy of `data/` with one entry changed.
- **The `default: true` entry is named "June 2026"**, after "July 2026" and "September 2026". The name is the builder's.
- **The root `README.md` got two lines**: the command in its table, and a pointer to `data/README.md`.
- **Tests**: 79, in `apps/backend/src/data/`. The rejections run on a copy of `data/` in a temporary folder with one thing changed, and `pnpm check-data` is run as its own process.
  - The 11 tests of `packages/db` didn't run on this machine: its `.env` has no `DATABASE_URL`, and it has no Postgres. They failed the same way before this ticket.

