# Ring Tracker

Tracks METU campus shuttles ("rings") from upstream's live positions, keeps their history, and shows where buses with dead trackers probably are.

## Language

### Service

**Line**:
A named shuttle service with its own timetable, e.g. Sarı-Kırmızı Ring or Mor Ring. "Ring" is the word riders use for a line. Only lines upstream lists are lines here: Turuncu and Turkuaz Ring run, but upstream never lists them. Before Kahverengi Ring's first departure at 18:20, EGO drives its route with its own buses; those trips are no departures of the line.
_Avoid_: ring (in code and specs), route

**Section**:
One colored part of a line's path, with its own ordered stops. Most lines have one section; Sarı-Kırmızı has two (Sarı Ring, Kırmızı Ring).
_Avoid_: leg, segment

**Stop**:
A place where a line picks up and drops off riders, on one side of the road, served only by buses driving on that side. Serving both directions of a road takes two stops, such as İsa Demiray and İsa Demiray Karşısı.
_Avoid_: station

**Out-and-back**:
A stretch where a line drives down a road, turns at its end and drives back up the same road, passing the same spots twice in opposite directions. Havacılık, the road down to Doğu Yurtları and Gri's run to A1 Kapısı are out-and-backs.
_Avoid_: turnaround, spur, leg

**Departure**:
A timetable entry: a line leaving its first stop at a set time. Every departure is driven; service never cancels one.
_Avoid_: slot, scheduled trip

**Trip**:
One vehicle driving one departure, from the line's first stop to its last.
_Avoid_: run, ring, tour

**Start**:
When a vehicle leaves a line's first stop to drive a departure. The map shows it at once. A start can be taken back: when the vehicle goes into the garage or back to the first stop instead, or turns out to be another line's bus passing through. The departure is then as if no vehicle had started it.
_Avoid_: pull-out, leave (for the moment), departure (that is the timetable entry)

**Positioning run**:
A vehicle driving out of the garage to park somewhere on campus, without serving a line. It is not a trip, even when it carries a line's color and ends on that line's route.
_Avoid_: deadhead, empty run

**Stop passage**:
When a trip reached and departed one stop on its line. A trip has one per stop in its line's order, so a stop the line visits twice gets two. Where two sections meet, their shared stop is one stop passage. At the first stop it has only a departed time: when the bus gets 40 m from the stop, straight-line.
_Avoid_: stop visit, stop event

**Headsign**:
Where a bus is heading from a stop, as riders are told. Only a stop that one section passes twice needs one, because its two stop passages go different ways: Gri's first goes to Doğu Yurtlar, its second to A2 Metro Çıkışı. A section's headsigns are listed in order, ending with its last stop.
_Avoid_: destination, direction, via

### Schedules

**Service day**:
The operating day a departure belongs to, running from 06:00 to 06:00 the next morning and named after the date it starts on. Mor Ring's Friday-night 00:30 departure belongs to Friday's service day, so it is a weekday departure.
_Avoid_: calendar date (when the service day is meant)

**Service time**:
A time placed on its service day, counted from 06:00, so 00:30 comes after 23:30. People still read and write it as HH:MM.
_Avoid_: time of day, clock time

**Default schedule**:
The term timetable of departures for every line. In semester it applies on any service day that no temporary schedule or holiday covers. Out of semester it applies only where a temporary schedule says it runs.
_Avoid_: term schedule, normal schedule

**Temporary schedule**:
A timetable that fully replaces the default schedule for a date range, e.g. summer school or a semester break. A line it doesn't list doesn't run. It can instead say that the default schedule runs over its range. When service ran on a timetable nobody has, the temporary schedule is marked unknown, and its days are treated like a holiday with no timetable. Out of semester, a service day that no temporary schedule or holiday covers is treated as if an unknown one covered it.
_Avoid_: special schedule

**Holiday**:
A service day of reduced service. Its timetable is announced by email, often just before the day, and can be different every time. Until it is entered, the holiday has no timetable and only live positions are trustworthy. An arife is part of its holiday, and may have its own timetable.
_Avoid_: day off, break

**Semester**:
A teaching term, Fall or Spring, with set start and end dates. Every service day is either in semester or out of semester, whichever timetable applies. Summer school and semester breaks are out of semester. Out of semester the campus is quieter and buses run faster.
_Avoid_: period, regime

### Vehicles

