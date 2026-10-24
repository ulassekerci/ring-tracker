# 65: After the switch

Status: resolved
Blocked by: 64

## What to do

Both loggers run for a couple of weeks. Then the user asks a Claude session to compare the two records, and decides whether the legacy logger can go.

- **No fixed length**, and no condition that code checks. Upstream gets two polls a second for that time.
- **v1 ships no script for the comparison.** The session works through the list below and reports what it found.
- **While the legacy logger runs, the new record can be started again without a hole.** Once the Express app is deleted, a fault in the new logger is a blind spot for good.
- **Release** is the day the user first tells people about the map. Nothing technical waits on it.

Rules and numbers: [part 11](../spec.md#11-after-the-switch). Detail: [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md), [What should the new logger store?](05-logger-storage.md).

## Acceptance criteria

The comparison, a couple of weeks after the switch:

- [x] Legacy fixes missing from the new record, per service day. A legacy fix should be in the new record with the same plate and position at the same time.
- [x] Whether redeploying the logger once leaves a blind spot: press Deploy on the logger and look at the blind-spot table.
  - No row: the gap was under 10 s, which is all that matters.
  - A new blind spot: the logger's stop and start need fixing, since every later logger deploy would leave one.
- [x] How often blind spots start, how long each lasts, and how many listings each one closed.
- [x] How often upstream dropped a bus and listed it again within 330 s. For information only.
- [x] Trips aren't compared.
- [x] Whether a window opening 5 min before its departure time is enough, or too much. It opened 3 min before until 13 Oct 2026: see the comment below. On the record since then:
  - Leave-events from a first stop before a window opened there, by a vehicle that went on to the next departure's 3rd stop while no other vehicle started it: early departures the 5 min still misses. The 17:05 and 17:35 Sarı-Kırmızı most of all.
  - Starts taken back, by why and how long before the departure time each was made. The 5 min was to add about 5 a year; many more says it is too much.
  - How early each start of the 17:05 was. The earliest before the change was 36 s inside the 5 min.
- [x] The findings are written in this ticket's comments.

What follows:

- [x] If upstream or the network often drops for a little over 10 s, the user raises the 10 s before a blind spot starts, by what the lengths say.
- [x] The user keeps the 5 min, or changes it by what the early departures and the starts taken back say. After a change the nightly run is run by hand over all history: a day's fingerprint holds its departure times, not its windows.
- [x] If the records agree, the Express app is deleted, and its daily cleaner goes with it.
- [ ] If they don't, the new record is started again: the logger is fixed, the rows it wrote are deleted and it starts again. The import is rerun and fills that stretch from the legacy rows, the nightly run is rerun by hand, and the backend is restarted.
- [x] Postgres is closed from outside but for the user's home address. The laptop reaches it directly from home and through SSH from anywhere else, `pnpm db:setup` and the comparison included.

## Comments

The window's 5 min, 13 Oct 2026. Measured with the backend's own rules on the whole record, 25 Sep 2025 to 13 Oct 2026, campus time:

- **What showed it**: on 13 Oct 06 GE 5355 departed `a2Metro` at 17:01:06, 3.9 min before the 17:05 Sarı-Kırmızı and 54 s before its window opened, so it started nothing. The 17:05 was a ghost bus about 4 min behind it, and the bus was an unknown ring that "hasn't departed".
- **The 17:05 departed 3.1 to 4.4 min early on 6 of the fall's first 12 weekdays**: 28 and 30 Sep, 1, 7, 9 and 13 Oct, from 17:00:36 to 17:01:51. Each was a ghost bus. Before this fall none was missed this way.
- **They are 6 of the 7 departures the record has a bus for but no start**: the 7th is 17 Dec 2025's 17:35, departed at 17:30:56. 5 min starts all 7. 6 or 7 min would start no more.
- **Starts taken back**: with 3 min the rules take back about 14 a year. 5 min adds 5, each a bus that left the first stop for the garage and came back, taken back 0.5 to 4.9 min after it. 6 min would add 7 and 7 min 14.
- **The 5 min is close to the edge**: 17:00:36 was 36 s inside it.

The comparison, 21 Oct 2026. Campus time. Scripts and outputs: [after-the-switch](../assets/after-the-switch/README.md).

- **The two loggers overlapped for 12 hours only.** The legacy logger's newest row, in `ring_history` and `ring_archive` alike, is 13 Oct 21:13:58. The new record has buses on every day since, 2,000 to 4,400 fixes a day, so the legacy logger stopped writing that evening, in the middle of 06 DF 8063's purple trip. The Express app kept running until the user stopped it on 21 Oct at about 17:40, but wrote nothing more: its daily cleanup, at 05:00, last ran on 13 Oct too (`stats.last_cleanup`). It reached its Postgres through the server's public address, so through Oracle's firewall, and that evening port 5432 was opened to the user's home address only. Its open connections kept working until postgres.js replaced them, within an hour, and every new one was refused. Since then the new record can't be started again without a hole.
- **No legacy fix is missing from the new record**, over 13 Oct 08:52 to 21:13. The 4,676 legacy rows are 3,908 fixes: the legacy logger writes a row about every 31 s while a position stays the same, and the new logger writes a fix only when it changes. Each is in the new record with the same plate and position, most within 1 s. The new record has 1 fix at a position legacy never had.
- **A logger redeploy leaves no blind spot**: 3.0 s without a poll at the switch ([64](64-the-switch.md)). Nothing in `apps/logger` has been pushed since.
- **34 blind spots in 9 service days, all `upstream`**, from 14 Oct 15:06 to 21 Oct 12:59. None on 13 Oct.
  - By length: 6 of 10–11 s, 4 of 13 s, 5 of 15–19 s, 8 of 21–24 s, 7 of 28 s, 2 of 31 s, one of 66 s and one of 17 min, 20 Oct 06:48 to 07:05.
  - 20 came while buses were listed and closed 29 listings, one or two each. Each bus was listed again on the poll that ended the blind spot.
  - 14 closed none: 12 at night, from 00:20 to 03:18, the 17 min, and Sat 17 Oct 11:14.
  - Starting a blind spot after 30 s instead of 10 s would leave 4 of the 34: the two of 31 s, both at night, the 66 s and the 17 min. After 35 s it would leave 2.
  - Sat 17 Oct had 8, from 08:35 to 15:40.
- **Upstream dropped a bus and listed it again within 330 s 55 times in 9 days**, besides the blind spots. 19 were gone 120 s or more, about 2 a day, close to the 2.4 the legacy rows gave ([34](34-cutover.md)). The other 36 were gone 12 to 116 s, which the legacy rows' 330 s split couldn't show. Each is a new listing live.
  - 06 DV 5326 was dropped at about 14:50 on 5 of the 7 weekdays: 13, 14, 19, 20 and 21 Oct, gone 42 to 123 s.
  - Twice two buses were dropped in the same second and listed again together: 14 Oct 14:50:50 and 15:30:53.
- **A blind spot ran from 21 Oct 17:38:34 to 22 Oct 10:01:41, 16 h 23 min, with why `logger`.** A PHP zero-day had been announced, and METU closed its services to outside access. The user stopped the logger so that its polls wouldn't look malicious while METU's network security was on alert, and started it again on 22 Oct. The record has no observation in between, the morning service of 22 Oct included.
- **The window's 5 min misses no early departure since 13 Oct.** None of the 40 ghost buses had a vehicle leave its first stop 5 to 15 min early and reach the 3rd stop.
- **The 17:05 Sarı-Kırmızı departed 3.8 to 4.3 min early on 4 of the 6 weekdays from 13 to 20 Oct**: 13, 15, 16 and 19 Oct, from 17:00:39 to 17:01:13. Each started the 17:05. 17:00:39 was 39 s inside the 5 min, against 36 s before.
- **The 5 min added 1 start that was taken back in 8 days**, of 296 departures: 06 GE 5352 left `a2Metro` at 20 Oct 08:55:21, 4.6 min before the 09:00 Sarı-Kırmızı, and never reached the 3rd stop. 06 DF 8064 drove the 09:00 and is its trip. About 5 a year were expected.
- **The Express app was deleted on 21 Oct**, and its daily cleaner with it. Postgres has been closed from outside but for the user's home address since 13 Oct.

Decided, 21 Oct 2026:

- **A blind spot now starts after 30 s without a successful poll**, in the logger (`blindSpotAfter`) and in the backend's banner (`unreachableAfter`). 30 s would have left 4 of the 34 blind spots, 1 of them in the day. The rows already written stay.
- **The window's 5 min stays.**
- **Both are looked at again after a month**: [Revisit the 30 s and the 5 min after a month](67-revisit-after-a-month.md).
