# 67: Revisit the 30 s and the 5 min after a month

Status: resolved
Blocked by: 65

## What to do

The comparison after the switch settled two numbers on 21 Oct 2026 ([After the switch](65-after-the-switch.md)). Each is looked at again on a month of the record, from about 21 Nov 2026. The user asks a Claude session to work through the list below, and decides whether either changes.

- **A blind spot starts after 30 s without a successful poll**, in the logger and in the backend's banner. It was 10 s, and 30 of the 34 blind spots in the first 9 days were 10 to 28 s long, all upstream's.
- **A departure's window opens 5 min before its departure time.** It was 3 min until 13 Oct 2026. From 13 to 20 Oct it missed no early departure and added 1 start that was taken back.

Rules and numbers: [part 2](../spec.md#2-data), [part 3](../spec.md#3-the-record) and [part 11](../spec.md#11-after-the-switch). The scripts of the first comparison: [after-the-switch](../assets/after-the-switch/README.md).

## Acceptance criteria

The 30 s, from the day it was deployed:

- [x] How often blind spots start, how long each lasts, and how many listings each one closed. In the first 9 days 30 s would have left 4, 1 of them in the day. A stretch under 30 s now leaves no row, so only the longer ones can be counted.
- [x] Whether many are just over 30 s, which would say the 30 s is still too short.

The 5 min, from 13 Oct 2026:

- [x] Early departures the 5 min still misses: `early.py missed`. None from 13 to 20 Oct.
- [x] Starts the 5 min adds that are taken back: `early.py taken-back`. About 5 a year were expected, and 1 came in the first 8 days.
- [x] How early each start of the 17:05 Sarı-Kırmızı was. The earliest from 13 to 20 Oct was 17:00:39, 39 s inside the 5 min.

What follows:

- [x] The findings are written in this ticket's comments.
- [x] The user keeps each number, or changes it by what the findings say. After a change to the 5 min the nightly run is run by hand over all history: a day's fingerprint holds its departure times, not its windows.

## Comments

### Findings, 22 Nov 2026

On the record up to 22 Nov 10:40: `early.py missed` and `early.py taken-back` as in [after-the-switch](../assets/after-the-switch/README.md), and queries on `blind_spots`, `listings` and `trips`.

The 30 s:

- **It went live late on 24 Oct, not on 21 Oct.** It was merged at 24 Oct 22:45. The last blind spot under 30 s started at 22:33 that night, and the first over 30 s at 25 Oct 02:33. Counted from 25 Oct, 28 days.
- **30 blind spots in 28 days, all `upstream`.**
  - By length: 18 of 31.0–31.6 s, 7 of 32.2–34.4 s, one each of 38.6, 41.3 and 48.0 s, then 31 Oct 19:45 to 21:44, 2 h, and 21:44 to 1 Nov 12:41, 14 h 56 min, with one 10 s stretch of polls between the two.
  - 17 came while buses were listed and closed 25 listings, 1 to 3 each. 13 closed none: 11 at night, from 00:19 to 06:37, and two early on Sundays, 25 Oct 08:04 and 15 Nov 06:34.
  - 15 came on 25 and 26 Oct. 24 Oct, the last day at 10 s, had 77 blind spots, every one under 35 s, and 30 s would have left 5 of them. From 27 Oct, 15 in 26 days: 10 of 31–34 s, 3 of 38–48 s and the 31 Oct pair.
- **Most are just over 30 s: 25 of the 30 are under 35 s.** The lengths come in steps of about 3 s, 28, 31 and 34 s, as they did at 10 s, when 28 s was common: 7 in the first 9 days, 11 on 24 Oct alone. 31 s is the next step of the same short drops.
  - 35 s would have left 5 of the 30: the 38.6, 41.3 and 48.0 s, all in the day, and the 31 Oct pair. 40 s would have left 4, and 50 s 2.
  - Of the 25 under 35 s, 12 closed listings, 17 in all. From 27 Oct, 6 of them, 9 listings: 27 Oct 13:37, 30 Oct 13:09, 31 Oct 19:44, 6 Nov 23:14, 14 Nov 16:12 and 18 Nov 14:30.

The 5 min:

- **It misses no early departure from 13 Oct to 21 Nov.** None of the 315 ghost buses had a vehicle depart its first stop 5 to 15 min early and reach the 3rd stop.
- **It added 2 starts that were taken back, of 1,406 departures.**
  - 20 Oct 09:00 Sarı-Kırmızı, in [65](65-after-the-switch.md).
  - 4 Nov 12:00 Sarı-Kırmızı: 06 GE 5354 left `a2Metro` at 11:55:53, 4.1 min early, stopped about 430 m from it at 11:57, and was still standing there at 12:22. The 12:00 is a ghost bus.
  - About 5 a year were expected. 2 in 40 days is more, but too few to say by how much.
  - A wider window would have added none: no vehicle left a first stop 5 to 7 min before a departure without reaching the 3rd stop.
- **The 17:05 Sarı-Kırmızı on the 27 weekdays from 13 Oct to 20 Nov: 21 starts and 6 ghost buses.**
  - 16 started before 17:05, 12 of them more than 3 min early. 5 started 0.8 to 2.1 min late.
  - The earliest was 11 Nov, 06 DV 5326 at 17:00:16, 4 min 44 s early, 16 s inside the 5 min. The next earliest was 19 Oct at 17:00:39. Every other start was 17:01:01 or later.
  - None of the 6 ghost buses was the window's: no vehicle departed 5 to 15 min early. On 27 Oct and 9 Nov, 06 DV 5326 was first listed at 17:04:39 and 17:03:22, already past `a2Metro`; on 9 Nov it was at the 3rd stop. The other 4, 10, 13, 16 and 17 Nov, weren't traced further.

Decided, 22 Nov 2026:

- **A blind spot now starts after 35 s without a successful poll**, in the logger (`blindSpotAfter`) and in the backend's banner (`unreachableAfter`). 35 s would have left 5 of the 30 blind spots since 25 Oct: the 38.6, 41.3 and 48.0 s and the 31 Oct pair. The rows already written stay.
- **The window's 5 min stays.** The nightly run needs no run by hand.