**Vehicle**:
A physical bus, identified by its license plate. A vehicle can serve different lines on the same day.
_Avoid_: ring, bus (in code and specs)

**Tracker**:
The GPS unit on a vehicle that reports its position to upstream.
_Avoid_: GPS, device

**Upstream**:
The university's live service that collects tracker positions and publishes the vehicles it currently lists. It decides from its own timetable when a vehicle is listed, and that timetable isn't always right. A vehicle's color is decided in upstream ahead of time: it appears with the listing, about 8 minutes before the departure, usually before the vehicle moves. The stops it reports come from its own stop detection, which isn't trusted.
_Avoid_: feed, live feed, API

**Listing**:
The period upstream shows a vehicle. Upstream opens a listing about 8 minutes before the departure it expects the vehicle to drive, usually while the vehicle is still in the garage, and closes it as the vehicle gets back to its line's first stop, or soon after its tracker stops reporting. A vehicle driving back-to-back trips stays listed between them. Upstream's own timetable decides when listings open, and it isn't always right.
_Avoid_: presence, session, sighting

**Assigned bus**:
The vehicle upstream expects to drive a departure, because its listing opened shortly before that departure, usually about 8 minutes before, sometimes only a minute or two. A listing assigns nothing if no departure is due then. It's only upstream's guess: an assigned bus that doesn't leave in time loses the departure, and a vehicle can drive a departure it wasn't assigned.
_Avoid_: claim, claimed vehicle

**Continuing bus**:
A vehicle expected to drive a departure because it is back from a trip and upstream still lists it. It is expected for the first departure after its return from the first stop it is nearest to, whatever the line. A vehicle still on its trip is no continuing bus: it is expected for nothing.
_Avoid_: due-back bus, returning bus, returning vehicle

**Expected vehicle**:
A vehicle expected to drive a departure before it leaves: its assigned bus or a continuing bus. One that shows it won't drive the departure, or that upstream unlists while it waits, loses it, and one that hasn't started it 3 min after the departure time loses it then. Until then it decides what the map says about the departure, and keeps the departure from being taken as a ghost bus.
_Avoid_: likely bus

**Unmatched vehicle**:
A listed vehicle that is neither driving a departure nor expected for one, such as a vehicle on a positioning run, on another service, or one that lost its departure. It gets no arrival estimate and belongs to no line. On a holiday with no timetable, or a day an unknown temporary schedule covers, every listed vehicle is one.
_Avoid_: unidentified trip, stray

**Ghost bus**:
A trip upstream never lists, usually because its vehicle's tracker is dead. Some departures are ghost buses every time: Mor Ring's 00:30 runs but upstream never lists it. Usually we can't tell which vehicle it is. Live, a departure no vehicle has started is taken as a ghost bus once its departure time has passed, unless a vehicle is expected to drive it: then it is due, for at most 3 min past the departure time. A later start makes it a tracked trip again. A tracked trip also shows as a ghost bus while its latest fix is over 60 s old or its listing is closed, until a new fix comes; nightly it stays a tracked trip, ended as arrived or lost, if it was well on its way.
_Avoid_: outage, dead bus, missing bus

### The record

**Fix**:
A single position reading a tracker produced, with its own time. Upstream serves the same fix over and over until the tracker produces a new one, so one fix is seen many times.
_Avoid_: ping, sample, position (when a fix is meant)

**Observation**:
Our record of one vehicle at one fix, in the fields upstream gave it. One per fix, not one per time upstream served that fix. Observations are never rewritten or removed. Trips and stop passages are derived from them, together with listings and blind spots.
_Avoid_: row, poll, ping, log entry

**Blind spot**:
A stretch of time the logs can't speak for, because no poll succeeded in it. Outside a blind spot the record is trusted to be complete: had a vehicle been listed, we would hold it. That holds from the new logger's first poll: the imported legacy range records no blind spots. A departure no vehicle started is itself blind when a blind spot falls between 8 min before it and the end of its window — unlike a ghost bus, it is no evidence that a tracker was dead.
_Avoid_: coverage, outage, downtime, gap (unqualified)

### Estimates

**Arrival estimate**:
When a vehicle, tracked or a ghost bus, is expected to reach a stop, given with a range. A departure that is not departed or due has no range. It is estimated from its departure time, and while it is due, as if the bus departed now.
_Avoid_: prediction
