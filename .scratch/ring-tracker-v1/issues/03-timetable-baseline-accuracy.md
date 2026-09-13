# How accurately does the timetable alone place a bus?

Type: research
Status: resolved

Findings: branch `research/timetable-baseline-accuracy`, file `.scratch/ring-tracker-v1/research/timetable-baseline-accuracy.md`

## Question

If a tracked trip's tracker had died at departure, how far off would a timetable-only guess be? How much room is there for a smarter predictor?

- For tracked legacy trips on days that aren't holidays: place the bus using the scheduled departure time plus the stop minutes in `lines.json`, interpolated along the section geojson. Measure the along-route position error (meters) at each minute of the trip, and the stop arrival time error (minutes) at each stop.
- Break down by line, hour, weekday or weekend, in or out of semester (`semesters.json`), and month.
- How late do trips actually leave, and how much does trip duration vary?
- Rough comparison: does a historical median profile per line, time of day and semester beat the timetable, and by how much? Train it on one part of the year and test it on another.

## Answer

The timetable alone is usable only early in a trip. It runs too slow, and it is much worse outside semesters. A historical profile helps, mostly on Sarı-Kırmızı, but only if it is trained on the same kind of period it predicts. Full findings, scripts and outputs: branch `research/timetable-baseline-accuracy` (commit `135c5c5`), `.scratch/ring-tracker-v1/research/timetable-baseline-accuracy.md`.

- **Overall** (5,895 tracked trips, non-holiday days, pooled over trip minutes): along-route position error is 543 m median and 1,986 m p90. Stop arrival error is 1.8 min median and 6.4 min p90.
- **Error grows with time since departure**:
  - Position p90 goes from 440 m (minutes 0–4) to 3,126 m (minutes 25–29).
  - Stop arrival p90 goes from 1.3 to 9.8 min, roughly 0.25 min per timetabled minute.
- **The timetable is too slow**: buses reach stops a median 1.2 min early.
  - Sarı-Kırmızı takes 31.8 min against the timetabled 37.9 (p10–p90 27.2–36.9), and 26.6–27.5 min outside semesters.
- **By line**: Sarı-Kırmızı is worst (p90 2,137 m / 7.0 min). Kahverengi, Lacivert and Mor sit at 886–1,409 m / 2.8–3.5 min.
- **By period**: semester status dominates. In semester p90 is 1,719 m / 5.5 min; outside semesters 2,850–3,135 m / 8.9–9.9 min. Hour and weekday mostly reflect which lines run.
- **Departures are punctual**: median 0.5 min late, p95 1.9 min, and 1% leave more than 5 min late.
- **Historical median profile vs timetable**:
  - Fall-trained profile tested on spring: p90 drops from 1,715 m / 5.5 min to 1,157 m / 3.4 min.
  - Summer-trained profile tested on spring: worse than the timetable (2,090 m / 6.0 min).
  - For the late-summer test, a fall-trained profile reaches 1,994 m, while a summer-trained one reaches 987 m / 2.5 min.
  - The gain is almost entirely on Sarı-Kırmızı. Training right before the test period only adds about 5%.
- **Caveats**:
  - Only tracked trips are scored, and the cleaner removed unusual trips, so the tails are probably understated.
  - Lines were assigned from route geometry, because summer gray trips carried Sarı-Kırmızı or Mor colors.
  - The out-of-semester samples are small.
