# 62: The ntfy messages

Status: resolved
Blocked by: 51, 52

## What to build

The user's phone gets a message in three cases, so that nothing has to be watched by hand.

- **No timetable.** A day is coming, or has come, that has no timetable entered.
- **The nightly run didn't finish.**
- **A line starts or stops showing estimates.**

A second timer in the backend starts the 09:00 check, which sends the first two. The nightly run sends the third.

Example: `data/` has no entry for 20 June to 12 July, and the spring semester ends on 19 June. From the morning of 19 June, and every morning until an entry covers the stretch, the phone gets:

> No timetable for Sat 20 Jun – Sun 12 Jul. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only.

Rules and numbers: [part 9](../spec.md#9-timetable-edits-and-reminders), The ntfy messages; [part 5](../spec.md#5-the-predictor), the last line of The replay; [part 8](../spec.md#8-processes-tables-and-deploys), the timers under The pieces. Detail: [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md), [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [x] All three go to the ntfy address and topic in the backend's environment. Neither is written in the repo.
- [x] A timer in the backend starts the 09:00 check at 09:00, as its own process. It fires at its hour only, and a crash in the check doesn't take the backend down.
- [x] The check can also be run by hand, as the same command.

No timetable:

- [x] The check looks at today and tomorrow. If either is out of semester with no holiday and no temporary entry, it sends one message naming the uncovered stretch.
- [x] The stretch ends the day before the next semester or temporary entry starts.
- [x] The message reads as in the example above, with the stretch's own dates. It carries no link.
- [x] It first comes the morning before the stretch, then every morning inside it, and stops once an entry covers the stretch. Past days never remind.
- [x] It also comes when next year's semester dates are missing.
- [x] When nothing later is entered, the message begins "No timetable from Sun 20 Jun on."

The nightly run didn't finish:

- [x] When no nightly run has finished since 06:00, the check sends "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.", with the last day the finished history holds.
- [x] It comes every morning until a run finishes.

A line starts or stops showing estimates:

- [x] The nightly run sends one message for each line and semester status that starts or stops showing estimates, with its trip count.
- [x] A run that changes nothing sends nothing.

Tests:

- [x] They use made-up `data/`, a set clock and a stand-in for ntfy.
- [x] They cover: the morning before a stretch, a morning inside it, the morning after it is covered, a stretch with no end, missing semester dates, a morning with and without a finished run, and a line crossing 30 and 20.

## Comments

Built on 2026-10-12:

- **The 09:00 check is `pnpm morning-check`**, in `apps/backend/src/morning-check/`, and the ntfy address with its topic is `NTFY_URL`. The user should know this one: both names are mine, and `NTFY_URL` has to be set in Dokploy.
  - Neither the address nor the topic is in the repo. `.env.example` has the line commented out, with placeholders for both.
  - With `NTFY_URL` left out, each message is printed as `Not sent, as NTFY_URL is not set: …`, so a run on a machine with no address sends nothing.
  - `sendToNtfy` in `apps/backend/src/ntfy.ts` posts the message as the body, as ntfy takes it, with no title, tag or priority, and a 10 s timeout.
- **The timer is `everyDayAt` at 09:00**, as for the nightly run, and starts `node apps/backend/src/morning-check/main.ts` with `inOwnProcess`. The backend prints `backend: starting the 09:00 check`, then `backend: the 09:00 check finished` or `backend: the 09:00 check failed: it exited with code 1`. A backend that starts after 09:00 starts no check that day.
- **No timetable.** `uncoveredStretch` in `data/schedule.ts` gives the stretch a service day is in, and `Data` has it.
  - The stretch runs from the day after the last semester or temporary entry before it ends, to the day before the next one starts.
  - **A holiday inside a stretch doesn't end it, and one at either end isn't named in it.** The user should know this one. A break with no entry yet can hold a holiday, as summer would hold 15 July and 30 August without Summer School's entry, and without this one break would come as two reminders. A holiday at an end would make the message name days that have an entry, and with one right after a semester the first message would come late and name a start already past. With a holiday tomorrow and no uncovered day today, nothing comes, as the spec has it.
  - **On a morning inside the stretch, the message names the whole stretch, its past days too**: on 1 July, "No timetable for Sat 20 Jun – Sun 12 Jul". The user should know this one. "Past days never remind" is read as a stretch that is wholly past never reminding: once tomorrow is covered, nothing comes for it. Entering its timetable late still helps, since the nightly run derives its days again.
  - A stretch of one day is named by that day: "No timetable for Sun 18 Jan."
  - The dates carry no year, as in the spec's example.
  - **The timetable message is sent before Postgres is read**, from the files alone, so a Postgres that can't be read doesn't hold it back.
- **The nightly run didn't finish.** Any run that finished since 06:00 that day counts, by the timer or by hand. The user should know this one: as 51 noted, a run by hand between 06:00 and 09:00 hides a night's run that failed.
  - "Up to" names the latest service day with a fingerprint, which only a finished run writes.
  - **With no finished run at all, the message is "The nightly run didn't finish this morning. No run has finished yet, so the map shows no estimates."** The user should know this one: the spec gives no wording for it. It comes every morning before the first run, as on the switch day if the backend starts before 06:05 and then misses the run.
- **A message ntfy doesn't take** is printed as `09:00 check: not sent to ntfy: <message> <why>`, the other message is still sent, and the check exits with 1, which the backend prints as a failure. Nothing retries it: the next morning's check sends it again if it still applies.
- **A line starts or stops showing estimates.** `estimatesMessages` in `predictor/report.ts` makes them from the replay's results, which now say whether a line and status showed before the run: "Kahverengi Ring starts showing estimates in semester, with 30 scored trips." and "… stops showing estimates out of semester, with 19 scored trips." The user should know this one: the wording is mine.
  - The nightly run sends them once it has finished, after "The run took …", and prints each. A run by hand sends too, since it writes the replay's results.
  - **A message that ntfy doesn't take leaves the run finished**: it is printed to stderr as `nightly run: not sent to ntfy: …`, and the run exits with 0. The user should know this one: the message is then lost, since the next run sees no change.
  - The first run after the switch sends one message for each line and status that starts showing, up to 12.
  - A line taken out of `lines.json` while its estimates show gets no message: the replay has results only for the lines the files have.
- **A run by hand on your own machine sends to the same phone** when `.env` has `NTFY_URL`. `.env.example` and the README say to leave it out there unless that is meant.
- **The check runs in about 0.4 s and peaks at about 110 MB**, measured three times on `ring_dev`, which holds the imported record. It is a process of its own for that time, once a day, and doesn't grow.
- **The set clock for a process** moved from `main.test.ts` to `apps/backend/src/test/clock.ts`, as `clockAt`, since the check's command tests need it too. The ntfy stand-in is `apps/backend/src/test/ntfy.ts`: a local HTTP server that takes posts to one topic.
- **Tests**: 713 in the whole suite, 21 more than before.
  - 15 are in `apps/backend/src/morning-check/morning-check.test.ts`.
    - 7 are on the timetable message, with copies of `data/` edited: the morning before the stretch, mornings inside it, the morning after it is covered and a part covered, a stretch that ends at the next entry and one with no end, missing semester dates, holidays inside and at the ends, and a stretch of one day.
    - 3 are on the nightly-run message, on a test database: with and without a run since 06:00, a run by hand before and after 06:00, and no run at all.
    - 5 run `pnpm morning-check` with a set clock and the stand-in: it sends both in order, it says when there is nothing to send, ntfy refusing, ntfy unreachable, and no address. They run at 17 January 2026, Fall's last day, so a later entry in `data/` doesn't change them.
  - 1 in `replay.test.ts` crosses 30 and 20 on Kahverengi, with a run between that changes nothing. 2 in `nightly-run.test.ts` run the command with the stand-in, and with it refusing.
  - 3 in `main.test.ts` start the backend at 08:59:56: it starts the check and keeps answering, a check that fails doesn't take it down, and one started at 09:00:01 starts no check.
- **After the code review**:
  - **A message ntfy didn't take stopped the check**, so the nightly-run message wasn't tried. Now both are tried, with a test, and a missing `DATABASE_URL` no longer stops the timetable message.
  - **Four tests used the files as committed at 19 June 2027**, and would have failed once next year's semesters or a Summer School 2027 entry was added. The command tests now run at 17 January 2026, and the other uses an edited copy.
  - **Holidays at either end of a stretch are no longer named in it**, with a test.
  - A test now covers ntfy unreachable, and one covers the out-of-semester wording. `Data` now extends `Schedule`, so the two docs aren't repeated. `.env.example` now warns about runs by hand.
  - Left as they are:
    - A failed estimates message isn't sent again, and a line taken out of the files gets no message. Both are above.
    - The nightly run sends its messages one by one, each with a 10 s timeout, so an unreachable ntfy keeps it up to 2 min after the run has finished, with the run already committed.
    - The two timers in `main.ts` are two near-copies of five lines. A helper would save little.
