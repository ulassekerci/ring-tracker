# Stop waits: does a fix that shows the bus waiting change when it departs?

Research for [73: Comparing ways to predict how long a bus waits at a stop](../issues/73-comparing-ways-to-predict-waits-at-stops.md).

## Answer

**Yes. Ticket 72 alone is not enough.** A fix at speed 0 inside a stop's 80 m should set that stop's departed time from past trips, and the stops after it should move by the same amount.

- **The rule.** Take this bus's reached time at the stop. From the departure's profile trips, keep those whose 80 m at this stop took longer than the bus has been there so far. The departed time is the reached time plus the 70th percentile of how long those took. With under 5 such trips, the pin waits 10 s past the fix.
- **The gain, on held-out weeks.** Against ticket 72, the pin is off by 32.0 m on average instead of 42.4 m. It goes back more than 10 m on 21.1% of fixes instead of 32.6%. Forward jumps over 50 m stay about the same: 15.9% instead of 15.4%.
- **Why 72 falls short.** Ticket 72 counts a fix inside a stop's 80 m as if the bus were driving through it at an even pace. A bus standing at the stop is taken to be halfway through its usual wait, so its pin departs about 5 s after the fix. Its next fix comes about 15 s later, often with the bus still there. From a fix at 0 at a stop, the pin goes back more than 10 m at the next fix 60% of the time.

## The data

- **Speeds exist from 2026-10-13**, the new logger's first poll. Imported legacy rows have no speed at all. That gives 7 weeks: 1,374 tracked trips and 130,877 pairs of a fix and the fix after it, all in semester. Out-of-semester service can't be checked yet.
- **No fix has gone without a speed** since the new logger started: 0 of 150,983 observations, and 0 of 132,251 kept fixes on tracked trips.
- **A waiting bus's fixes say exactly 0.** Speeds are whole numbers, and no fix has a speed between 0 and 4 km/h. 39.6% of kept fixes are at 0. 86.9% of those are inside a middle stop's 80 m along the path. Almost all the rest are queues or junctions just before a stop, such as 60 m before Teknokent.
- **Trackers send a fix when a bus stops.** Of stop passages whose 80 m took 15–25 s, 99.7% have a fix at 0 inside the 80 m. It comes a median 5 s after the bus reached the stop. Under 15 s, only 18% do, so a bus that drives through is rarely called waiting.
- **Half the time trackers also send a fix as the bus moves off.** In 51% of waits, the fix after the last 0 is at 4–8 km/h and still inside the 80 m. The bus then departs a median 4.7 s later (p90 7.2 s).
- **The first fix past the stop comes late.** It comes a median 17.6 s after the bus departed (p90 26 s), and 132 m past the departed mark. This is the reason ticket 72 gives against holding the pin, and the record confirms it.
- **Fixes come about every 17 s** (p90 30 s), and every 15 s from a fix at 0 at a stop (p90 31 s).

Output: [speeds.txt](stop-waits/out/speeds.txt), [departing.txt](stop-waits/out/departing.txt).

## The replay

For each version, the pin is placed from each kept fix of a trip at the time of the trip's next kept fix. It is then compared with that fix along the path. The replay reuses the backend's own code for profiles, the pace, `departedFrom` and ranges, and the page's own `placeAt` from `apps/web/src/live/place.ts`. So "v72" is exactly what is built, and "before72" is `place.ts` from before commit 99268b8. Profiles come from earlier days only, and the pace reads the vehicle's trips that day and the 7 days before, as the nightly replay does.

- **back10**: the pin is more than 10 m ahead of the next fix, so it goes back.
- **fwd50**: the pin is more than 50 m behind it, so it jumps forward.
- **Around a stop**: the fix or the next one is inside a middle stop's 80 m.
- **Waiting**: the fix is inside a middle stop's 80 m along the path, before its departed mark, at speed 0. That is 45,468 of the 130,877 fixes, about a third.
- **Departs off**: when the pin passes the stop's departed mark, against when the bus really did.

