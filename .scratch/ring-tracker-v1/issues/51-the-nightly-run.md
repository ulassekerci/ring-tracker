# 51: The nightly run by itself

Status: resolved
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

- [x] New SQL files create each service day's fingerprint and the finished-run rows.
- [x] A timer in the backend starts the nightly run at 06:05, as its own process. The backend keeps answering phones meanwhile, and a crash in the run doesn't take it down.
- [x] The timer fires at its hour only. A backend that is restarting at 06:05 skips that night's run, and a restart never starts one.
- [x] The run derives the service day that just ended, and every past service day that was never derived or whose fingerprint no longer matches the files.
- [x] A fingerprint is what the day was derived with: holiday, unknown, or that day's departure list.
- [x] A late edit to a temporary schedule, a holiday or the semester dates is picked up by the next run, for the days it changes only.
- [x] A changed path, stop, polygon or rule changes no fingerprint, so past days stay as they were derived.
- [x] Run by hand for a date range, it derives every day in the range whatever its fingerprint.
- [x] One transaction holds the trips and stop passages of the days it derived, replacing what was there, each day's fingerprint, and the row saying the run finished and when.
- [x] A run that is cut off or crashes writes nothing. The next run makes up its days.
- [x] It sends a Postgres notification when it finishes.
- [x] It never touches observations, listings or blind spots, and nothing derived is written during the day.
- [x] Tests cover: a first run over empty tables, a run after a failed night, each kind of timetable edit, and a run cut off mid-way.
- [x] Run by hand over all of the imported record, it finishes, and how long it took is reported.

## Comments

Built on 2026-10-10:

- **The run is `nightlyRun` in `apps/backend/src/nightly-run/nightly-run.ts`.** It chooses its days, derives each with the derivation of 48 to 50, and writes everything in one transaction.
  - `deriveServiceDay` in `derivation/derive.ts` is that derivation for one day. `deriveTrips`, which took a range, is gone.
  - `fingerprint.ts` makes a day's fingerprint from what the files say of the day.
- **The command is `pnpm nightly-run [<first service day> [<last service day>]]`, and `pnpm derive` is gone.** The user should know this one.
  - With no day it is the run the backend's timer starts. With one day it derives that day by hand, with two every day from the first to the last.
  - Part 8 says a run by hand is the same command, so there is one. The README has it.
- **Two tables**, in `packages/db/511_service_day_fingerprints.sql` and `512_nightly_runs.sql`.
  - `service_day_fingerprints`: `service_day`, the key, and `fingerprint`, a text.
  - `nightly_runs`: `id` and `finished_at`. A run adds one row. The time is the run's own clock, read after the last day is derived.
- **A fingerprint is a text**: `holiday`, `unknown`, `no departures`, or the day's departure list as `blue 18:00; purple 23:50 00:30; yellow-red 09:00 09:20`. The user should know this one.
  - The lines come in the order of their ids and each line's times in the order they depart, so the order inside the files changes nothing.
  - `unknown` is a day an `unknown` entry covers, and a day out of semester with no entry.
  - `no departures` is a day with a timetable that has none that day, such as a temporary schedule with an empty weekend. The ticket names three kinds, and this is the fourth.
  - A window isn't in it. The departure list gives every window, by a rule, and a changed rule changes no fingerprint.
  - A holiday's name isn't in it either, so a renamed holiday derives nothing again.
- **Which days a run derives.** The user should know this one.
  - The service day that just ended, always. It is derived again even if a run by hand already derived it.
  - Every past day of the record with no fingerprint row, or with one that no longer matches the files. The record's days start at the day of its first row: the earliest observation, listing or blind spot.
  - The spec gives "every past service day" no first day. A day from before the record has nothing to derive from, so the run doesn't go back further.
  - A day from before the record that was derived by hand has a fingerprint, and is derived again when it no longer matches. The days between it and the record are left alone.
  - With nothing in the record and no fingerprints, a run derives the day that just ended alone.
- **By hand for a range** it derives exactly those days, whatever their fingerprints, and writes their fingerprints, a finished-run row and the notification, as cutover step 6 needs.
  - It refuses a day that hasn't ended, and a range that ends before it starts, as `pnpm derive` did.
  - So a run by hand between 06:05 and 09:00 leaves a finished-run row that says nothing of whether the night's own run finished. The 09:00 check will read these rows. The user should know this one.
- **One transaction**, repeatable read, as before. A day's trips are deleted and written again, its stop passages with them, its fingerprint is written over, and the finished-run row comes last.
  - **Two runs at once**: one finishes, and the other fails with a serialization error and writes nothing. Tried on the imported record, with two runs by hand over the same three months. Nothing guards against it, as part 8 says.
