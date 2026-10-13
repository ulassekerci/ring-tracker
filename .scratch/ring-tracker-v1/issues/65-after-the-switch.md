# 65: After the switch

Status: ready-for-human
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

- [ ] Legacy fixes missing from the new record, per service day. A legacy fix should be in the new record with the same plate and position at the same time.
- [ ] Whether redeploying the logger once leaves a blind spot: press Deploy on the logger and look at the blind-spot table.
  - No row: the gap was under 10 s, which is all that matters.
  - A new blind spot: the logger's stop and start need fixing, since every later logger deploy would leave one.
- [ ] How often blind spots start, how long each lasts, and how many listings each one closed.
- [ ] How often upstream dropped a bus and listed it again within 330 s. For information only.
- [ ] Trips aren't compared.
- [ ] Whether a window opening 5 min before its departure time is enough, or too much. It opened 3 min before until 13 Oct 2026: see the comment below. On the record since then:
  - Leave-events from a first stop before a window opened there, by a vehicle that went on to the next departure's 3rd stop while no other vehicle started it: early departures the 5 min still misses. The 17:05 and 17:35 Sarı-Kırmızı most of all.
  - Starts taken back, by why and how long before the departure time each was made. The 5 min was to add about 5 a year; many more says it is too much.
  - How early each start of the 17:05 was. The earliest before the change was 36 s inside the 5 min.
- [ ] The findings are written in this ticket's comments.

What follows:

- [ ] If upstream or the network often drops for a little over 10 s, the user raises the 10 s before a blind spot starts, by what the lengths say.
- [ ] The user keeps the 5 min, or changes it by what the early departures and the starts taken back say. After a change the nightly run is run by hand over all history: a day's fingerprint holds its departure times, not its windows.
- [ ] If the records agree, the Express app is deleted, and its daily cleaner goes with it.
- [ ] If they don't, the new record is started again: the logger is fixed, the rows it wrote are deleted and it starts again. The import is rerun and fills that stretch from the legacy rows, the nightly run is rerun by hand, and the backend is restarted.
- [ ] On the day of release, Postgres is closed from outside. From then on the laptop reaches it through SSH, `pnpm db:setup` and the comparison included.

## Comments

The window's 5 min, 13 Oct 2026. Measured with the backend's own rules on the whole record, 25 Sep 2025 to 13 Oct 2026, campus time:

- **What showed it**: on 13 Oct 06 GE 5355 departed `a2Metro` at 17:01:06, 3.9 min before the 17:05 Sarı-Kırmızı and 54 s before its window opened, so it started nothing. The 17:05 was a ghost bus about 4 min behind it, and the bus was an unknown ring that "hasn't departed".
- **The 17:05 departed 3.1 to 4.4 min early on 6 of the fall's first 12 weekdays**: 28 and 30 Sep, 1, 7, 9 and 13 Oct, from 17:00:36 to 17:01:51. Each was a ghost bus. Before this fall none was missed this way.
- **They are 6 of the 7 departures the record has a bus for but no start**: the 7th is 17 Dec 2025's 17:35, departed at 17:30:56. 5 min starts all 7. 6 or 7 min would start no more.
- **Starts taken back**: with 3 min the rules take back about 14 a year. 5 min adds 5, each a bus that left the first stop for the garage and came back, taken back 0.5 to 4.9 min after it. 6 min would add 7 and 7 min 14.
- **The 5 min is close to the edge**: 17:00:36 was 36 s inside it.
