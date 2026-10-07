# 38: `data/` loader and `pnpm check-data`

Status: ready-for-agent
Blocked by: 37

## What to build

The code that reads `data/` and answers, for any service day: which timetable it has, its departures in service time, each departure's window, and each line's first and 3rd stop.

- **`pnpm check-data`** runs that code by itself. The backend will run the same code when it starts.
- **Three additions to `data/`** that the spec leaves for this moment: the headsigns, a `default: true` entry and the readme.

The loader's last check, stops placed in order along a path, comes with [39](39-stops-on-paths-and-projection.md).

Rules and numbers: [part 2](../spec.md#2-data), and Editing `data/` in [part 9](../spec.md#9-timetable-edits-and-reminders). Detail: [What shape should the schedule file have?](04-schedule-file-shape.md), [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md), [How does the user change a timetable without disrupting service?](35-timetable-editing.md), [How is a start's line decided without upstream colors?](18-start-line-without-colors.md).

## Acceptance criteria

- [ ] It loads `lines.json`, `stops.json`, `vehicles.json`, `semesters.json`, `schedule.json`, every section's path and the campus and garage polygons. A file it can't load fails with a message that names the file and what is wrong.
- [ ] A service day runs from 06:00 to 06:00 Europe/Istanbul, is named after the date it starts on, and is a weekday or a weekend day by that date. Mor Ring's Friday-night 00:30 is a weekday departure of Friday's service day.
- [ ] Departures are held in service time, so 00:30 comes after 23:50.
- [ ] In semester: its holiday first, then a temporary schedule, then the default. Out of semester: its holiday first, then a temporary schedule, and with neither the day has no timetable. A day after the last semester in `semesters.json` is out of semester.
- [ ] A `default: true` entry runs the default schedule over its range. A line missing from a block doesn't run on those days.
- [ ] A day with no timetable has no departures, and says whether it is a holiday, with its name, or a day whose timetable is unavailable.
- [ ] Each line's window is fixed in code, as in the spec's table. Its first stop and 3rd stop are read from `lines.json`.
- [ ] Tests cover at least: 2026-10-07 (default weekdays), 2026-07-14 (Summer School 2026), 2026-07-15 (a holiday inside a temporary schedule), 2026-07-05 (unknown), 2026-01-18 (out of semester with no entry), 2026-06-25 (the new `default: true` entry) and a day after the last semester.
- [ ] `pnpm check-data` passes on the files as committed.
- [ ] It fails, naming the entry, on each of these:
  - temporary entries that overlap or aren't sorted by start;
  - a timetable where lines sharing a first stop have departure windows that overlap;
  - a headsign that isn't one of its section's stops;
  - a stop a section passes twice that would get the same headsign, or none, on both its stop passages.
- [ ] Windows are compared by service time, not by clock string: Mor Ring's 23:50 and 00:30 are 40 min apart, and Kahverengi's 20:00 against Mor's 20:30 passes.
- [ ] `lines.json` has `headsigns` on the two Gri sections: `doguYurtlar`, then `a2Metro`.
- [ ] `schedule.json` has a `default: true` entry for 2026-06-20..06-30, in its place by start date.
- [ ] `data/README.md` says what each file holds, its fields and how to change it, written for people.
  - It carries the rules for entering a timetable.
  - It says that the garage polygon must not grow toward the road by `garajlar` and `kolej` ([part 6](../spec.md#6-live-rules), Unmatched vehicles).
  - It ends with the steps: run the check, commit to `main`, push.
- [ ] One line in `CLAUDE.md` points to the readme.
