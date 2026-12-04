# 73: Comparing ways to predict how long a bus waits at a stop

Type: research
Status: resolved
Blocked by: 72

Findings: branch `research/stop-waits` (commit `39744c0`), file `.scratch/ring-tracker-v1/research/stop-waits.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/stop-waits/` on that branch.

## Question

With [Pins wait at stops](72-pins-wait-at-stops.md), a pin leaves a stop by its departed time alone. A bus that waits longer than usual still pulls its pin back. A bus reaches Jeoloji, 40 m before it, at 16:35:50, and its departed time says 16:36:10, so its pin leaves the stop at about 16:36:05. The bus really departs at 16:37:00. A fix at 16:36:30 still has it on the stop, and the pin goes back.

Compare ways to predict how long a bus waits at a stop, measured against the record, and look for better ones along the way. Should a fix that shows the bus waiting change when it is expected to depart, and the stops after? Or is ticket 72 alone enough?

- **Upstream gives each fix a speed.** The `observations` table holds it as `sp`, which can be null, and the backend reads only the position today. A fix at speed 0 near a stop might say the bus is waiting there. Check how far that holds: whether a waiting bus's fixes say exactly 0, and how often a fix has no speed.
- **Build a replay over the record.** Place each version's pin from a trip's fix, at the time of its next fix, and set it against that fix: how far off it is, how often it goes back more than 10 m and how often it jumps forward more than 50 m, at a stop and over all fixes. For a bus waiting at a stop, also how far its expected departure is from when it really departed.
- **Versions, simplest first:**
  - today's pin, before ticket 72;
  - ticket 72 alone, changing nothing on a fix that shows the bus waiting;
  - a fix that shows the bus waiting keeps the bus at the stop 10 s past the fix;
  - a fix that shows the bus waiting sets the departed time from past trips at that stop: of those whose 80 m took longer than this bus has been there so far, the median, with a fallback where too few trips are left;
  - any better idea the record suggests while these are measured.
  - Also a pin that holds on at the stop until a fix has the bus past it, to check the reason ticket 72 gives against that.
- **What a winning version must also settle:**
  - When a stop's departed time moves, the stops after it move with it: by how much, counted against the estimate that fix gives anyway. Every new fix of a waiting bus already moves its estimates later, since they count from the fix's time.
  - Whether the ranges of those stops move with them.
  - Whether the nightly replay, and so the fitted range factors, see it. `trip_fixes` keeps no speeds.
  - What "near a stop" is: along the line's path, as the stop passage's marks are, or straight-line.
  - Which past trips count: the departure's profile, or all of its line's in the same semester status.
  - What a fix with no speed counts as.
- **Ghost buses** have no fixes, so this changes nothing for a ghost bus that never started. A ghost bus that lost its tracking keeps the estimates of its last fix, so it would carry whatever that fix did.

## Answer

**Ticket 72 alone is not enough. A fix that shows the bus waiting at a stop sets that stop's departed time from past trips, and the stops after it move by the same amount.**

- **Waiting** means a fix at speed 0 inside a middle stop's 80 m, measured along the line's path as the stop passage's marks are, before the departed mark.
- **The departed time** is this bus's reached time at the stop, plus the 70th percentile of how long the stop's 80 m took on past trips. Only the departure's profile trips that took longer than this bus has been there so far count.
- **With fewer than 5 such trips**, the pin waits 10 s past the fix.
- **A fix with no speed** counts as not waiting and keeps 72's times.

Why 72 falls short: it reads a fix inside the 80 m as a share of the usual wait, as if the bus drove through at an even pace. A bus standing at the stop then counts as halfway through its wait, and its pin departs about 5 s after the fix. The next fix comes about 15 s later. From a waiting fix, 72's pin goes back more than 10 m at the next fix 60% of the time. Most of the gain comes from asking how long buses that have already waited this long go on waiting. Speed adds only about 1.5 m on top.

### Speed

- Speeds exist from 2026-10-13, the new logger's first poll. Imported legacy rows have none. That is 7 weeks, all in semester: 1,374 tracked trips and 130,877 fix pairs. Out of semester can't be checked yet.
- No fix has missed its speed: 0 of 150,983 observations.
- A waiting bus says exactly 0. Speeds are whole numbers, and none falls between 0 and 4 km/h.
- 39.6% of fixes are at 0, and 86.9% of those are inside a middle stop's 80 m. Most of the rest are queues just before a stop.
- Trackers send a fix when a bus stops. 99.7% of stops whose 80 m took 15–25 s have a fix at 0, a median 5 s after the stop is reached. Drive-throughs under 15 s have one only 18% of the time.
- The first fix past a stop comes a median 17.6 s after the bus departed it (p90 26 s), 132 m past the departed mark. That bears out 72's reason for never holding a pin until such a fix.

