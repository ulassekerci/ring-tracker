# How accurately does the timetable alone place a bus?

Research for ticket `03-timetable-baseline-accuracy`. Question: if a tracked trip's tracker had died at departure, how far off would a timetable-only guess be, and how much room is there for a smarter predictor?

Scripts and outputs live in `.scratch/ring-tracker-v1/research/timetable-baseline-accuracy/` (below: `scripts/`). Every number here comes from `scripts/results.md` (produced by `scripts/analyze.py`) unless another source is named. Section names in brackets point into `results.md`.

## Answers

1. **Timetable-only placement error** (5,895 tracked Trips on non-Holiday days, all lines pooled, every minute from the scheduled Departure to arrival):
   - Along-route position error: median **543 m**, p75 1,252 m, p90 **1,986 m**, p95 2,473 m.
   - Stop arrival error: median **1.8 min**, p75 4.0, p90 **6.4**, p95 7.8 min.
   - The timetable is biased slow. In the median case the bus is ahead of the timetable (signed −304 m, and it reaches stops 1.2 min early).
   - Error grows with time since departure. Position p90 goes from 440 m at minutes 0–4 to 3,126 m at minutes 25–29. Arrival p90 goes from 1.3 min at stops timetabled 0–4 min after departure to 9.8 min at 35–39 min, about +0.25 min per timetabled minute.
   - Sarı-Kırmızı drives most of this: position p90 2,137 m, arrival p90 7.0 min. Kahverengi, Lacivert and Mor are much better: position p90 886–1,409 m, arrival p90 2.8–3.5 min.
2. **Breakdowns.**
   - Semester status matters most. In semester: position p90 1,719 m, arrival p90 5.5 min. Out of semester: 2,850–3,135 m and 8.9–9.9 min, because buses run faster than the timetable.
   - By month, October–May sits at 1,552–1,834 m p90. June–September rises to 2,434–2,973 m.
   - Hour and weekday/weekend differences mostly reflect which lines run then.
3. **Departures are punctual; trip duration varies more.**
   - Observed departure (passing 300 m) is a median **+0.5 min** after schedule: p90 +1.3, p95 +1.9. 5 % of trips are more than 2 min late, 1 % more than 5 min.
   - Durations run below the timetable: Sarı-Kırmızı median 31.8 min against 37.9 timetabled (p10–p90 27.2–36.9), Kahverengi 0.81 of timetable, Lacivert 0.88, Mor 1.02.
   - Out of semester, Sarı-Kırmızı takes 26.6–27.5 min against 32.7 in semester.
4. **A historical median profile beats the timetable when trained in the same semester regime, and can be worse across regimes.**
   - Fall→Spring: position p90 1,715 → **1,157 m** (−33 %), arrival p90 5.5 → **3.4 min** (−38 %).
   - Summer-trained profile tested on Spring: 2,090 m and 6.0 min, **worse than the timetable**.
   - Fall-trained profile tested on late summer: 2,812 → 1,994 m. That beats the timetable but is well short of a summer-trained profile (987 m, 2.5 min).
   - The gain is almost all on Sarı-Kırmızı. On Lacivert and both gray lines the profile does not beat the timetable in semester.

## Data and method

### Sources
- Legacy logs: one read-only extract of `ring_history` (845,060 rows, 6,259 trip_ids, 2025-09-25 → 2026-09-13) and `ring_archive` (95,344 rows, 2,947 trip_ids), via `scripts/extract.sh` (`SELECT trip_id, timestamp, lat, lng, color, plate, service_time … ORDER BY trip_id, timestamp`). The two tables share no trip_ids.
- Static data: `docs/ring-data/lines.json` (Default schedule, stop minutes), `stops.json`, `geojson/*.geojson`, `calendar/semesters.json`, `calendar/holidays.md`, `calendar/temporary-schedule.json`.
- **ring_archive** is used only as a sensitivity check (below). The cleaner's rules (`assets/legacy-cleaner.ts`) remove partial, parked, too-short and too-long trips. After the same QC, only 65 of 2,947 archive trips are complete trips: median coverage of the path is 3.9 % (`scripts/qc.txt`, from `scripts/qc.py`).

