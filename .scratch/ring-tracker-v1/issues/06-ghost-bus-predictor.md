# Which ghost-bus predictor, and what accuracy is good enough?

Type: grilling
Status: resolved
Blocked by: 02, 03

## Question

Given how common ghost buses are and how the timetable-only baseline performs, which predictor should v1 use to place ghost buses and estimate arrivals?

- Which approach, and what accuracy bar must it clear in a replay against the legacy logs before shipping?
- Are holiday logs excluded from the data it learns from, or kept with a holiday flag?
- What uncertainty does the predictor hand to the map?
- Should history be kept separately for in-semester and out-of-semester periods? A profile trained on a different kind of period can do worse than the timetable, and out-of-semester trips are faster.

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **The stop minutes were guesses.** The `mins` in `lines.json` were the user's estimates, not measurements, and they've been removed. The timetable baseline in [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md) used them. So "the timetable runs too slow" (Sarı-Kırmızı 31.8 min against a timetabled 37.9) measures those guesses, not a published timetable. Any stop timing the predictor needs has to come from the logs.
- **Mor Ring's 00:30 has no tracked history.** It runs every weekday night, but upstream never lists it: it was logged on 1 of 193 nights. It is a ghost bus every time, so the predictor has nothing from that departure to learn from. The schedule file lists it like any other departure, with no "never tracked" flag.

From [What should the new logger store?](05-logger-storage.md):

- **What history looks like.** Trips are derived nightly, one per departure, with a status: tracked, ghost bus or blind.
  - Blind departures overlapped a logger or upstream outage, so they aren't evidence of a ghost bus.
  - Tracked trips have `plate`, `started_at`, `finished_at` and an end (arrived or lost).
  - Stop passages give when each trip reached and departed each stop, interpolated along the route; at the first stop only when it departed ([What is a trip's stop passage at its first stop?](26-first-stop-passage.md)). That's the stop timing this ticket needs.
  - Nothing derived exists for today until the nightly run.
- **Holidays and `unknown` days have no trips.** Their observations are kept, and the derivation can be extended if the predictor wants them.
- **Assigned buses (live only, draft rules, not decided).** Upstream lists a vehicle about 8 min before the departure it expects it to drive, so a departure can be known to have a working bus before it leaves.
  - A listing gets the departure due at `listed_at` + 8 min ± 1 in our timetable. Upstream's phantom Sarı-Kırmızı 17:00 listing, at about 16:52, gets nothing.
  - It loses the departure if the vehicle is still in the garage 3 min after departure time, or hasn't started by the end of the window.
  - The vehicle that starts a departure drives it, assigned or not. If two are assigned one departure, the first to start drives it.
  - After a blind spot, a plate listed before it keeps its assignment. A plate first seen after it gets none.
  - **Gap in the signal:** a vehicle driving back-to-back trips is never assigned its next departure, because upstream doesn't list it again. That was 1,020 of 2,277 matched spring trips. So a departure with no assigned bus isn't necessarily a ghost bus, and how strong that signal is hasn't been measured.

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **An assigned bus that leaves for another service keeps its departure until the window closes.** The draft rules only take it away while the bus is still in the garage.
  - In Nov 2025–Jan 2026, 06 GE 5352 ran a temporary extra service at about 17:00, with its own route and Sarı-Kırmızı's color. Whether upstream listed it is unknown.
  - If it was listed at ~16:57, the draft rules give it the 17:05. It isn't in the garage 3 min after departure time, so the 17:05 becomes a ghost bus only at 17:15.
  - Followed up in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md).

## Answer

v1 uses one predictor for tracked buses and ghost buses. It learns stop-to-stop travel times from past tracked trips. Its estimates show for every line and semester status with at least 30 scored trips in a replay against the logs, and a range more than 6 min wide is marked. Fix-gap measurements, scripts and outputs: [`assets/ghost-bus-predictor/`](../assets/ghost-bus-predictor/).

### How it estimates

- **Two starting points, one predictor.**
  - A departure no vehicle has started is counted from its departure time, before that time and once it is a ghost bus. While it is due, it is counted as if the bus departed now: the time now plus the profile's median time from the first stop to the stop.
  - A tracked trip is counted from its latest fix, read along the profile from its position on the route ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
- **Travel-time profile.** From stop passages it learns how long trips take between stops. The median is the estimate. The range is the past trips' p10–p90, stretched by the pace for a tracked bus and scaled per line, semester status and horizon so it holds about 80% of arrivals ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). A position between stops is placed along the route geometry.
- **Split by semester status.** In semester and out of semester are learned separately, using `data/semesters.json`.
  - Out of semester pools default-schedule days outside semesters, summer school and semester breaks.
  - A profile from the other status can do worse than the timetable (see [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md)).
- **Which past trips count.** Trips of the same line and semester status from the last 182 days that departed within ±30 min of this departure ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
  - If fewer than 8 of the line's trips in that status fall in the last 182 days, all history counts.
  - With fewer than 8 trips within ±30 min, the window widens to the 8 trips nearest in service time.
  - If the line has none in that status, the departure has no profile. It gets no estimate and the replay doesn't score it.
  - Mor Ring's 00:30 is never tracked, so its window always widens.
- **No same-day adjustment from other vehicles' trips** ([Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md)).
- **A tracked bus's remaining profile is stretched by its vehicle's own pace**: this trip so far and the vehicle's earlier trips that service day, shrunk towards its pace over the 7 service days before ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)).

### What it learns from

- **Tracked trips only.** Ghost buses and blind departures teach it nothing.
- **No holidays or `unknown` days.** They have no trips, and no flag is kept.
- **Lost trips** count up to the moment they were lost.
- **Departure lateness is kept.** Profiles run from the departure time, not from when the bus actually left. An unstarted departure's estimate therefore includes the usual late start.
- **Unreliable stop passages are dropped.**
  - Repeated rows of the same fix are merged first.
  - A passage is dropped if the gap between the two fixes around it is over 60 s. The trip's other passages stay.
- **The last stop uses the trip's arrival time**, not an interpolated passage. Arrival is the first fix back within 200 m of the first stop, from [What should the new logger store?](05-logger-storage.md).
- Everything else about legacy rows (`ring_archive`, restarts) is for [How do the legacy logs get into the new schema?](08-legacy-import.md).

### Ghost buses, live

- A departure no vehicle has started is a ghost bus once its departure time has passed, unless a vehicle is expected to drive it. While one is, the departure is due, for at most 3 min, on every line ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). A start always wins, so a late start turns a ghost bus back into a tracked one.
- The expected vehicle is the departure's assigned bus or a continuing bus ([What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md), [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md)). It decides what the departure's rows say and whether the departure is due.
- How often a ghost bus turns out wrong is in [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).

