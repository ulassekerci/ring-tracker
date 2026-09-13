# Ring Tracker

Tracks METU campus shuttles ("rings") from the university's live GPS feed, keeps their history, and shows where buses with dead trackers probably are.

## Language

### Service

**Line**:
A named shuttle service with its own timetable, e.g. Sarı-Kırmızı Ring or Mor Ring. "Ring" is the word riders use for a line.
_Avoid_: ring (in code and specs), route

**Section**:
One colored part of a line's path, with its own ordered stops. Most lines have one section; Sarı-Kırmızı has two (Sarı, Kırmızı).
_Avoid_: leg, segment

**Departure**:
A timetable entry: a line leaving its first stop at a set time. Every departure is driven; service never cancels one.
_Avoid_: slot, scheduled trip

**Trip**:
One vehicle driving one departure, from the line's first stop to its last.
_Avoid_: run, ring, tour

### Schedules

**Service day**:
The operating day a departure belongs to, running from 06:00 to 06:00 the next morning and named after the date it starts on. Mor Ring's Friday-night 00:30 departure belongs to Friday's service day, so it is a weekday departure.
_Avoid_: calendar date (when the service day is meant)

**Service time**:
A moment placed on its service day, counted from 06:00, so 00:30 comes after 23:30. People still read and write it as HH:MM.
_Avoid_: time of day, clock time

**Default schedule**:
The term timetable of departures for every line. It applies on any service day that no temporary schedule or holiday covers, including outside semesters.
_Avoid_: term schedule, normal schedule

**Temporary schedule**:
A timetable that fully replaces the default schedule for a date range, e.g. summer school or a semester break. A line it doesn't list doesn't run. When service ran on a timetable nobody has, the temporary schedule is marked unknown, and its days are treated like holidays.
_Avoid_: special schedule

**Holiday**:
A service day of reduced service, announced by email and different every time. An arife counts as a whole holiday. On a holiday only live positions are trustworthy.
_Avoid_: day off, break

### Vehicles

**Vehicle**:
A physical bus, identified by its license plate. A vehicle can serve different lines on the same day.
_Avoid_: ring, bus (in code and specs)

**Tracker**:
The GPS unit on a vehicle that reports its position to the university's live feed.
_Avoid_: GPS, device

**Ghost bus**:
A trip that never shows up in the live feed, usually because its vehicle's tracker is dead. Some departures are ghost buses every time: Mor Ring's 00:30 runs but the feed never lists it. Usually we can't tell which vehicle it is.
_Avoid_: outage, dead bus, missing bus