### Geometry (`scripts/geom.py`, output `scripts/geometry.txt`)
- Each Line becomes one path in a local metric projection. Sarı-Kırmızı is the Sarı LineString followed by the Kırmızı LineString, 12,579 m in total, and the stop minutes continue 0→39.
- Every LineString starts at its Section's first stop (≤ 5 m) and runs in stop order. Closed lines end where they start.
- Each stop is placed on the path by dynamic programming over its candidate passes (path within 60 m). Along-route positions must not decrease, and the fit to the stop-minute proportions is the best available. All stops land ≤ 8 m from their line.
- Stops visited twice get distinct positions, e.g. Gri Ring Sabah iibf at 5,812 m and again at 10,584 m.
- Caveat: at the havacilik turnaround the path passes the stop twice, 300 m apart. Sarı-Kırmızı and Lacivert pick the first pass, Mor picks the second, and the gray lines pick one of each on their two visits.

### Projecting GPS onto the path (`scripts/project.py`)
- Monotonic in time. Each fix is projected only onto the window [previous s − 50 m, previous s + max(400 m, 30 m/s × Δt)]. A fix more than 80 m off the path doesn't move s; after 5 such fixes in a row the window widens to +3 km.
- Validation (`scripts/check_projection.py` → `scripts/check_projection.txt`): 32,733 Sarı-Kırmızı passages of single-visit stops. The time of the closest GPS fix and the time the projected track reaches the stop differ by median 0 s, p90 21 s, and more than 2 min in 0.06 % of passages.
- **Line assignment.** Each trip is fitted to every line geometry. The colour-implied line is kept when it fits (coverage ≥ 0.9 and ≤ 10 % of fixes off-route); otherwise the best-fitting geometry wins. #737373 is split into Sabah or Akşam at 19:15.
  - This mattered for 48 trips, all on Temporary-schedule weekends. They were coloured #FFFF57→#FF0000 but drive the gray route: they pass A1 Kapısı, which Sarı-Kırmızı never visits, and depart at the Gri Ring Gündüz times 08:30, 10:30, 12:30, 14:30 and 16:30. See [Trip selection].

### Calendar and matching (`scripts/analyze.py`)
- **Service date and minute.** Service date = local date of (poll time − 6 h). Departures after midnight (Mor 00:30) belong to the previous service date.
- **Holidays excluded.** Every date in `holidays.md` within the logged year: 2025-10-28/29, 2026-01-01, 2026-03-19..22, 04-23, 05-01, 05-19, the 05-23..31 bridge, 07-15, 08-30. Arife half-days count as whole days. This dropped 71 otherwise-scorable trips.
- **Logger downtime excluded.** No rows exist for 2026-01-18..02-07 or 02-09..10. The 02-08 and 02-11..15 restart days have only sparse ring_archive rows. 2026-07-06..12 is blank (`scripts/check_logger_artifacts.txt` section 1). No history trip falls on these days, so no scored trip is affected; `analyze.py` excludes them explicitly anyway.
- **Schedule.** `temporary-schedule.json` applies for 2026-07-13..09-13 ("Gri Ring Gündüz"/"Gece" = Gri Ring Sabah/Akşam, stop minutes reused from `lines.json`), otherwise `lines.json`.
  - Day rule: `weekend: true` means Saturday/Sunday only, `false` means weekdays only, applied to the Temporary schedule too.
  - Data agrees. 512 of 525 #737373 trips are on weekends; the other 13 are all on the 2026-04-23 Holiday. In the temporary period, history has no gray trip on a weekday and no well-fitting Sarı-Kırmızı or Mor trip on a weekend (`scripts/qc.txt`).
- **Scorable trip.** A good line fit, ≤ 10 % off-route fixes, first fix ≤ 500 m past the start, last fix ≤ 500 m before the end, and no gap over 300 s.
  - 292 of 6,259 history trips fail: 146 poor fits, 132 with gaps, 14 coverage.
  - **Garage fragments are never scored.** The logs open a garage-to-first-stop fragment at exactly departure − 8 min: 2,215 poor-fit trips start in that minute bin, 2,210 of them in ring_archive, with a median 60 % of fixes inside the garage polygon and a median length of 8.3 min. None passes the fit test.
  - Checked on the scored trips: first fix minus scheduled departure is p1 −0.0, median +0.8, p99 +4.6 min, and only 0.03 % start more than 2 min early. The 34 scored trips with any fix inside the garage polygon have departure delays of +0.1 to +8.1 min, so no garage run was mistaken for a departure (`scripts/check_logger_artifacts.txt` section 2).
