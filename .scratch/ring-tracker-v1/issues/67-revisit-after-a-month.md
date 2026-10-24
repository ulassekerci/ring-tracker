# 67: Revisit the 30 s and the 5 min after a month

Status: ready-for-human
Blocked by: 65

## What to do

The comparison after the switch settled two numbers on 21 Oct 2026 ([After the switch](65-after-the-switch.md)). Each is looked at again on a month of the record, from about 21 Nov 2026. The user asks a Claude session to work through the list below, and decides whether either changes.

- **A blind spot starts after 30 s without a successful poll**, in the logger and in the backend's banner. It was 10 s, and 30 of the 34 blind spots in the first 9 days were 10 to 28 s long, all upstream's.
- **A departure's window opens 5 min before its departure time.** It was 3 min until 13 Oct 2026. From 13 to 20 Oct it missed no early departure and added 1 start that was taken back.

Rules and numbers: [part 2](../spec.md#2-data), [part 3](../spec.md#3-the-record) and [part 11](../spec.md#11-after-the-switch). The scripts of the first comparison: [after-the-switch](../assets/after-the-switch/README.md).

## Acceptance criteria

The 30 s, from the day it was deployed:

- [ ] How often blind spots start, how long each lasts, and how many listings each one closed. In the first 9 days 30 s would have left 4, 1 of them in the day. A stretch under 30 s now leaves no row, so only the longer ones can be counted.
- [ ] Whether many are just over 30 s, which would say the 30 s is still too short.

The 5 min, from 13 Oct 2026:

- [ ] Early departures the 5 min still misses: `early.py missed`. None from 13 to 20 Oct.
- [ ] Starts the 5 min adds that are taken back: `early.py taken-back`. About 5 a year were expected, and 1 came in the first 8 days.
- [ ] How early each start of the 17:05 Sarı-Kırmızı was. The earliest from 13 to 20 Oct was 17:00:39, 39 s inside the 5 min.

What follows:

- [ ] The findings are written in this ticket's comments.
- [ ] The user keeps each number, or changes it by what the findings say. After a change to the 5 min the nightly run is run by hand over all history: a day's fingerprint holds its departure times, not its windows.

## Comments