- **The notification** is sent in the transaction, on `read_now`, the logger's channel, and carries nothing. Postgres sends it at the commit. A run that fails sends none.
- **The timer is `everyDayAt` in `apps/backend/src/daily-timer.ts`**, and `main.ts` sets it for 06:05 on campus.
  - It doesn't fire when it is made. A backend that starts at 06:05:01 starts no run that day.
  - **It fires up to 60 s late, and skips the day past that.** The user should know this one. A timer can go off late on a busy machine, and far too late on one that slept. The spec says "at its hour only" and gives no number.
  - One that goes off early waits for its time.
- **The run is its own process**: `inOwnProcess` in `apps/backend/src/own-process.ts` starts `node apps/backend/src/nightly-run/main.ts` with the backend's environment. What the run prints goes where the backend's own output goes.
  - The backend prints `backend: starting the nightly run`, then `backend: the nightly run finished` or `backend: the nightly run failed: it exited with code 1`.
  - A run that crashes, is killed, or can't be started gives the backend a line to print and nothing else.
- **What it prints**: the report of 48, with the days it derived on the first line, then how long it took.
  - Days that follow each other are printed as one stretch: `2026-10-05..2026-10-09, 2026-10-12: 6 service days with a timetable, 0 with none.`
  - A day by itself is its date, where `pnpm derive` printed `2026-03-19..2026-03-19`.
- **Run over all of the imported record**, from this ticket's import into a throwaway Postgres in Docker. The import now reaches 2026-10-09. With no day, as a first run, at 04:20 on 2026-10-10:

  ```
  2025-09-25..2026-10-08: 327 service days with a timetable, 52 with none.
                     departures  tracked  arrived  lost  ghost bus  blind
  Sarı-Kırmızı Ring       5,586    4,012    3,854   158      1,574      0
  Kahverengi Ring         1,038      678      672     6        360      0
  Lacivert Ring             865      579      572     7        286      0
  Mor Ring                1,591      796      780    16        795      0
  Gri Ring Sabah            873      372      350    22        501      0
  Gri Ring Akşam            400      176      134    42        224      0
  all                    10,353    6,613    6,362   251      3,740      0
  The run took 45 s.
  ```

  - **It takes 45 s** for 379 service days, and writes 10,353 trips, 186,742 stop passages, 379 fingerprints and one finished-run row. 327 fingerprints are departure lists, 21 are `holiday` and 31 `unknown`.
  - The record held 742,383 observations and 4,386 listings, the same before and after.
  - The days to 2026-09-13 came out as in 50: 9,925 trips and 179,571 stop passages. By hand, `pnpm nightly-run 2025-09-25 2026-09-13` printed 50's table and took 43 s.
  - Run again with no day, it derived 2026-10-08 alone, in 1 s.
- **What was read from the legacy databases**: the three tables in full, once, by `pnpm legacy-import` into the throwaway Postgres: 1,534,870 rows, in 6 min 42 s. Nothing of them is in the repo.
- **Tests**: 497 in the whole suite, 31 more than before.
  - 23 are in `apps/backend/src/nightly-run/nightly-run.test.ts`, on a test database. They cover a first run over empty tables, a first run from the record's first row, a run after a night with none, a run after one that crashed, four timetable edits, a changed path, stop and polygon, runs by hand, the notification, the command, and a run cut off mid-way.
  - **The timetable edits** are made to a copy of `data/`, loaded as the run loads it: a temporary schedule entered, a holiday entered, the semester dates moved, and a time of the default schedule's weekends changed. Each derives the days it changes again and no other.
  - **The run cut off mid-way** is the command, killed while it waits to write its last row, with every day written. Nothing is left, and the next run makes up its days.
  - **The run that crashed** has Postgres refuse its finished-run row.
  - 4 are on the timer, with the clock set, and 3 on `inOwnProcess`.
  - 3 start the backend as a process whose clock shows 06:04:56: it starts the run and keeps answering, a run that crashes doesn't take it down, and one started at 06:05:01 starts no run. The suite takes 47 s, 8 s more than before.
  - `derive.test.ts` now derives through `nightlyRun` by hand. Its four tests of `pnpm derive` became two of the report's text, and the command's tests are with the run's.
- **After the code review**:
  - **The first day of "every past day" was changed.** It was the earlier of the record's first row and the first fingerprint, so a day derived by hand from before the record made every later run derive all the days up to the record, each departure as a ghost bus. It is now as written above, with a test.
  - **A run that can't be started could still have taken the backend down**: Node refuses some starts by throwing, not by an error on the process. `inOwnProcess` now catches that too, with a test.
  - A day's fingerprint is now made from the same reading of the files its trips were derived with, where the files were asked twice.
  - A fourth timetable edit was added to the tests, a changed time. The test that waited 2 s for nothing to happen now reads what the backend printed.
  - Left as they are:
    - **"Nightly run" and "fingerprint" aren't in the glossary.** Both are the spec's words. The glossary is the user's to add to.
    - The trip rules' tests are still in `derivation/derive.test.ts`, and reach the rules through `nightlyRun`, since deriving a day needs the run's transaction.
    - The report is still `DerivationReport`: it is the derivation's part of a run, and 52 adds the replay's.
