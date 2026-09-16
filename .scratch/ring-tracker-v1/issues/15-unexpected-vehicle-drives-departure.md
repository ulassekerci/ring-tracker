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
