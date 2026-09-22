# What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?

Type: grilling
Status: open

## Question

[How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) found that the draft rule calls 174 of 4,816 covered departures ghost buses that a vehicle then starts. Each shows p50 1.1 min, p90 2.7 min. The vehicle was there but not expected:

- listed only 0–7 min before the departure, outside 8 ± 1 min (96)
- changed line without a new listing, mostly Sarı-Kırmızı 17:35 → Kahverengi 18:20 and Lacivert 20:00 → Mor 20:30 (26)
- listed over 15 min earlier with no trip in between (23)
- listed after the departure time (14)
- listed 12–15 min before (10), 5 of them 06 DF 8063's ~16:52 listing driving the 17:05

Which of these should the rule expect?

- **Assign a departure to any listing opened 0–9 min before it**, instead of 8 ± 1? That fixes 97 false ghost buses and adds 5 missed. 8 ± 2 and 8 ± 3 fix only 8 and 20.
  - Nobody knows why upstream opens 6–8% of fresh listings only 0–7 min ahead. Most of those vehicles were already at the first stop or in the garage.
- **Expect a listed vehicle back from a trip on any line** for the first departure from the first stop it's nearest to at that departure's time? Alone, that fixes 24 false ghost buses and adds none missed.
  - Picking the departure by upstream color instead does about as well (−26 false, +3 missed), but colors are unreliable.
- **Drop color from assigned-bus ties.** A listing with two departures due together could go to the first stop nearest the vehicle. No replayed call changes, because no listing in scope had two departures in its offset window.
- What about vehicles listed long before, or after the departure time? No tested change covers them.
- Combined with the loss conditions in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md), the 0–9 min offset and the nearest-first-stop vehicle give 54 false and 137 missed ghost buses, 76 + 680 wrong minutes. The draft rule has 174 and 132, 244 + 1,077.
  - The replay's `rule.py` has every change as a parameter, so a combination reruns in seconds.
  - If this is adopted, rerun the replay's rider view (R§9) with `dict(C1, idle="near_next", tie="near")`. It still uses color.

Findings: branch `research/expected-vehicle-accuracy`, `.scratch/ring-tracker-v1/research/expected-vehicle-accuracy.md`.

## Comments

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **The loss conditions are settled.** An expected vehicle that hasn't started loses its departure for good at the first of these:
  - +3 min, if it is in the garage (a stay of at least 2 min) or over 1.5 km from the first stop
  - back in the garage later in the window
  - a continuing bus that upstream unlists after it arrived back
  - the window closes

  A start always wins, and there is no regain.
- **Combined numbers**, no upstream color, 2-min garage dwell, 4,816 covered departures:

  | rule | false ghost buses | missed | wrong minutes (false + missed) |
  |---|---|---|---|
  | draft | 174 | 132 | 244 + 1,101 |
  | adopted loss conditions | 178 | 132 | 250 + 520 |
  | adopted + 0–9 min offset + idle vehicle (`tol_lo=0, tol_hi=9, idle="near_next"`) | **55** | **137** | **82 + 556** |

  The 54 / 137 and 76 + 680 in the question had only the first two conditions, without the dwell. The far check at +3 adds one false ghost bus and saves 139 minutes.
- **"Returning vehicle" is now Continuing bus** in `CONTEXT.md`: a vehicle on, or just back from, a trip of the *same* line that upstream still lists. Expecting a listed vehicle back from a trip on *any* line would widen that entry or need a term of its own. Deciding that is this ticket's job.
- **The rider view is rerun without color**, with and without this ticket's changes. It's on [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md). With the changes, a ghost bus shown at +0:30 is wrong 4.1% (spring) and 3.3% (Summer School) of the time, against 13.0% and 10.0% without them.
- Scripts: [assets/listed-vehicle-not-driving/](../assets/listed-vehicle-not-driving/README.md) (`matrix2.py`, `rider16.py`).