Anything tuned was tuned on odd ISO weeks (43, 45, 47, 49) and judged on even ones (42, 44, 46, 48). Both halves agree to within about a metre and a point throughout.

### Every version, even (held-out) weeks

All fixes, and fixes around a stop:

| version | all: mean m | p90 m | back10 | fwd50 | around a stop: mean m | back10 | fwd50 |
|---|---|---|---|---|---|---|---|
| before ticket 72 | 46.6 | 105.2 | 43.2% | 9.3% | 48.4 | 47.0% | 5.6% |
| **ticket 72 alone** | 42.4 | 93.1 | 32.6% | 15.4% | 42.3 | 32.7% | 13.4% |
| hold on at the stop until a fix is past it | 48.4 | 123.3 | 26.3% | 20.9% | 48.6 | 24.5% | 18.9% |
| waiting fix holds the pin 5 s past it | 41.3 | 90.5 | 30.8% | 16.0% | 40.8 | 30.1% | 14.1% |
| waiting fix holds the pin 10 s past it (the ticket's) | 39.7 | 89.1 | 25.8% | 19.8% | 38.6 | 23.3% | 19.5% |
| waiting fix holds the pin 20 s past it | 39.9 | 114.6 | 18.1% | 22.2% | 38.8 | 12.7% | 22.7% |
| waiting fix holds the pin 30 s past it | 41.1 | 120.1 | 15.4% | 22.3% | 40.5 | 9.1% | 22.9% |
| past trips' median, line's trips (the ticket's) | 33.8 | 78.3 | 26.9% | 13.5% | 30.5 | 24.8% | 10.8% |
| past trips' median, profile's trips | 33.5 | 77.8 | 26.7% | 13.8% | 30.1 | 24.5% | 11.3% |
| past trips' median, near the stop straight-line | 35.6 | 81.8 | 28.0% | 13.8% | 32.9 | 26.3% | 11.1% |
| past trips' 70th percentile, line's trips | 32.4 | 77.8 | 20.9% | 15.9% | 28.5 | 16.6% | 14.1% |
| **past trips' 70th percentile, profile's trips** | **32.0** | **77.3** | **21.1%** | **15.9%** | **27.9** | **16.8%** | **14.1%** |
| the same, plus a moving-off fix departs 8 s later | 30.9 | 74.8 | 21.6% | 14.3% | 26.5 | 17.6% | 11.9% |
| the same 70th percentile, any fix in the 80 m (no speed used) | 34.0 | 83.6 | 20.4% | 17.4% | 30.7 | 16.0% | 16.2% |

Every version that changes a departed time also moves the stops after it by the same amount, unless the table says otherwise. Full tables, including odd weeks, versions without that move, 3/5/8-trip fallbacks and 0.6/0.8 shares: [replay.txt](stop-waits/out/replay.txt), [replay-round2.txt](stop-waits/out/replay-round2.txt), [replay-round3.txt](stop-waits/out/replay-round3.txt).

From a waiting fix:

| version | mean m | back10 | fwd50 | departs off, p50 | p90 | >10 s early | >10 s late | next stop arrival, p50 off | bias |
|---|---|---|---|---|---|---|---|---|---|
| before ticket 72 | 74.7 | 75.0% | 2.0% | 8.4 s | 26.2 s | 43.7% | 0.0% | 7.7 s | −3.3 s |
| **ticket 72 alone** | 59.0 | 60.3% | 9.9% | 6.6 s | 19.3 s | 25.8% | 4.7% | 7.7 s | −3.3 s |
| hold on until a fix is past it | 58.8 | 46.0% | 15.0% | 8.9 s | 24.3 s | 3.0% | 42.3% | 7.7 s | −3.3 s |
| hold 10 s past the fix | 51.1 | 40.4% | 22.9% | 7.9 s | 16.6 s | 17.4% | 12.5% | 8.0 s | +1.3 s |
| past trips' median, line | 33.8 | 43.5% | 4.3% | 3.9 s | 13.1 s | 13.1% | 2.7% | 5.7 s | +0.3 s |
| **70th percentile, profile** | **28.4** | **26.6%** | **11.5%** | **5.2 s** | **13.7 s** | **7.2%** | **13.0%** | **6.8 s** | **+3.8 s** |

At stops where this trip's 80 m took over 40 s (3,551 waiting fixes), the winner is off by 61 m on average against ticket 72's 116 m. It goes back on 44.6% against 59.6%.

### Better ideas the record suggested

- **A later share than the median.** The median leaves the bus still at the stop half the time at the next fix. Shares of 0.5, 0.6, 0.7 and 0.8 were tried on odd weeks, and 0.7 gives the lowest mean distance (31.5 m against 33.2, 32.0 and 31.9). Even weeks agree.
- **A fix that shows the bus moving off.** This is a fix over 0, still inside the 80 m, whose previous fix was at 0 at the same stop. Taking the bus as departing 8 s after it cuts forward jumps by about 1.6 points and the mean by 1.1 m. It adds about half a point of going back. With 5 s, it cuts forward jumps by 5 points but adds 3 points of going back. It is a second rule for a small gain, so it is left out of the winner. It could be added later on its own.
- **Not used**: holding for a fixed time. Every hold trades going back for forward jumps one for one, and none comes near the past-trips rule.

## What a winning version must also settle

- **The stops after it move by the same amount.** The winner moves a stop's departed time a median 7 s later than ticket 72's (p10 2.7 s earlier, p90 17.4 s later). Moving the stops after by that much changes the error at the next stop from 7.7 s to 6.8 s (p50). The bias goes from 3.3 s early to 3.8 s late, and the p90 at all later stops stays at 130 s. Moving them by half instead lands in between and gains nothing. Without moving them, the pin's mean is 0.8 m worse, though it goes back 0.8 points less. Every new fix of a waiting bus already moves its estimates later, and the rule adds the 7 s on top.
- **The ranges move with them, and need no change.** A range is built outward from its estimate, so it moves with it. At stops after a waiting fix, ranges hold 74.9% of arrivals instead of 75.6%.
- **The nightly replay doesn't need to see it.** Range factors were fitted on these 7 weeks of tracked estimates, once from ticket 72's and once from the winner's. Up to 10 min ahead, they change from 1.045/0.918 (low/high) to 1.121/0.823. Beyond 10 min, they change from 1.067/0.899 to 1.094/0.880. But ticket 72's factors still hold 80.0% and 79.9% of the winner's arrivals. So the nightly replay can stay as it is, and `trip_fixes` needs no speeds. If the replay should score the rule anyway, `trip_fixes` would need a speed per fix, and the record has speeds only from 2026-10-13.
- **"Near a stop" is along the line's path**, inside the stop passage's 80 m and before the departed mark. Straight-line within 40 m adds about 1,300 fixes. It also picks the wrong stop on out-and-backs: later-stop arrival p90 goes from 130 s to 181 s, and every pin measure gets worse.
- **Count the departure's profile trips.** The profile's trips and all of the line's trips in the same semester status over 182 days score within half a metre overall. The profile does better at long waits (61 m against 68 m) and uses trips the backend already holds per departure. With under 5 trips left, the pin waits 10 s past the fix. That happened on at most 1,087 of 45,468 waiting fixes (2.4%) with either pool. 3, 5 or 8 trips made no difference.
- **A fix with no speed counts as not waiting**, so it keeps ticket 72's times. No live fix has lacked a speed since 2026-10-13. As a check, applying the rule to every fix in the 80 m whatever its speed is worse: 34.0 m mean and 17.4% forward jumps, against 32.0 m and 15.9%.
- **Ghost buses**: a ghost bus that never started is unchanged. One that lost its tracking keeps the estimates of its last fix, the rule included.

## Surprises

- **Ticket 72 made forward jumps worse.** Overall, it cut going back from 43% to 33% but raised forward jumps from 9% to 15%, with the mean only 4 m better. The winner keeps 72's forward jumps and cuts going back by another 11 points.
- **Speed matters less than the conditioning.** Most of the gain comes from asking how long buses that have already waited this long go on waiting. Ticket 72 instead reads the fix's place inside the 80 m as a share of the usual wait. Speed adds about 1.5 m mean and 1.5 points fewer forward jumps over the same rule (line's trips) applied to every fix at a stop.
- **Waiting fixes are a third of all fixes**, because trackers report when a bus stops.

## Follow-up: do 2-door buses wait longer?

**Answer: not enough to add doors to the rule.** 2-door buses do take about 3 s longer at a stop, and the rule's own filter doesn't remove that. But pooling past trips by door count barely moves the pin. It also mostly trades going back for forward jumps on 2-door buses, which a later percentile already does.

`data/vehicles.json` has six 2-door buses: four Mercedes-Benz Intouros and two Otokar Kent Us. It has six 3-door buses: four Otokar Kents, a Conecto and an O302T. Every tracked plate is listed there.

### Raw: how long the 80 m takes

These are in-semester tracked trips from 2026-06-03 to 2026-12-02: 627 trips on 2-door buses and 1,578 on 3-door buses. "Waited" means the passage took longer than that, which is the filter the rule applies. Full tables per line: [doors.txt](stop-waits/out/doors.txt).

| already waited | 2 doors: p50 | p70 | p90 | 3 doors: p50 | p70 | p90 | p70 gap | p70 gap, stop by stop |
|---|---|---|---|---|---|---|---|---|
| 0 s | 22.8 | 29.0 | 44.1 | 20.7 | 26.4 | 38.1 | 2.6 s | 3.1 s (2-door slower at 54 of 60 stops) |
| 5 s | 22.8 | 29.1 | 44.2 | 20.8 | 26.5 | 38.2 | 2.6 s | 3.1 s (54 of 60) |
| 10 s | 24.7 | 31.0 | 46.6 | 23.0 | 28.5 | 40.2 | 2.5 s | 3.7 s (53 of 58) |
| 20 s | 28.8 | 35.4 | 51.7 | 27.7 | 33.0 | 45.2 | 2.3 s | 4.2 s (47 of 52) |
| 30 s | 39.3 | 47.1 | 63.1 | 37.5 | 43.0 | 55.0 | 4.0 s | 7.0 s (31 of 32) |

- **"Stop by stop"** compares 2-door and 3-door buses at the same line and stop, for stops with at least 20 of each. It is weighted by the smaller count, so it takes out which stops each kind serves.
- **The gap shows on every line both kinds drive.** At p70 overall, it is 2.5 s on Sarı-Kırmızı, 6.4 s on Kahverengi, 3.2 s on Lacivert and 3.9 s on Mor (only 46 Mor passages on 2-door buses). 2-door buses never drove Gri.
- **The filter doesn't remove the gap.** Among buses that have already waited 30 s, it grows to 7 s stop by stop.

### Replay, held-out even weeks

Door variants were tuned on odd weeks, and the best by mean distance was "profile, same doors, then all". Every variant uses the 70th percentile and moves the stops after.

| version | all: mean m | p90 m | back >10 m | fwd >50 m | waiting: mean m | p90 m | back | fwd | departs >10 s early | >10 s late | falls back to all profile trips | falls back to 10 s |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ticket 72 | 42.4 | 93.1 | 32.6% | 15.4% | 59.0 | 128.2 | 60.3% | 9.9% | 25.8% | 4.7% | – | – |
| **winner (profile, all doors)** | **32.0** | **77.3** | **21.1%** | **15.9%** | **28.4** | **80.4** | **26.6%** | **11.5%** | **7.2%** | **13.0%** | – | **2.4%** |
| a. profile, same doors, then all | 31.7 | 76.8 | 21.2% | 15.7% | 27.6 | 78.5 | 26.9% | 10.8% | 7.0% | 12.5% | 3.3% | 2.4% |
| b. profile, same doors, then 10 s | 31.7 | 76.9 | 21.1% | 15.8% | 27.7 | 78.8 | 26.8% | 11.1% | 7.0% | 12.6% | – | 3.3% |
| c. line, same doors, then all | 32.2 | 77.6 | 21.0% | 15.9% | 29.3 | 81.5 | 26.4% | 11.3% | 8.1% | 13.0% | 0.7% | 0.6% |
| c'. line, same doors, then 10 s | 32.2 | 77.6 | 21.0% | 15.9% | 29.3 | 81.5 | 26.4% | 11.3% | 8.1% | 13.0% | – | 0.7% |
| d. 80th percentile for 2-door buses, 70th for 3-door | 31.7 | 77.5 | 20.2% | 16.4% | 27.8 | 81.0 | 24.0% | 12.8% | 6.3% | 15.9% | – | 2.4% |

Shares of 0.6, 0.65, 0.75 and 0.8 were tried for each door count on odd weeks. The lowest mean was at 0.8 for 2-door buses (33.2 m against 34.0 m at 0.7) and 0.7 for 3-door buses. That is variant d.

On 2-door buses alone (even weeks):

| version | all: mean m | back | fwd | waiting: mean m | back | fwd | departs >10 s late |
|---|---|---|---|---|---|---|---|
| winner | 35.9 | 20.8% | 17.8% | 36.6 | 32.9% | 11.2% | 11.0% |
| a. profile, same doors, then all | 35.1 | 18.9% | 18.6% | 34.4 | 27.8% | 13.2% | 16.9% |
| d. 80th percentile for 2-door | 35.2 | 17.6% | 19.4% | 34.6 | 24.3% | 15.5% | 20.8% |

- **Overall, door pooling gains 0.3 m**, and going back and forward jumps stay within 0.2 points. The best door variant is a.
- **On 2-door buses**, it takes the mean from 35.9 m to 35.1 m. It cuts going back by 1.9 points but adds 0.8 points of forward jumps and 6 points of late departures. That is the same trade as a later percentile, and variant d does it with no door pool.
- **On 3-door buses**, the door pool goes back 0.9 points more and jumps forward 0.6 points less, with the same mean.
- **The line's trips with the same doors (c) are worse than the winner** on waiting fixes: 29.3 m against 28.4 m. The wider pool loses more from mixing hours than it gains from more trips.
- **Arrivals at later stops don't change with doors.** With variant a, the next stop is off by 6.6 s (p50) against the winner's 6.8 s. The bias is 3.5 s late against 3.8 s, all later stops' p90 stays 130 s, and ranges hold 75.0% against 74.9%.
- **Fallbacks**: the profile split by doors has under 5 trips left on 3.3% of waiting fixes, against 2.4% for the winner. The line's pool by doors falls back on 0.7%.

Output: [replay-doors.txt](stop-waits/out/replay-doors.txt), with odd weeks and each door count apart.

## Files

- [extract.ts](stop-waits/extract.ts): reads the history (with the backend's `readHistory`), the replay's factors, and each kept fix joined to its observation. Read-only, cached in `stop-waits/cache/` (not committed). All 132,251 fixes matched an observation.
- [lib.ts](stop-waits/lib.ts), [speeds.ts](stop-waits/speeds.ts), [departing.ts](stop-waits/departing.ts), [peek.ts](stop-waits/peek.ts): the speed facts.
- [doors.ts](stop-waits/doors.ts): the 80 m by door count. Round 4 of `replay.ts` holds the door variants.
- [replay.ts](stop-waits/replay.ts), [place-before-72.ts](stop-waits/place-before-72.ts): the replay. `node replay.ts '<regex>'` runs the versions whose names match, and `FIT=1` fits range factors instead.
