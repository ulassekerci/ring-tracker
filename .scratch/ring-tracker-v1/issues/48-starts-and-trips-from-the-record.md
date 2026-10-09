# 48: Starts and trips from the record

Status: resolved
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

- [x] A new SQL file creates the trips table: service day, line, departure and status, and for a tracked trip `plate`, `started_at`, `finished_at` and how it ended.
- [x] A leave-event is a fix over 150 m from a line's first stop whose previous fix in the same listing was within 150 m of it. Across a blind spot, the previous fix is the last one in the vehicle's listing that the blind spot closed.
- [x] A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon. The live side uses the same code.
- [x] Step 1: the candidates are the lines with departures that service day whose first stop this is. A departure that already has a start isn't a candidate. No candidate: not a start.
- [x] Step 2: the candidates with a departure whose window holds the leave-event. None: not a start, with no fallback. More than one line: refused and flagged. When two departures of the one line hold it, the nearest departure time, and the earlier one on a tie.
- [x] Step 3: a vehicle with an open trip can't start another.
  - A trip is open until the vehicle comes back within 200 m of its own first stop, is in the garage, its listing ends, or 40 min pass.
  - A trip that resumes is open again, and the 40 min still count from its start.
  - A Lacivert start opens no such trip.
- [x] The vehicle that starts a departure drives it. Nothing reads upstream's `clr` or `key`.
- [x] A tracked trip stores the leave-event as `started_at`. It arrives at the first fix back within 200 m of its line's first stop.
- [x] It is lost when its listing closes, or the vehicle is in the garage, before it arrives. `finished_at` is then empty.
- [x] A lost trip resumes when the same vehicle is listed again within 15 min, on the route ahead and before arriving. The same trip continues, and ends as arrived or lost.
- [x] A departure no vehicle started is blind when the time from 8 min before the departure to the end of its window overlaps a blind spot, and a ghost bus otherwise.
- [x] A day with no timetable gets no trips. A trip's line is always the departure's line.
- [x] The command derives every day in the range and replaces those days' trips, in one transaction. It never touches observations, listings or blind spots.
- [x] Tests on made-up records cover each step, each way a trip ends, a resume, a blind departure, and a start across a blind spot.
- [x] Run over the imported range, its counts per line are reported next to the research's: 6,392 tracked of 10,061 departures over 2025-09-25..2026-09-13 with all five steps. Steps 4 and 5 are still missing here, so the difference is the starts they turn down.

## Comments

Built on 2026-10-09:

- **The command is `pnpm derive <first service day> [<last service day>]`**, which is `apps/backend/src/derivation/main.ts`. With one day it derives that day. It reads `DATABASE_URL`, and the README has it.
  - `deriveTrips` in `derive.ts` does the work, in one transaction that reads the record as one snapshot. `report.ts` makes what is printed.
  - **The rules are `Trips` in `apps/backend/src/trips/trips.ts`**, one for each service day. It is given a listing opening, a fix, a listing closing or a blind spot, one at a time in time order, and holds what the record says so far. It never looks ahead, so 55 can give it the same rows as they come.
  - `garage.ts` moved from `today/` to `trips/`, unchanged. `Today` and `Trips` both use it.
  - `apps/backend/src/record/service-day.ts` reads one service day's rows in time order. At one time a blind spot comes first, then a listing opening, a fix, and a listing closing.
- **`packages/db/481_trips.sql` is new.** `pnpm db:setup` applies it.
  - `service_day` is a date, `line` the line's id and `departure` the departure's time.
  - `status` is `tracked`, `ghost_bus` or `blind`. `ended` is `arrived` or `lost`.
  - A day has one row for each departure of a line. A tracked row must have `plate`, `started_at` and `ended`, the others none of them, and only an arrived trip has `finished_at`.
- **"Back within 200 m" counts once the vehicle has been over 200 m from the first stop.** The user should know this one. The ticket doesn't say so. Without it, a leave-event 160 m out followed by a fix 190 m out would be an arrival. The research does the same.
- **A trip its vehicle is still on when it starts another departure ends as lost.** The user should know this one. It happens after the 40 min, and after a Lacivert start. 55 says the same for the live side.
- **A trip its vehicle is still on when the service day ends is stored as lost.** The user should know this one.
- **A lost trip whose vehicle is listed again within 200 m of its first stop stays lost.** It had arrived by then, unseen, and "before arriving" rules a resume out. It gets no `finished_at`.
- **The garage is decided by the clock**: at each row's poll time, and at the day's end. The user should know this one.
  - A stay goes on while its vehicle is unlisted, as it does in the live `Garage`. So a trip lost by a closed listing can't resume once its vehicle's last fix has been in the garage for 2 min.
  - The research ended a stay at its listing's last row. Over the imported range the two give the same counts.
  - A trip lost to the garage doesn't resume.
- **Across a blind spot** is read from the record alone: the vehicle's last listing closed at a blind spot's `started_at`, which is how the logger closes them. The user should know this one.
  - The vehicle's next listing may open any time after. Upstream's first answer after a blind spot can be empty, and the vehicle then shows a few polls later. The window is what bounds the pairing: the first fix after has to be inside one.
  - A vehicle that is listed again with no blind spot between has no previous fix, as before.