- **Track padding.** The legacy logger opens a trip ~160 m past the first stop (s of first fix: p10 115 m, median 161 m, p90 261 m) and keeps it open while the Vehicle idles at the last stop.
  - So the track is cut at the first fix within 20 m of its final position.
  - It is then padded with synthetic points at s = 0 and s = L, assuming 4 m/s for the missing stretch.
- **Observed departure** is the time the track passes 300 m. Delay = observed − (scheduled departure + timetable time to 300 m).
- **Matching heuristic:** nearest Departure of the same line on that service date, accepted if |delay| ≤ 10 min, smallest |delay| wins a contested departure.
  - The shortest headway is 20 min, so ±10 min windows can't overlap.
  - The delay histogram [Nearest-departure delay histogram] is empty from −30 to −6 min and from +11 to +30 min. 99 % of trips fall within [−1, +5) min.
  - Result: 5,895 matched, 1 rejected, 0 contested.
- **Metrics.**
  - *Position error* at each integer minute m from the scheduled departure to ceil(max(timetable duration, observed arrival at the end)): predicted s − observed s, in metres along the route. Before the observed departure the bus counts as being at s = 0.
  - *Stop arrival error*: time the track reaches (stop's s − 25 m) minus predicted time. The first stop is excluded. The 25 m keeps a bus that halts just short of a stop from being timed at its pull-away.
  - Percentiles are of absolute errors pooled over trip-minutes or stop passages. Signed medians are also given.

## Results

### Timetable-only baseline [Timetable-only baseline]

| lines | trips | position error (m): median / p75 / p90 / p95 | stop arrival error (min): median / p75 / p90 / p95 |
|---|---|---|---|
| all | 5,895 | 543 / 1,252 / 1,986 / 2,473 | 1.8 / 4.0 / 6.4 / 7.8 |
| Sarı-Kırmızı | 3,584 | 662 / 1,437 / 2,137 / 2,660 | 2.4 / 4.7 / 7.0 / 8.4 |
| Kahverengi | 598 | 286 / 469 / 886 / 1,072 | 0.9 / 1.8 / 2.8 / 3.3 |
| Lacivert | 525 | 330 / 666 / 1,088 / 1,353 | 1.0 / 2.2 / 3.4 / 4.2 |
| Mor | 687 | 408 / 830 / 1,409 / 1,770 | 1.1 / 2.2 / 3.5 / 4.5 |
| Gri Ring Sabah | 357 | 547 / 1,124 / 1,906 / 2,402 | 1.4 / 2.7 / 4.8 / 6.1 |
| Gri Ring Akşam | 144 | 482 / 932 / 1,522 / 2,005 | 1.2 / 2.3 / 4.0 / 5.3 |

**Share within thresholds (all lines):**
- Position: 29 % of trip-minutes within 250 m, 46 % within 500 m, 69 % within 1 km.
- Stop arrivals: 32 % within 1 min, 53 % within 2 min, 66 % within 3 min.
- Worst minute of each trip: median 1,590 m, p90 3,273 m.
- Sarı-Kırmızı alone: 63 % of trip-minutes within 1 km, 58 % of arrivals within 3 min.

**Growth with minutes since the scheduled departure** (all lines; |position error| m, median / p90):

| minutes | 0–4 | 5–9 | 10–14 | 15–19 | 20–24 | 25–29 | 30–34 | 35–39 | 40+ |
|---|---|---|---|---|---|---|---|---|---|
| median / p90 | 158 / 440 | 289 / 707 | 468 / 1,162 | 680 / 1,775 | 1,087 / 2,264 | 1,289 / 3,126 | 1,584 / 2,608 | 934 / 1,543 | 300 / 2,084 |

- After minute ~30, error shrinks again as most buses reach the end of their Line and stay at s = L.
- For stop arrivals, the timetabled minute of the stop is the cleaner axis: p90 1.3 min (0–4), 1.9 (5–9), 3.0 (10–14), 4.1 (15–19), 6.1 (20–24), 7.2 (25–29), 8.2 (30–34), 9.8 (35–39).

**Where along the route the error accumulates** [Stop arrival error per stop]:
- Sarı-Kırmızı: the signed median drifts steadily earlier, from +0.4 min at kolej to −2.5 at ydyo (19), −4.0 at rektorluk (22) and −5.6 at garajlar (38). The p90 of |error| reaches 10.1 min.
- Mor: runs later than the timetable, median up to +1.7 min around gida (21) and +2.1 min at a1Kapisi (27).
- Gri Ring Sabah: runs late from its second iibf visit (25) to teknokentInbound (35), median +0.9 to +2.1 min, p90 |error| up to 7.2 min.

### Breakdowns [Breakdowns (timetable baseline)]

| group | trips | position p90 (m) | arrival p90 (min) | signed arrival median (min) |
|---|---|---|---|---|
| in semester | 4,903 | 1,719 | 5.5 | −1.0 |
| out of semester, default schedule | 274 | 3,135 | 9.9 | −3.2 |
| out of semester, temporary schedule | 718 | 2,850 | 8.9 | −3.0 |
| weekday | 5,394 | 2,006 | 6.5 | −1.4 |
| weekend (gray lines only) | 501 | 1,805 | 4.6 | +0.1 |
| Sarı-Kırmızı in / out of semester | 2,898 / 686 | 1,833 / 3,135 | 6.0 / 9.7 | −1.7 / −4.7 |
| Mor in / out | 507 / 180 | 1,446 / 1,246 | 3.8 / 2.9 | +0.9 / −0.4 |
| Lacivert in / out | 503 / 22 | 1,047 / 1,532 | 3.3 / 4.6 | −0.3 / −2.4 |
| Kahverengi in / out | 574 / 24 | 875 / 1,179 | 2.8 / 3.4 | −0.2 / −0.9 |
| Gri Ring Sabah in / out | 292 / 65 | 1,823 / 2,293 | 4.5 / 5.9 | +0.2 / −1.1 |
| Gri Ring Akşam in / out | 129 / 15 | 1,268 / 2,807 | 3.3 / 7.9 | +0.4 / +0.3 |

- **By month:**
  - Semester months Oct 2025–May 2026: position p90 1,552–1,834 m, arrival p90 4.9–6.1 min.
  - Jun 2026: 2,434 m / 7.7 min. Jul: 2,973 m / 9.2. Aug: 2,746 m / 8.8. Sep 2026: 2,943 m / 9.0.
  - Sep 2025: 2,340 m / 7.0 min (4 out-of-semester days plus 2 semester days).
  - No rows exist between 2026-01-19 and 2026-02-15.
- **By scheduled departure hour:**
  - 08–17 h: position p90 1,833–2,337 m, arrival p90 5.6–7.4 min.
  - 18–23 h: 981–1,579 m, 3.1–4.1 min.
  - This largely mirrors the line mix: daytime is mostly Sarı-Kırmızı, evenings are Kahverengi, Lacivert, Mor and Akşam.
  - Within Sarı-Kırmızı, median duration varies only from 30.1 min (09 h) to 33.4 min (17 h) [Trip duration].

### Departure lateness and trip duration [Departure lateness], [Trip duration]

| line | trips | departure delay (min): p10 / median / p90 / p95 | > 2 min late | > 5 min late | duration 300 m → end−300 m (min): timetable / p10 / median / p90 | median ÷ timetable |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | 3,584 | +0.1 / +0.4 / +1.1 / +1.8 | 4 % | 1 % | 37.9 / 27.2 / 31.8 / 36.9 | 0.84 |
| Kahverengi | 598 | +0.2 / +0.6 / +1.3 / +1.8 | 4 % | 0 % | 13.7 / 9.5 / 11.1 / 13.1 | 0.81 |
| Lacivert | 525 | +0.1 / +0.4 / +1.1 / +2.3 | 5 % | 2 % | 22.9 / 17.7 / 20.2 / 23.7 | 0.88 |
| Mor | 687 | +0.2 / +0.5 / +1.1 / +1.5 | 2 % | 0 % | 26.0 / 22.9 / 26.4 / 29.6 | 1.02 |
| Gri Ring Sabah | 357 | +0.3 / +0.8 / +2.0 / +2.4 | 10 % | 0 % | 38.9 / 33.2 / 38.0 / 43.2 | 0.98 |
| Gri Ring Akşam | 144 | +0.3 / +0.9 / +2.2 / +2.7 | 14 % | 1 % | 37.9 / 32.1 / 35.9 / 40.0 | 0.95 |

- **Lateness.** No tracked departure leaves more than 1 min early in any meaningful share (0–1 %). Lateness barely depends on semester status: in-semester median +0.5, p90 +1.2; temporary schedule +0.5, +1.6. A few Sarı-Kırmızı departures have a longer tail, e.g. p90 +2.3 min at 10:40, +2.0 at 16:40 and +1.8 at 13:20, against +0.6 to +1.0 for most.
- **Duration by regime.**
  - Sarı-Kırmızı: 32.7 min in semester (p10–p90 29.2–37.6), 26.6 min out of semester on the default schedule (24.1–29.4), 27.5 min on the temporary schedule (25.6–29.8).
  - Kahverengi 11.2 → 9.5 min, Lacivert 20.3 → 17.5, Mor 27.0 → 24.0–24.2.
- **Selection bias.** The late-departure tail is probably understated. The 57 complete archive trips on departures with no history trip leave at median +0.7 but p90 +7.3 min.

### Historical median profile vs timetable [Historical median profile vs timetable]

- **Profile.** For each training trip, record the minutes from its scheduled departure until it reaches each 100 m of the path and each stop. Take the median per (line, scheduled departure hour); a key with fewer than 8 trips falls back to the line-wide median.
- **Prediction.** Invert the median to get position at minute m. Arrival at a stop = scheduled departure + median time to that stop. This includes typical departure delay.
- **Evaluation.** All predictors are scored on the same test trips with the same metrics.

**A. Test Spring 2026 semester** (2,583 trips).

| predictor | position (m): median / p75 / p90 / p95 | arrival (min): median / p75 / p90 / p95 | trip-minutes within 500 m / 1 km | arrivals within 2 / 3 min |
|---|---|---|---|---|
| timetable | 506 / 1,084 / 1,715 / 2,091 | 1.7 / 3.5 / 5.5 / 6.6 | 49 % / 73 % | 56 % / 69 % |
| profile trained Fall 2025 (in semester → in) | 288 / 674 / **1,157** / 1,506 | 1.0 / 2.1 / **3.4** / 4.3 | 66 % / 87 % | 74 % / 87 % |
| profile trained 2026-06-20..09-13 (out of semester → in) | 489 / 1,254 / 2,090 / 2,636 | 1.6 / 3.7 / 6.0 / 7.6 | 50 % / 68 % | 56 % / 68 % |

- **Fall profile by line**, p90 position / arrival, timetable → profile:
  - Sarı-Kırmızı: 1,839 m / 6.0 min → 1,155 m / 3.5 min.
  - Kahverengi: 859 / 2.8 → 601 / 1.8.
  - Mor: 1,373 / 3.7 → 1,191 / 3.1.
  - No gain on Lacivert (1,107 → 1,178 m), Gri Ring Sabah (1,438 → 1,494 m) or Gri Ring Akşam (1,099 → 1,211 m).
- **By minute**, the Fall profile halves the median at 20–24 min: 1,001 → 495 m, p90 1,853 → 1,244 m.
- **Summer profile** runs ahead of Spring buses (signed +473 m, +1.6 min). 332 test trips had no (line, hour) key in it and used the line-wide fallback.

**B. Test 2026-08-01..09-13** (out of semester, Temporary schedule; 499 trips: Sarı-Kırmızı 359, Mor 104, Gri Ring Sabah 36).

| predictor | position (m): median / p75 / p90 / p95 | arrival (min): median / p75 / p90 / p95 | trip-minutes within 500 m / 1 km | arrivals within 2 / 3 min |
|---|---|---|---|---|
| timetable | 934 / 2,021 / 2,812 / 3,284 | 3.0 / 6.7 / 8.9 / 9.9 | 33 % / 52 % | 40 % / 50 % |
| profile trained Fall 2025 (in semester → out) | 586 / 1,317 / 1,994 / 2,409 | 2.1 / 3.9 / 5.7 / 6.7 | 46 % / 65 % | 49 % / 64 % |
| profile trained 2026-06-20..07-31 (out of semester → out) | 222 / 549 / **987** / 1,300 | 0.8 / 1.5 / **2.5** / 3.2 | 72 % / 90 % | 84 % / 94 % |

- The Fall profile helps Sarı-Kırmızı: p90 3,068 → 1,990 m.
- It is **worse than the timetable** for Mor (1,252 → 1,779 m) and Gri Ring Sabah (1,867 → 2,592 m).

**C. Adjacency control: test late Spring 2026-04-16..06-19** (1,273 trips).

The summer-trained profile in B was trained on the weeks just before its test period. C checks how much training-period adjacency helps within the semester regime.

| predictor | position p90 (m) | arrival p90 (min) |
|---|---|---|
| timetable | 1,833 | 5.9 |
| profile trained Fall 2025 | 1,182 | 3.5 |
| profile trained early Spring 2026-02-16..04-15 | 1,122 | 3.3 |

Adjacency adds only ~5 % within a semester. The big gaps are between semester regimes, not between months.

### Sensitivity: adding ring_archive [Sensitivity: adding complete ring_archive trips]
- Of 2,947 archive trips, 65 pass the same QC and 59 match a Departure (outside holidays and logger downtime). 57 of those are on departures with no history trip.
- These archive-only trips are worse: position p90 2,774 m, arrival p90 8.8 min.
- Adding them to history moves the pooled baseline only from 1,986 → 1,998 m p90; arrival p90 stays at 6.4 min.

## Relation to the map Notes and known facts

- **Contradiction: gray trips are not always #737373.**
  - Temporary-schedule weekends have logs on 14 service days, 2026-07-19 → 09-13. On those days upstream coloured gray trips #FFFF57 or #FF0000 by day and #9600CD in the evening. Zero #737373 rows exist in either table between 2026-07-13 and 09-13 (`scripts/check_logger_artifacts.txt` section 3).
  - 48 complete history trips are yellow/red-coloured Gri Ring Gündüz trips (fixed by geometry here).
  - All 34 purple-coloured weekend trips are in ring_archive.
    - 32 start at exactly a gray departure − 8 min (18:30, 20:30, 22:30 or 23:30); the other 2 start within 2 min of one.
    - 3 are garage-only.
    - The remaining 31 cover 54–58 % of the gray path before the trip is cut, which is just short of or at A1 Kapısı (55 % of Gri Ring Akşam, 58 % of Gri Ring Sabah).
    - They are gray trips cut short, so no Gri Ring Gece (Akşam) trip and no 18:30 Gündüz trip in the temporary period is scorable.
  - So the Note "Gri Ring Sabah and Gri Ring Akşam share #737373 but are separated by schedule" holds for the Default schedule only. Colour alone mis-assigns lines under this Temporary schedule.
- **Not a contradiction, but unverifiable here: "Departures are never cancelled".**
  - The Mor Ring 00:30 departure has 1 logged trip in the whole year (history, 0 in archive).
  - Mor trips starting at 23 h: 240. Whether the 00:30 departure runs untracked or the legacy logger misses it is unknown.
- **Consistent with the Notes:** 132 otherwise well-fitting history trips (2 % of 6,259) have a gap over 300 s between fixes, in line with "losing tracking mid-trip is rare".
- **Refinement of a known fact.** The rows don't stop exactly 2026-01-19..02-15. There are zero rows 2026-01-18..02-07. A sparse, archive-only restart follows on 02-08 and 02-11..15, at a different poll cadence. Within-trip poll gaps are a median 11 s in Nov 2025–Jan 2026 but 16–19 s (p90 31 s) in every other month.
- **Independent agreement with the ghost-bus-frequency research** (branch `research/ghost-bus-frequency`): the departure − 8 min garage fragments, the gray colour mislabelling on temporary-schedule weekends, the downtime dates, and Mor 00:30 being essentially never logged all reproduce in this extract (`scripts/check_logger_artifacts.txt`).

## Caveats and confidence

- **Confidence: high** for the timetable-only numbers on tracked trips.
  - Geometry: stops sit ≤ 8 m from their line.
  - Projection check: p90 21 s. Matching is unambiguous.
- **Confidence: medium** for the profile comparison: one simple method, one split per experiment, small out-of-semester samples for some lines (Kahverengi 24, Lacivert 22, Gri Ring Akşam 15 trips).
- **Only tracked, cleaned trips are scored.** Ghost-bus departures could behave differently, e.g. if tracker failures correlate with particular vehicles or days; this can't be measured from the logs. The cleaner removed unusually long or off-campus trips, which biases the tails low; the archive check suggests the effect is small on pooled percentiles.
  - Untracked departures are common. The ghost-bus-frequency research puts them at ~31 % of departures, clustered by vehicle and day, so the scored trips are a large but not random sample.
- **Poll cadence varies by month** (median 11 s in Nov–Jan, 16–19 s otherwise). At minute resolution this should not matter, but arrival times carry ±15 s of sampling noise in the slower months.
- **Pooling weights longer trips.** Trip-minutes are pooled, so longer trips weigh more, and Sarı-Kırmızı is 61 % of trips.
- **The route loops back to its start.** Along-route error near the end of a line can be large while the straight-line distance is small.
- **"Arrival" is approximate.** It means passing 25 m before the stop's position, not door opening. The first/last ~160–200 m of each trip are extrapolated at 4 m/s.
- **Departure delay is measured at 300 m**, so a long dwell right after leaving the first stop counts as lateness.
- **havacilik** stop placement is ambiguous by one 300 m pass. Arrival errors at that stop carry up to ±1 min of definitional noise.
- **Breakdowns overlap.** Hour, weekday/weekend and line are confounded. Month and semester status are confounded with the Temporary schedule from July.
- **Experiment B** straddles the 07-13 switch to the Temporary schedule in its training window, and that window includes the 07-06..12 logging blank. Its test set has no Gri Ring Gece trips (all were cut short, see above).

## Suggested new questions for the map

1. Should the new logger and matcher assign a trip's Line from geometry and schedule rather than upstream `clr`? Upstream mislabels gray trips under the 2026 summer Temporary schedule. Relevant to ticket 01 and the logger.
2. The Temporary schedule has no weekday/weekend rule. The data implies gray lines ran weekends only and Sarı-Kırmızı and Mor weekdays only. Does the schedule-file shape (ticket 04) need a per-line day rule inside temporary schedules?
3. Is the Mor Ring 00:30 departure real and driven? It has one logged trip in a year.
4. Should the predictor key its history on semester status (Sarı-Kırmızı trips take 16–19 % less time out of semester), and how should the first days after a regime change be handled before any in-regime history exists?
5. Legacy import (ticket 08) should know three things about how the legacy logger cuts trips:
   - It starts trips ~160 m past the first stop.
   - It keeps them open while the Vehicle idles at the last stop.
   - It stores the drive out of the garage before a departure as separate short trips, which go to ring_archive. 2,215 fragments start at exactly departure − 8 min, with a median 60 % of fixes inside the garage polygon and a median length of 8.3 min. On temporary-schedule weekend evenings the garage run and the gray trip share one trip_id and are cut near A1 Kapısı.

   Does the import need to rebuild trip boundaries?

## Reproduce

```sh
DIR=.scratch/ring-tracker-v1/research/timetable-baseline-accuracy
python3 -m venv venv && venv/bin/pip install numpy
LEGACY_DATABASE_URL=... DATA_DIR=./data zsh $DIR/extract.sh        # read-only SELECTs, ~73 MB, not committed
venv/bin/python $DIR/geom.py > $DIR/geometry.txt                  # stop placement check
venv/bin/python $DIR/project.py data/history.csv data/history.pkl  # ~1 min
venv/bin/python $DIR/project.py data/archive.csv data/archive.pkl
venv/bin/python $DIR/check_projection.py data/history.pkl > $DIR/check_projection.txt
venv/bin/python $DIR/analyze.py data > $DIR/results.md
venv/bin/python $DIR/qc.py data/history.pkl data/archive.pkl > $DIR/qc.txt
venv/bin/python $DIR/check_logger_artifacts.py data > $DIR/check_logger_artifacts.txt
```

Extract taken 2026-09-13 ~18:10 Europe/Istanbul; the legacy logger was still writing, so later extracts will have a few more trips.
