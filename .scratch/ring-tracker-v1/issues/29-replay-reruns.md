# When does the replay rerun, and how does a line near a bar stay put?

Type: grilling
Status: resolved

## Question

Which estimates show is decided by numbers measured on the logs, and history grows every night:

- **The bars**, per line and semester status: ghost-bus arrival p90 ≤ 4 min, tracked arrival p90 ≤ 2 min up to 10 min ahead and ≤ 4 min beyond, from the walk-forward replay ([Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md)).
- **At least 30 scored trips** per line and semester status. Kahverengi, Lacivert and Gri Akşam out of semester have 17–29 today and show no estimates ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)).
- **The range's 72 factors**, per line, status, horizon and end, which need refitting whenever the profile rule changes or history grows ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
- **The 3-min grace** before a ghost bus shows, measured on spring and Summer School 2026 start delays. `departure_delay.py` re-measures it ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)).

Questions:

- **How often does each rerun**: nightly after the derivation, weekly, at the start and end of each semester, or by hand? Does a new result take effect by itself, or after the user looks at it?
- **Lines on the edge.** Gri Sabah out of semester passes the tracked bar beyond 10 min by 0.05 min. In semester its ghost-bus arrival p90 is 3.7 min over all weeks and 4.2 min on tuning weeks. A rerun can flip either, and a line whose estimates come and go day to day would confuse riders. Is there a margin, a minimum time between flips, or none?
- **Which window does a rerun score?** All history, the last 182 days the profile reads, or the last semester of the same status?
- **Which estimate sets the horizon?** The research replays split tracked estimates at 10 min by ticket 06's unpaced estimate. Split by the paced estimate the map shows, Gri Sabah out beyond 10 min fails at 4.06 min.
- **Where do the results live** for the live side to read: a table the nightly run writes, a file in `data/`, or the code?

## Comments

From [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md):

- **History can change under the replay.** A late timetable edit re-derives the past days it touches, and the trips the replay scored on them change or go.
- **2025-09-25..09-28 leave the history.** They are out of semester with no entry, so they are treated as unknown. 2026-06-20..06-30 stays, on a `default: true` entry.

## Answer

**The replay reruns every night and its results apply by themselves. v1 has no accuracy bars: a line and semester status shows estimates once it has 30 scored trips, and a range more than 6 min wide is marked instead of hidden.** The 3-min wait before a ghost bus shows now applies only while a vehicle is expected. Settled over four rounds with the user. Scripts and outputs: [`assets/replay-reruns/`](../assets/replay-reruns/README.md).

### The nightly rerun

- **Every night, after the derivation, by itself.** The map uses the new results from the morning, and nothing waits for the user.
- **From scratch, with the current rules.** A late timetable edit that re-derives past days is picked up with nothing extra. A year of history replays in about 7 s.
- **It scores the last 365 days.** That always holds one summer and both semesters. Older errors drop out, and the results follow the yearly change in rider numbers.
- **It produces three things:**
  - per line and semester status, the count of scored trips and whether estimates show;
  - the range's factors;
  - one measurement of how late buses start, read off the stored trips, for the 3-min wait.

### What shows

- **At least 30 scored trips** in the last 365 days, per line and semester status, as in [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md). With fewer, the line shows no estimates in that status, ghost or tracked.
- **It starts at 30 and stops only under 20.** With a 365-day window the count also falls: next summer, last summer's trips drop out one by one as new ones come in, so a line that gets about 30 a year would go 29, 30, 29 night after night. The record is shorter than 365 days, so this couldn't be replayed.
- **Nothing else hides an estimate.** The ghost-bus bar (arrival p90 ≤ 4 min) and both tracked bars (≤ 2 min up to 10 min ahead, ≤ 4 min beyond) are gone. On a line that shows estimates, every ghost bus has its pin, rows and sheet, and every tracked row shows minutes however far ahead.
- **Counts on 2026-09-13.** In semester every line has 141 or more. Out of semester: Sarı-Kırmızı 682, Mor 183, Gri Sabah 59, Gri Akşam 29, Kahverengi 18, Lacivert 17. The last three show no estimates.

