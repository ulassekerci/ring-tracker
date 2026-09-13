# How do the legacy logs get into the new schema?

Type: grilling
Status: open
Blocked by: 05

## Question

How is the legacy year of data brought into the new logger's schema so the predictor can learn from it?

- Re-derive trips from raw rows, or keep legacy `trip_id`s? Legacy trip boundaries are unreliable: a garage fragment starts 8 minutes before each departure, and some trips stay open while the bus idles.
- Assign each legacy trip's line from route geometry and schedule rather than the logged upstream color? The color was wrong on summer weekends.
- Include `ring_archive` or not, and with what flag?
- How are rows without `fix_ts` (everything before 2026-08-03) marked?
- A one-off script, or something that can be re-run while the legacy logger keeps running?

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **Days with no known timetable.** The logged year includes holidays and 2026-07-01 to 07-12, an `unknown` temporary schedule. How are trips on those days imported when there's no departure to match them to?
- **The semester break.** Logged days in Semester Break 2026 (02-08 to 02-15, after the logger downtime) match against that temporary schedule, not the default.
- **Changed schedule data.** Past dates resolve through `data/schedule.json`. If an entry is added or corrected later, can the import be re-run over those dates?