- **A blind spot that is still open counts.** The user should know this one. It has no row until the first successful poll after it. So where the last successful poll is before the day's end, the day is derived with a blind spot from then to its end. Without it, a day derived while the logger is down would store ghost buses where it was blind.
- **Lacivert is named in the code by its id, `blue`**, in `trips.ts`. The user should know this one. It is the first line id outside `data/` and the tests. A renamed id in `lines.json` would drop the rule without a word.
- **Each service day is derived by itself, from 06:00.** The user should know this one.
  - A listing open at 06:00 is carried in, without its fixes from before. So a leave-event whose previous fix is before 06:00 is missed, and so is a start across a blind spot that began before 06:00.
  - No timetable has a departure near 06:00: the earliest is 08:30 and the latest 00:30.
- **It refuses a service day that hasn't ended**, and a range whose last day is before its first. The ticket asks for neither.
- **A refused leave-event**, one that two lines' windows hold, is printed under the table with its time, plate, first stop and the lines. None is in the imported range.
- **What it prints**, here over the imported range, from today's import into a throwaway Postgres in Docker:

  ```
  2025-09-25..2026-09-13: 316 service days with a timetable, 38 with none.
                     departures  tracked  arrived  lost  ghost bus  blind
  Sarı-Kırmızı Ring       5,352    3,854    3,695   159      1,498      0
  Kahverengi Ring           984      637      630     7        347      0
  Lacivert Ring             820      551      543     8        269      0
  Mor Ring                1,528      776      753    23        752      0
  Gri Ring Sabah            851      372      350    22        479      0
  Gri Ring Akşam            390      177      134    43        213      0
  all                     9,925    6,367    6,105   262      3,558      0
  ```

  - It takes 23 s. The record held 740,922 observations and 4,383 listings, the same before and after.
  - No departure is blind: the import writes no blind spots.
- **Five service days have no timetable here that the research counted.** The user should know this one.
  - They are 2025-09-25..28, before the first day of the 2025-2026 Fall semester, and Sunday 2026-01-18, between its last day and the first day of Semester Break 2026. They are out of semester with no temporary schedule, so the loader gives them no timetable. The research gave them the default one.
  - That is the 136 departures between 9,925 and the research's 10,061: two weekdays of 44 and three weekend days of 16.
  - With the default timetable on them, 43 of the 136 are tracked: 8, 11, 10 and 14 on the four days of September, and none on 2026-01-18, which has no observation.
  - Whether the four days of September should have a timetable is for the user. It would be a temporary schedule in `data/schedule.json`.
- **Next to the research**, with the default timetable on those five days, so that both count the same 10,061 departures. The research's numbers are `research/progress-confirm`'s, for the 3rd stop with Lacivert's take-back.

  | line | departures | tracked here, steps 1–3 | tracked in the research, all five steps | difference |
  |---|---|---|---|---|
  | Sarı-Kırmızı | 5,404 | 3,857 | 3,848 | 9 |
  | Kahverengi | 996 | 637 | 636 | 1 |
  | Lacivert | 830 | 556 | 556 | 0 |
  | Mor | 1,542 | 787 | 780 | 7 |
  | Gri Sabah | 884 | 386 | 386 | 0 |
  | Gri Akşam | 405 | 187 | 186 | 1 |
  | all | 10,061 | 6,410 | 6,392 | 18 |

  - **The 18 are the starts steps 4 and 5 turn down.** The research lists 23 of them. All 23 departures are tracked here, 22 of them by the very leave-event the research turns down.
  - **In the research 5 of the 23 departures are tracked all the same**, by another start, which leaves 18: 9 Sarı-Kırmızı of 10, 7 Mor of 8, 1 Kahverengi of 2, 1 Gri Akşam of 2 and no Lacivert of 1. It fits line by line.
    - Two by the same vehicle a minute or two later: Gri Akşam 2025-09-28 20:30 and Sarı-Kırmızı 2026-03-13 16:00.
    - One by the same vehicle earlier: Kahverengi 2026-06-29 20:00. Here too the 20:01 start drives it, and the 20:09 leave-event is no start, since the departure has one.
    - Two by another vehicle later: Lacivert 2026-06-10 18:00 and one Mor departure.
  - **What is wrong in the table until 49**:
    - The 18 are stored as tracked, 17 of them lost and one arrived.
    - Gri Akşam 2025-09-28 20:30 and Sarı-Kırmızı 2026-03-13 16:00 arrive 31 s and 88 s after their start. The vehicle came back to the first stop and departed again.
    - Lacivert 2026-06-10 18:00 is driven by 06 DN 6789, the Sarı-Kırmızı vehicle passing through, and not by 06 FZ 9974.
- **What was read from the legacy databases**: the three tables in full, once, by `pnpm legacy-import` into the throwaway Postgres. Nothing of them is in the repo.
- **Tests**: 428 in the whole suite. 50 are new, in `apps/backend/src/derivation/derive.test.ts`. They write made-up records to a test database, run `deriveTrips`, and read the trips table. Four run `pnpm derive` and read what it prints.
- **After the code review**:
  - Three faults were found and fixed, each with a test. A trip lost within 200 m of its first stop and resumed further on could never arrive. A start across a blind spot was missed when the vehicle's next listing opened after the blind spot's end. A blind spot that was still open wasn't counted.
  - `dayAfter` is now in `data/service-time.ts`, for `today/departures.ts` and the derivation.

On 2026-10-10 "A Lacivert start opens no such trip" was taken out of the start rule. It changed no departure in the imported range. See [49's comments](49-rejecting-and-confirming-a-start.md).
