# 48: Starts and trips from the record

Status: ready-for-agent
Blocked by: 39, 41, 47

## What to build

A command, run by hand for a date range, that derives trips from the record: one row per departure, for each service day with a timetable. Each row says whether a vehicle drove the departure.

- **A start** is found at a leave-event, by the first three steps of the start rule: candidates, window, and the vehicle's open trip.
- **A tracked trip** runs until it arrives or is lost, and a lost trip can resume.
- **A departure no vehicle started** is a ghost bus, or blind where a blind spot covers it.

Steps 4 and 5 of the start rule come with [49](49-rejecting-and-confirming-a-start.md). Until then, every start the first three steps name is stored as tracked.

The live side will run the same rules ([55](55-tracked-buses-on-the-map.md)). So they take the record in time order, one row at a time, with no lookahead.

Rules and numbers: the leave-event at the top of the [spec](../spec.md); [part 4](../spec.md#4-derivation), In the garage, Starts steps 1–3, and Trips; [part 2](../spec.md#2-data), First stops and windows. Detail: [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md), [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md), [How is a start's line decided without upstream colors?](18-start-line-without-colors.md), [Can a geometrically undecided start open a sequencing trip?](19-undecided-start-sequencing.md). Python versions of these rules are on the `research/start-line-without-colors` and `research/undecided-start-sequencing` branches, as a reference.

## Acceptance criteria

- [ ] A new SQL file creates the trips table: service day, line, departure and status, and for a tracked trip `plate`, `started_at`, `finished_at` and how it ended.
- [ ] A leave-event is a fix over 150 m from a line's first stop whose previous fix in the same listing was within 150 m of it. Across a blind spot, the previous fix is the last one in the vehicle's listing that the blind spot closed.
- [ ] A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon. The live side uses the same code.
- [ ] Step 1: the candidates are the lines with departures that service day whose first stop this is. A departure that already has a start isn't a candidate. No candidate: not a start.
- [ ] Step 2: the candidates with a departure whose window holds the leave-event. None: not a start, with no fallback. More than one line: refused and flagged. When two departures of the one line hold it, the nearest departure time, and the earlier one on a tie.
- [ ] Step 3: a vehicle with an open trip can't start another.
  - A trip is open until the vehicle comes back within 200 m of its own first stop, is in the garage, its listing ends, or 40 min pass.
  - A trip that resumes is open again, and the 40 min still count from its start.
  - A Lacivert start opens no such trip.
- [ ] The vehicle that starts a departure drives it. Nothing reads upstream's `clr` or `key`.
- [ ] A tracked trip stores the leave-event as `started_at`. It arrives at the first fix back within 200 m of its line's first stop.
- [ ] It is lost when its listing closes, or the vehicle is in the garage, before it arrives. `finished_at` is then empty.
- [ ] A lost trip resumes when the same vehicle is listed again within 15 min, on the route ahead and before arriving. The same trip continues, and ends as arrived or lost.
- [ ] A departure no vehicle started is blind when the time from 8 min before the departure to the end of its window overlaps a blind spot, and a ghost bus otherwise.
- [ ] A day with no timetable gets no trips. A trip's line is always the departure's line.
- [ ] The command derives every day in the range and replaces those days' trips, in one transaction. It never touches observations, listings or blind spots.
- [ ] Tests on made-up records cover each step, each way a trip ends, a resume, a blind departure, and a start across a blind spot.
- [ ] Run over the imported range, its counts per line are reported next to the research's: 6,392 tracked of 10,061 departures over 2025-09-25..2026-09-13 with all five steps. Steps 4 and 5 are still missing here, so the difference is the starts they turn down.
