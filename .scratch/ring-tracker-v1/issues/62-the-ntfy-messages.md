# 62: The ntfy messages

Status: ready-for-agent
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

- [ ] All three go to the ntfy address and topic in the backend's environment. Neither is written in the repo.
- [ ] A timer in the backend starts the 09:00 check at 09:00, as its own process. It fires at its hour only, and a crash in the check doesn't take the backend down.
- [ ] The check can also be run by hand, as the same command.

No timetable:

- [ ] The check looks at today and tomorrow. If either is out of semester with no holiday and no temporary entry, it sends one message naming the uncovered stretch.
- [ ] The stretch ends the day before the next semester or temporary entry starts.
- [ ] The message reads as in the example above, with the stretch's own dates. It carries no link.
- [ ] It first comes the morning before the stretch, then every morning inside it, and stops once an entry covers the stretch. Past days never remind.
- [ ] It also comes when next year's semester dates are missing.
- [ ] When nothing later is entered, the message begins "No timetable from Sun 20 Jun on."

The nightly run didn't finish:

- [ ] When no nightly run has finished since 06:00, the check sends "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.", with the last day the finished history holds.
- [ ] It comes every morning until a run finishes.

A line starts or stops showing estimates:

- [ ] The nightly run sends one message for each line and semester status that starts or stops showing estimates, with its trip count.
- [ ] A run that changes nothing sends nothing.

Tests:

- [ ] They use made-up `data/`, a set clock and a stand-in for ntfy.
- [ ] They cover: the morning before a stretch, a morning inside it, the morning after it is covered, a stretch with no end, missing semester dates, a morning with and without a finished run, and a line crossing 30 and 20.
