# How does the user find out the map is on the wrong timetable?

Type: grilling
Status: resolved

## Question

When a break gets no announcement, the map keeps the default schedule. It shows a ghost bus for every departure nobody drives, until the user adds an `unknown` entry to `data/schedule.json` ([What shape should the schedule file have?](04-schedule-file-shape.md)). It happened twice in 2026: 07-01..07-12 and 09-14..09-27.

- **What signal gives it away?** On the wrong timetable, departures go undriven and buses leave first stops outside every window, which is not a start ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)). Measure both on the two `unknown` periods and on ordinary days, per service day and by time of day. How early in a day would each signal have fired, and how often does it fire on a normal day?
- **Who acts on it?**
  - The nightly derivation or the live side alerts the user, who edits the file. Through what channel?
  - Or the live side also stops showing ghost buses and estimates by itself once the signal fires, and says why. Can a rule do that without hiding real ghost-bus days? Ghost buses are 31% of departures, and a dead tracker can take a whole day ([How common are ghost buses, and are they whole days or scattered trips?](02-ghost-bus-frequency.md)).
- **After the fact.** Once an `unknown` entry is added, the nightly run can rebuild the range to drop its trips. Does the user need anything beyond that?
- Lean on upstream's behaviour, which won't change, rather than on driver habits, which can. [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md) rejected a rule for resting on where drivers wait.

## Answer

**It no longer can be. Out of semester, a service day with no entry in `schedule.json` is treated as unknown, and the user is reminded every morning until the stretch has an entry.** Nothing is detected from the buses. The measurements are in [assets/unannounced-schedule/checks/](../assets/unannounced-schedule/checks/).

- **When it could happen.** In semester the default always runs, apart from holidays. Reduced or changed service happens only on holidays and out of semester, and a semester's dates are known in advance (`data/semesters.json`). So the wrong timetable could only fall on an out-of-semester day that the default covered for want of an entry. In 2026 that was 07-01..07-12 and 09-14..09-27, before their `unknown` entries were added.
- **The rule.**
  - In semester, a service day's timetable comes from its holiday, then a temporary schedule, then the default, as before.
  - Out of semester, the default no longer applies by itself. A day with no holiday and no temporary schedule is treated as if an `unknown` temporary schedule covered it: live buses only, every one an unmatched vehicle, no ghost buses, no estimates and no trips derived ([What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md)).
  - A day after the last semester in `semesters.json` is out of semester.
- **A third kind of temporary entry**: `{ name, start, end, default: true }` says the default schedule runs over the range. Every out-of-semester stretch can then carry an entry that says what ran: a timetable, `default` or `unknown`.
- **The reminder.** Every morning at 09:00 the system looks at today and tomorrow. If either is out of semester with no holiday and no temporary entry, it sends one ntfy message naming the uncovered stretch, which ends the day before the next semester or temporary entry starts:

  > No timetable for Sat 20 Jun – Sun 12 Jul. Check your email for the break's timetable, then enter it or mark the stretch unknown. Until then the map shows live buses only.

  - It first comes the morning before the stretch, then every morning inside it, and stops once an entry covers the stretch. Past days never remind.
  - It also comes when next year's semester dates are missing, since those days count as out of semester.
  - When nothing later is entered, the stretch has no end and the message begins "No timetable from Sun 20 Jun on."
  - In 2026 it would have started on Fri 19 June, for 20 June–12 July, and on Sun 13 September, for 14–27 September.
- **Only the user acts.** The live side never drops or changes a timetable by what the buses do.
- **Past days rebuild themselves.** Each derived service day keeps a fingerprint of the timetable it was derived with: holiday, unknown, or that day's departure list. The nightly run re-derives any past day whose fingerprint no longer matches the files. An entry added or changed late (a temporary schedule, a holiday, semester dates) fixes its days the next night. The command that derives a date range stays for anything else: after a changed path, stop, polygon or rule, it is run over all history.
- **Past stretches under the rule**:
  - **2026-06-20..06-30** gets a `default: true` entry: the logs show the default ran on 06-22..06-30. The weekend of 06-20 has no rows.
  - **2025-09-25..09-28** gets no entry and is unknown. Its trips leave the history.
  - **2026-01-18** gets no entry and is unknown. The legacy logs have no rows for that day, so it had no trips anyway.
  - The June entry is added to `schedule.json` when the rule is built. Today's code would not read it.