### A wide range is marked

- **A range more than 6 min wide gets a "!" next to it.** One number for every line, for tracked and ghost buses alike.
- **It reads the numbers the rider sees.** "18–24 min" is unmarked, "18–25 min" is marked.
- **Where.** In a stop sheet's row: next to a ghost bus's range, and next to a tracked bus's "usually" range. On a ghost bus's sheet: next to Confidence. Pins don't change: the ghost icon already says the position is a guess.
- **No colour.** Red is Kırmızı Ring's (`#FF0000`) on pins and rows.

How wrong an estimate is, by how wide its range is, over the lines with at least 30 scored trips (`widths.py` → [`out/widths.txt`](../assets/replay-reruns/out/widths.txt)):

| range width | tracked: share of estimates | tracked: arrival error p90 | ghost bus: share | ghost bus: arrival error p90 |
|---|---|---|---|---|
| up to 2 min | 44% | 0.8 min | 16% | 1.1 min |
| 2–4 min | 38% | 1.9 min | 31% | 2.1 min |
| 4–5 min | 10% | 2.9 min | 15% | 2.9 min |
| 5–6 min | 5% | 3.4 min | 13% | 3.5 min |
| 6–8 min | 3% | 4.2 min | 17% | 4.4 min |
| over 8 min | 1% | 5.7 min | 9% | 5.7 min |

- **6 min is where the old 4-min bar sits**, applied to each estimate instead of a whole line.
- **It marks 4% of tracked estimates and 26% of ghost-bus ones.** At 5 min it would be 9% and 39%, at 8 min 1% and 9%.
- **It follows distance.** A ghost bus is marked 0–7% of the time in the first 20 min of its trip, 51% at 20–30 min and 89% beyond 30. A tracked bus is marked 1% of the time under 20 min ahead, 17% at 20–30 and 62% beyond 30.

### Why no bars

- **The error comes from how far the estimate reaches, not from the line.** Ghost-bus arrival p90 is 1.3–1.5 min for stops in the first 10 min of a trip on every line, 2.1–3.0 at 10–20 min, 3.2–4.3 at 20–30 and 4.6–6.4 beyond 30 (`by_distance.py` → [`out/by_distance.txt`](../assets/replay-reruns/out/by_distance.txt)). The gray lines sat near 4.0 because of their mix: a third of Gri Sabah's estimates are for stops over 30 min in, against 16% of Sarı-Kırmızı's and none of Kahverengi's.
- **The range is honest, narrow or wide.** With the factors fitted on all weeks, ranges up to 5 min wide hold 77–80% of arrivals per line and status, and wider ones 75–92%. Fitted on tuning weeks and checked on test weeks, they hold 76–85% for tracked buses and 70–85% for ghost buses; the lowest are Gri Sabah out of semester beyond 10 min (69%, tracked) and Mor out of semester (70–74%, ghost). The one far below, Gri Akşam out of semester at 33–46%, has under 30 scored trips ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
- **A bar would have switched lines off by a hair.** Rerun nightly over all history, three ghost-bus switch-offs happen in the year: Gri Akşam in semester on 2025-11-16..22 and 11-29..30 at 4.01 min, and Gri Sabah in semester on 2026-01-03..02-22 at 4.05 (`verdicts.py` → [`out/verdicts.txt`](../assets/replay-reruns/out/verdicts.txt)). Sarı-Kırmızı in semester would have shown no ghost buses until 2026-03-13.
- **What is lost.** A bar was the only thing that hid a line whose estimates are bad. They now show with a wide, marked range, and the nightly refit keeps that range honest.

### The range

- **Refitted every night** on the scored trips of the same 365 days, over all weeks, and applied with no notification. The odd and even week split of [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md) was for research only.
- **The 10-min split uses the estimate the map shows**, with the pace, not the unpaced one the research split by.