### What the map gets

- A tracked or ghost-bus estimate comes with its range. A departure that is not departed or due gets none.
- For a ghost bus's position the range is a stretch of route. For an arrival it's a time range.

### What shows

- **Replay.**
  - The replay walks forward through the logs, predicting each test day from earlier days only.
  - Tracked trips are scored as if their tracker died at departure, on arrival error at each stop.
  - It reruns every night over the last 365 days ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).
- **At least 30 scored trips per line and semester status** ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)).
  - The count is every trip the replay scores in the last 365 days, over all weeks. A line and status starts showing at 30 and stops only under 20.
  - With fewer it shows no estimates, ghost or tracked. A ghost bus gets no pin, and the map says the departure is running, position unknown. A tracked bus shows how many stops are left instead. Live pins always stay.
- **No accuracy bar.** With 30 scored trips, every estimate shows. A range more than 6 min wide is marked with a "!" ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).
- **Position error isn't scored.** The position range shows riders how unsure a ghost bus's position is.

### Facts behind it

From fix gaps in the legacy logs, over 5,757 trips and 312K passages ([fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md)):

- **Legacy rows aren't one per fix.** 27% repeat the previous row's position. Checked against `fix_ts`, 99.8% of those are the same fix served again. The "fast" Nov–Jan cadence was this: one fix rewritten every 11 s.
- **While driving, merged fixes are at most 31–34 s apart** (p99, in every period). A gap over 60 s is almost always a silent tracker, a logger outage, or fixes dropped for being off the route.
- **What 60 s costs.** At intermediate stops it drops 0.38% of passages and touches 4.3% of trips (45 s would drop 0.60% and touch 7.9%).
  - For the gaps kept, the worst-case error is 37 s (p90).
  - Re-interpolating densely tracked passages from sparser fixes gave p99 about 20 s, unless over 30 s of dwell hid inside the gap.
- **Leaving after a long dwell is fine.** A still tracker reports within one normal interval of moving (29 / 31 s, p50 / p90), so "left" times need no special rule.
- **The last stop is different.** The bus waits p50 112 m short of the end, so 16.8% of last-stop "reached" passages have a gap over 60 s, mostly Mor and Lacivert.
- **Off-route fixes.** 16–20% of gaps over 60 s come from fixes about 190 m off the route, mostly Sarı-Kırmızı around `isBank` and `havacilik`. Follow-up: [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md).
- **One vehicle stands out.** 06 DV 5326 has 55 of the 142 spring and summer trips with a gap over 60 s at an intermediate stop.
