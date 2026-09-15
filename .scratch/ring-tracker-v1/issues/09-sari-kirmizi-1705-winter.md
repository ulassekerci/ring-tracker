# Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?

Type: research
Status: resolved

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

From the user, after the research:

- **The ~17:00 runs were a temporary extra service.**
- **Some legacy rows were deleted outright.** The user's 2026-01-28 script re-segmented the trips and deleted odd ones, and broken trips were at times deleted by hand. A 2026-01-18 backup still has the Sep 2025–Jan 2026 rows (`RESTORED_DATABASE_URL`).

From drawing the runs in the legacy tables as GeoJSON ([runs.geojson](../assets/winter-1700-runs/runs.geojson), [make_geojson.py](../assets/winter-1700-runs/make_geojson.py)):

- **The tables hold 18 runs.** The research counted 17: the one on 2025-11-12 at 17:01:59 is only in `ring_archive`, and its first poll is 445 m from `a2Metro`, past the 350 m allowance.
- **The runs are nearly identical.** Each follows the Sarı order from near the garage to `jeoloji`, then skips `makine` to `iibf` and goes past Yüksel and İnşaat to a spot 74 m from `rektorluk`. They start at 16:58–17:02 and come to rest there by 17:15–17:20.

From adding the 2026-01-18 backup's rows ([ge5352_evenings.py](../assets/jan-18-backup/ge5352_evenings.py) → [output](../assets/jan-18-backup/out/ge5352_evenings.txt)):

- **The service ran on 30 weekdays**, 2025-11-12 to 2026-01-13. 12 of those runs are only in the backup.
- **Every run left campus afterwards.** It was off campus by 17:44–17:52, up to 10 km from `a2Metro`, and its rows end at 17:49 or 17:59.
- **On 9 of the days its first row is in the garage at 16:52.** On 2026-01-12, 01-15 and 01-16 GE 5352 was off campus all evening.

## Answer

No. The 17:05 never moved to 17:00. The ~17:00 starts were runs of a temporary extra service from Nov 2025 to Jan 2026, not Sarı-Kırmızı trips, though they carried Sarı-Kırmızı's color. Keep the default schedule and the matching window, and tighten the start rule. Findings, scripts and outputs: branch `research/winter-1705-ring` (commit `07e19f6`), `.scratch/ring-tracker-v1/research/sari-kirmizi-1705-winter.md`, which calls the service's runs "positioning runs".

- **What the ~17:00 starts were**: runs of the extra service, all by 06 GE 5352, on 30 weekdays from 2025-11-12 to 2026-01-13. The legacy tables hold 18 of them; the other 12 are only in the 2026-01-18 backup.
  - Each started at 16:52–17:02, came to rest near `rektorluk` (İnşaat Müh.) by 17:21, and left campus by 17:44–17:52. The 18 in the tables followed the Sarı road as far as `jeoloji`, left the Sarı order past Yüksel and İnşaat, and stopped within 49 m of one spot.
  - None came within 150 m of `a2Metro`, turned red or arrived back. The 17:05s in the same weeks all came within 150 m (14 of 14).
- **17:05 and 17:35 held all year.** Every month they started at 17:05–17:08 and 17:35–17:38. December's median lateness (+1.1 and +1.4 min) matches other months.
- **The three explanations**:
  - A winter timetable of 17:00 and 17:30: no. 17:35 started on time on 18 of the 32 days between 2025-11-24 and 2026-01-09, and ~17:30 happened once (2025-12-17).
  - The 17:05 leaving early: no. The 17:05 ran as a full trip on 14 of those days, 6 of them alongside a run. On the 10 run days without one, the vehicle that usually drove it (06 GE 5354) was unseen all day, so those 17:05s were most likely ghost buses.
  - Extra runs that no schedule lists: yes, but of a temporary extra service, not Sarı-Kırmızı.
- **Vehicles**:
  - GE 5352 made the run on every weekday of that span it was seen after 15:00. The run was usually its first trip of the day and always its last. In October and spring it drove normal ring rotations.
  - In the same weeks the 17:05 was driven by GE 5354 (8) and 06 DF 8064 (6), and the 17:35 mostly by 06 DV 5326 (9 of 18).
  - Which listing the run had isn't logged. On 9 of the 30 days its first row is in the garage at 16:52, when upstream lists a bus for its 17:00.
- **Matching**: ticket 01's start rule let 17 of the tables' runs in through its 350 m first-poll allowance. On 2025-12-12 one matched the 17:05 and hid that day's untracked 17:05.
  - Requiring a fix within 150 m of the first stop rejects all of them. On Feb 2026 onward rows it rejects 4 of 2,352 real Sarı-Kırmızı trips and 0 of 1,411 on other lines.
  - On Sep 2025–Jan 2026 it rejects 334 real trips in the legacy tables, whose rows from before those pull-outs were deleted. With the 2026-01-18 backup's rows it rejects 3 ([start_allowance.py](../assets/jan-18-backup/start_allowance.py) → [output](../assets/jan-18-backup/out/start_allowance.txt)).
- **Winter 2026–27**: nothing to watch. The legacy logs and the user settle the question.
- **What changes**:
  - Default schedule: nothing. No 17:00 and no temporary schedule; the extra service was never a Sarı-Kırmızı departure.
  - Sarı-Kırmızı matching window: stays [−3, +10]. Widening it lets another service's run claim the 17:05.
  - Start rule: decided in [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md).
  - Expected vehicles: a vehicle on another service must never be one. If listed at ~16:57, the draft rules would assign it the 17:05. That departure would then become a ghost bus only at 17:15, while the run looks like the 17:05. Counted as a trip, it would hold off a 17:35 ghost bus. 17:05 and 17:35 are already the least-tracked Sarı-Kırmızı departures (31% and 38% untracked). Decided in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md).