### The 3-min wait

- **Only while a vehicle is expected.** An unstarted departure reads "due" while a vehicle is expected for it, for at most 3 min past its departure time. Otherwise it is a ghost bus: from its departure time when nobody is expected, and from the moment its last expected vehicle is lost when that comes before +3. The details are in [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).
- **Nobody expected almost always means a ghost bus.** Of 4,816 departures in spring and Summer School 2026, 1,216 had nobody expected at the departure time. 1,163 of them never got a start. 50 did, a median 1.0 min after the departure time and at most 4.8 (`no_expected_vehicle.py` → [`out/no_expected_vehicle.txt`](../assets/replay-reruns/out/no_expected_vehicle.txt)).

  | | 3 min for every departure | no wait when nobody is expected |
  |---|---|---|
  | real ghost buses that show from the departure time | 0 of 1,300 | 1,163 of 1,300 |
  | ghost buses shown that a start then replaces | 87 (1.8% of departures) | 134 (2.8%) |
  | minutes a wrong ghost bus is on the map | 119 | 179 |

  - Worst is Sarı-Kırmızı in spring: 30 of 394 such ghost buses are replaced.
  - A "due" row counts minutes as if the bus departed now, so those 1,163 ghost buses used to drift later for 3 min and then jump back.
- **3 min still fits when a vehicle is expected.** Wrong-ghost minutes plus the minutes a real ghost bus shows late: 540 at 2 min, 527 at 3, 607 at 4.
- **It is a fixed number that only the user changes.** The nightly run stores one measurement: over the last 365 days, among tracked trips, the delay after the departure time within which 19 in 20 started. It is one query over the trips' stored `started_at`. On the logs that is 2.3 min (2.2 in spring, 2.8 in Summer School), which rounds up to 3. When it rounds up to anything else the user gets a notification. That is a recommendation, and the wait stays as it is until the user changes it.

### Where the results live

- **One Postgres table that the nightly run rewrites.** How the live side picks it up is for [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md).
- **One ntfy message**, on the channel of the timetable reminder ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)), sent only when:
  - a line and semester status starts or stops showing estimates, with its trip count;
  - the late-start measurement rounds up to something other than the wait in use.
- No page shows the results in v1.

### Rejected

- **Rerun by hand, or nightly with changes waiting for approval.** Lines under 30 trips would wait for the user, and so would every rule change.
- **Scoring all history.** Old errors never leave: Sarı-Kırmızı in semester is 3.7 min over all history and 3.2 over its last 182 days.
- **Scoring the last 182 days.** Out-of-semester trips age out during a semester, so every summer starts with no estimates. In 2026 it took 5 days (Sarı-Kırmızı), 4 weeks (Mor) and 7 weeks (Gri Sabah) to reach 30 trips.
- **Scoring only the current semester or break.** Every line goes dark at each semester's start: 1–2 weeks on most lines in Spring 2026, 3 on Gri Sabah, 7 on Gri Akşam.
- **Keeping the bars with a margin, or raising them to 5 min.** A bar that stops only 0.2 min over would have removed all three switch-offs, and at 5 min the gray lines never fail. Both still judge a whole line by its far stops.
- **No cushion on the 30 trips, or counting them over all history.**
- **A wait that adjusts itself.** It is harder to explain than one that is briefly wrong.
- **Measuring late starts only among departures that had an expected vehicle.** Who was expected is live state and isn't stored, so the nightly run would have to replay the expected-vehicle rule over a year of listings. It gives the same 2.3 min.

### What changes elsewhere

- **The bars leave** [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md), [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) and [How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md). "Running · position unknown" and "N stops away" now read only on a line with under 30 scored trips.
- **The wait is rewritten** in [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md), and where [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md) puts a departure back to unstarted.
- **The research replays** ([Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md), [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)) judged their settings against the bars. Their numbers stand; nothing in v1 is hidden by them.