### The versions

Tuned on odd ISO weeks 43–49, judged on even weeks 42–48. Each pin is placed from a fix at the time of the trip's next fix and set against that fix. Every version that changes a departed time also moves the stops after it.

| version | mean | p90 | back >10 m | forward >50 m |
|---|---|---|---|---|
| before ticket 72 | 46.6 m | 105.2 m | 43.2% | 9.3% |
| ticket 72 alone | 42.4 m | 93.1 m | 32.6% | 15.4% |
| hold at the stop until a fix is past it | 48.4 m | 123.3 m | 26.3% | 20.9% |
| hold 10 s past a waiting fix | 39.7 m | 89.1 m | 25.8% | 19.8% |
| past trips' median | 33.5 m | 77.8 m | 26.7% | 13.8% |
| **past trips' 70th percentile** | **32.0 m** | **77.3 m** | **21.1%** | **15.9%** |
| the same, any fix in the 80 m, speed unused | 34.0 m | 83.6 m | 20.4% | 17.4% |

From a waiting fix alone (22,098 pairs):

| version | mean | back >10 m | forward >50 m | departed >10 s early | >10 s late |
|---|---|---|---|---|---|
| before ticket 72 | 74.7 m | 75.0% | 2.0% | 43.7% | 0.0% |
| ticket 72 alone | 59.0 m | 60.3% | 9.9% | 25.8% | 4.7% |
| hold until a fix is past it | 58.8 m | 46.0% | 15.0% | 3.0% | 42.3% |
| hold 10 s | 51.1 m | 40.4% | 22.9% | 17.4% | 12.5% |
| **70th percentile** | **28.4 m** | **26.6%** | **11.5%** | **7.2%** | **13.0%** |

- Holds of 5, 20 and 30 s did no better than 10 s.
- The 70th percentile was picked on odd weeks by mean distance: 0.5 gave 33.2 m, 0.6 gave 32.0, 0.7 gave 31.5 and 0.8 gave 31.9. Even weeks agree.
- At stops whose 80 m took over 40 s, the pin is off by 61 m on average, against 72's 116 m.
- Not in v1: a fix at 4–8 km/h as the bus moves off, which comes in half of all waits a median 4.7 s before the bus departs. Departing 8 s after it gains another 1 m mean and 1.6 points fewer forward jumps. It can be added later on its own.

### What else this settles

- **The stops after move by the same amount.** The rule puts the departed time a median 7 s later than 72 does (p10 2.7 s earlier, p90 17.4 s later). That comes on top of what every new fix already does. The next stop's arrival error falls from 7.7 to 6.8 s (p50), and the p90 at all later stops stays 130 s. Moving them by half gains nothing. Not moving them makes the pin 0.8 m worse.
- **Ranges move with their estimates and need no change.** Coverage at the stops after a waiting fix goes from 75.6% to 74.9%.
- **The nightly replay and its range factors don't see the rule.** 72's factors still hold 80.0% and 79.9% of arrivals under it, so `trip_fixes` keeps no speeds. Refitted, the factors would move from 1.045/0.918 to 1.121/0.823 up to 10 min ahead, and from 1.067/0.899 to 1.094/0.880 beyond.
- **"Near a stop" is along the path.** Straight-line within 40 m picks the wrong stop on out-and-backs, and later-stop p90 rises from 130 to 181 s.
- **The past trips are the departure's profile**, which the backend already holds. Overall they score within half a metre of all the line's trips in the same semester status, and better at long waits: 61 m against 68 m. A fallback at 3, 5 or 8 trips makes no difference. It applies to 2.4% of waiting fixes at most.
- **The bus's door count doesn't count.** The six 2-door buses take about 3 s longer at a stop, at the 70th percentile, and keeping only past trips that waited longer than this bus doesn't remove that. But pooling past trips by door count improves the pin by 0.3 m on average. On 2-door buses it only makes the pin depart later: it goes back less, and jumps forward and departs late more. A separate percentile per door count does the same and is no better. Later stops' arrivals don't change.
- **Ghost buses**: one that never started is unchanged. One that lost its tracking keeps its last fix's estimates, this rule included.
- **Out of semester** is unmeasured: no speeds exist there yet. The rule reads its waits from each departure's own profile, so it needs nothing different there.
