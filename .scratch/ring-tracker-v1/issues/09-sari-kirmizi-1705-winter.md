# Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?

Type: research
Status: open

## Question

The default schedule lists Sarı-Kırmızı's last departures at 17:05 and 17:35, off the line's 20-minute pattern, and no announcement explains them. The default schedule keeps 17:05 until this is investigated (decided in [What shape should the schedule file have?](04-schedule-file-shape.md)).

What the legacy logs show so far (see [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md)):

- 16 Sarı-Kırmızı trips left at 16:58–17:02 between 2025-11-24 and 2026-01-09.
- On 10 of those days nothing else drove the 17:05, so the departure seems to have left early.
- On the other 6 days another trip left at 17:05–17:06 as well, which looks like an extra run.
- On 2025-12-17 a trip left at 17:30 against the 17:35.
- Turkey has no daylight saving time, so a clock change doesn't explain it.

Questions:

- Is this a winter variant of the timetable (17:00 and 17:30), the 17:05 leaving early, or extra runs that no schedule lists? Look at every tracked 17:05 and 17:35 trip across the logged year, by month.
- Which vehicles drove the ~17:00 trips, and what did they drive before and after?
- If the legacy logs can't settle it, what would winter 2026–27 data need to show?
- What should change: the default schedule, a temporary schedule, or only the matching window for these two departures?

## Comments

From [What should the new logger store?](05-logger-storage.md):

- **Upstream's own timetable still expects a 17:00.** According to the user, it expects both 17:00 and 17:05 Sarı-Kırmızı departures on default weekdays, and lists a bus for each about 8 min ahead.
  - In spring 2026 (47 weekdays), the bus listed at about 16:52 never left `a2Metro` on 21 days. It drove the 17:05 on 18 days and the 17:35 on 8.
  - The bus listed at about 16:57 drove the 17:05 on 16 of 20 days.
  - In Summer School 2026 the 17:00 is real, and its 16:52 listing drove it.
  - Script and output: [check_1700.py](../assets/logger-storage/check_1700.py), [spring output](../assets/logger-storage/out/check_1700_spring.txt).