- **2026-07-06..07-12 has no rows in the legacy logs**, and the logger used no ids that week, as in 2026-01-18..02-07 ([How do the legacy logs get into the new schema?](08-legacy-import.md)). Buses were listed on 07-01..05 and from 07-13. Nothing derived changes, since `July 2026` is `unknown`.
- **Left to other tickets**:
  - How the user enters a timetable, from where, and how the change reaches the running system: [How does the user change a timetable without disrupting service?](35-timetable-editing.md).
  - A timer in the backend starts the 09:00 check as its own process, and the ntfy address with its topic is an environment variable in Dokploy: [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

### Why not the others

- **Alert the user from what the buses do.** Two patterns separate the wrong-timetable days, and each has a flaw. On the wrong-timetable days neither fires before 10:22, and on 1 July the first alert would have come at 12:03. With the rule there is nothing left for them to catch.
- **Remind the user and keep the default unless they act.** A stretch like 20 June–12 July 2026 runs the default for ten days and then changes without an email. The map would show about 35 false ghost buses a day until the user noticed. A day treated as unknown shows less, but nothing false.
- **Let the live side switch to live-only by itself when a pattern fires.** It rests on the same patterns, and a false alarm would hide real ghost buses on a day of dead trackers.
- **Leave past rebuilds to a command.** A forgotten rebuild leaves trips from the wrong timetable in the history the estimates learn from.

### What the logs say

Service days 2026-02-16..09-28 from `ring_history` and `ring_archive`, replayed with the start rule against the default schedule: 88 ordinary weekdays and 18 ordinary weekend days, 17 `unknown` days with rows, and 57 Summer School days. `signals.py`, `unknown_days.py`, `upstream.py` and `negatives.py` write `out/*.txt`; `lib.py` is the shared replay and `extract.sh` pulls the rows.

- **The `unknown` days were not all wrong** (`out/unknown_days.txt`). Against the default they made 297 false ghost buses and 9 unmatched runs.
  - 07-01..07-03: Sarı-Kırmızı departed hourly on the hour and no evening line ran, so 34–37 false ghost buses a day. 07-04 and 07-05: Gri every 2 hours.
  - 07-06..07-12: no rows (`out/rows_per_day.txt`).
  - 09-14: Sarı-Kırmızı departed only at 09:00, 10:00, 11:00 and 14:00, so 41 false ghost buses.
  - 09-15, 09-16 and 09-23..09-25 look like the default. 09-17, 09-18, 09-21 and 09-22 look like the default with one evening line missing, which ordinary weekdays also show: Kahverengi, Lacivert and Mor have no trip on 24, 20 and 22 of 88. The weekends can't be told from ordinary ones.
- **Out of semester on the default, 2026-06-22..06-30 ran the default**: 30–41 starts on the weekdays checked.
- **Counts don't separate** (`out/signals.txt`). An ordinary weekday has a median 27% of its departures as ghost buses at +3 min, and 3 or more on 79 of 88 days. Out-of-window leave-events shaped like a trip reach 3 on none of the 17 `unknown` days. Late starts don't separate either.
- **Undriven departures between driven ones do**, on the all-day line: at least 4 of them and at least 60% of the span from its first to its latest started departure (`out/negatives.txt`).
  - It fires on 07-01..07-03 at 12:03, on 07-04 at 16:33 and on 09-14 at 14:03, and on 43 of 44 Summer School weekdays had the default been in place.
  - It fires falsely on 3 of 88 ordinary weekdays and 1 of 18 weekend days, all in semester with 2–3 vehicles tracked, and on 4 of 44 Summer School weekdays against their own timetable.
  - It rests on how the operator spreads its buses over a day, which can change.
- **Listings that assign nothing do too, from upstream alone** (`out/upstream.txt`): 2 or more in a day that open at a minute ending in 2 or 7, where upstream opens a listing for a departure it expects, not counting the 16:52 one for its 17:00.
  - It fires on none of the 106 ordinary default days or the 57 Summer School days against their own timetable. It fires on 7 September days, between 10:22 and 12:22, where upstream still listed buses for Summer School's :30 departures.
  - It is silent on every July day and on 09-14. It only sees a departure upstream expects and the file lacks. July's service was part of the default, and a departure that doesn't run opens no listing, like a dead tracker.

## Comments

From [What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md):

- **The user adds each temporary schedule as soon as its email arrives.** This ticket is left with the breaks no email announces.

From [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md):

- **The 09:00 check has a second message.** When no nightly run has finished since 06:00, it sends "The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.", every morning until one finishes.
- **A past service day that was never derived counts like one whose fingerprint doesn't match.** The next run derives it, so a failed night is made up the night after.
