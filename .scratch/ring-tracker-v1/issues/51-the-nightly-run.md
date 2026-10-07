# 51: The nightly run by itself

Status: ready-for-agent
Blocked by: 49, 50

## What to build

The derivation runs every night without anyone starting it, and catches up on whatever changed.

- **At 06:05** a timer in the backend starts the nightly run as its own process.
- **It derives** the service day that just ended, and every past service day that was never derived or whose timetable has changed since.
- **It writes everything in one transaction**, with a row saying the run finished and when, then sends a Postgres notification.

Example: on 12 Oct the user enters a temporary schedule for 5–9 Oct. The next 06:05 run derives 12 Oct and derives 5–9 Oct again. No other day is touched.

The replay joins the same run with [52](52-the-profile-and-the-replay-as-a-ghost-bus.md).

Rules and numbers: [part 4](../spec.md#4-derivation), The nightly run; [part 8](../spec.md#8-processes-tables-and-deploys), the timers under The pieces. Detail: [What should the new logger store?](05-logger-storage.md), [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md), [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [ ] New SQL files create each service day's fingerprint and the finished-run rows.
- [ ] A timer in the backend starts the nightly run at 06:05, as its own process. The backend keeps answering phones meanwhile, and a crash in the run doesn't take it down.
- [ ] The timer fires at its hour only. A backend that is restarting at 06:05 skips that night's run, and a restart never starts one.
- [ ] The run derives the service day that just ended, and every past service day that was never derived or whose fingerprint no longer matches the files.
- [ ] A fingerprint is what the day was derived with: holiday, unknown, or that day's departure list.
- [ ] A late edit to a temporary schedule, a holiday or the semester dates is picked up by the next run, for the days it changes only.
- [ ] A changed path, stop, polygon or rule changes no fingerprint, so past days stay as they were derived.
- [ ] Run by hand for a date range, it derives every day in the range whatever its fingerprint.
- [ ] One transaction holds the trips and stop passages of the days it derived, replacing what was there, each day's fingerprint, and the row saying the run finished and when.
- [ ] A run that is cut off or crashes writes nothing. The next run makes up its days.
- [ ] It sends a Postgres notification when it finishes.
- [ ] It never touches observations, listings or blind spots, and nothing derived is written during the day.
- [ ] Tests cover: a first run over empty tables, a run after a failed night, each kind of timetable edit, and a run cut off mid-way.
- [ ] Run by hand over all of the imported record, it finishes, and how long it took is reported.
