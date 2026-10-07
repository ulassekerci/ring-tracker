# What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?

Type: grilling
Status: resolved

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

- **The loss conditions are settled.** An expected vehicle that hasn't started loses its departure at the first of these:
  - +3 min, if it is in the garage (a stay of at least 2 min) or over 1.5 km from the first stop
  - back in the garage later in the window
  - upstream unlists it, unless it is a continuing bus still on its trip
  - the window closes

  A start always wins, and there is no regain.
- **Combined numbers**, no upstream color, 2-min garage dwell, 4,816 covered departures:

  | rule | false ghost buses | missed | wrong minutes (false + missed) |
  |---|---|---|---|
  | draft | 174 | 132 | 244 + 1,101 |
  | adopted loss conditions | 178 | 132 | 250 + 520 |
  | adopted + 0–9 min offset + idle vehicle (`tol_lo=0, tol_hi=9, idle="near_next"`) | **55** | **137** | **82 + 556** |

  The 54 / 137 and 76 + 680 in the question had only the first two conditions, without the dwell. The far check at +3 adds one false ghost bus and saves 139 minutes.
- **"Returning vehicle" is now Continuing bus** in `GLOSSARY.md`: a vehicle on, or just back from, a trip of the *same* line that upstream still lists. Expecting a listed vehicle back from a trip on *any* line would widen that entry or need a term of its own. Deciding that is this ticket's job.
- **The rider view is rerun without color**, with and without this ticket's changes. It's on [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md). With the changes, a ghost bus shown at +0:30 is wrong 4.1% (spring) and 3.3% (Summer School) of the time, against 13.0% and 10.0% without them.
- Scripts: [assets/listed-vehicle-not-driving/](../assets/listed-vehicle-not-driving/README.md) (`matrix2.py`, `rider16.py`).

## Answer

Two changes to who counts as expected, both without upstream colour. The loss conditions from [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md) apply unchanged.

### Assigned bus: any listing opened 0–9 min before

A listing gets the departure due 0 to 9 min after it opened, instead of 8 ± 1.

- **Two departures in one listing's window:** it gets the one due closest to 8 min after the listing opened. At the same time (Kahverengi and Lacivert at 19:00 and 20:00), it gets the one whose first stop is nearest the vehicle.
  - This has never happened: none of the 2,073 listings in scope had two departures in its 0–9 window. Deciding by colour instead changes no call.
- **Why 0–9:** upstream opens 6–8% of fresh listings only 0–7 min ahead, often with the vehicle already at the first stop or in the garage.
  - It fixes 99 false ghost buses and adds 5 missed ones.
  - The 5 are noticed early: two at +1.6 min, when upstream unlists the vehicle, and three at +3 min, in the garage or over 1.5 km away.
- **Other windows were worse:**
  - 0–13 fixes 8 more false ghost buses but adds 6 missed and 37 missed minutes.
  - Raising the low end gives part of the gain back: 1–9 leaves 72 false ghost buses, 2–9 leaves 89 and 4–9 leaves 118.

### Continuing bus: once back, any line

A continuing bus has two phases:

- **While on its trip:** it is expected for the first departure of the same line it can be back at the first stop in time for. This is unchanged.
- **Once back** (the trip arrived at its first stop, and upstream still lists the vehicle): on each fix, it is expected for the first departure after its return from the first stop it is nearest to then, whatever the line.
  - A departure whose time has passed is never chosen. With none to choose, the vehicle is expected for nothing.
  - The choice is fixed at the departure's time. It is expected for one departure only: it starts that one or loses it.
  - A change of choice before then is not a loss.
  - A bus that reaches its trip's last stop after the time of the departure it is expected for keeps that departure.
  - After a loss it is expected for nothing until it next finishes a trip or a new listing assigns it a departure. Unless it is on a trip, it is an unmatched vehicle meanwhile.
  - A trip that ends lost, in the garage or unlisted, is not "back".

Details:

- **It fixes 24 false ghost buses and adds no missed ones.** Most were Sarı-Kırmızı 17:35 → Kahverengi 18:20 and Lacivert 20:00 → Mor 20:30.
- **One term, not two.** The replay counted the vehicle both ways, as a same-line continuing bus and as a vehicle back from any line. Handing over from the first phase to the second at the arrival gives the same calls (55 / 137), and no vehicle is ever expected for two departures at once.
  - Ticket 14's loss condition 3, upstream unlisting a continuing bus that arrived back, already covered these vehicles in the replay.
- **No time limit after the return.** The replay's 60 min limit changes nothing: any limit from 30 min to none gives the same calls.
- **Nearest first stop, not colour.** Picking by upstream colour gives 53 false and 141 missed ghost buses: 2 fewer false and 4 more missed.

### Numbers

Spring and Summer School 2026, 4,816 covered departures, no upstream colour, 2-min garage dwell:

| rule | false ghost buses | missed | wrong minutes (false + missed) |
|---|---|---|---|
| draft | 174 | 132 | 244 + 1,101 |
| ticket 14's loss conditions | 178 | 132 | 250 + 520 |
| + listings opened 0–9 min before | 79 | 137 | 114 + 556 |
| + continuing bus back from any line | 154 | 132 | 218 + 520 |
| + both: **adopted** | **55** | **137** | **82 + 556** |

- False ghost buses fall from 3.7% to 1.1% of covered departures. Missed ghost buses rise from 2.7% to 2.8%.
- In the rider view, a ghost bus shown at +0:30 is wrong 4.1% (spring) and 3.3% (Summer School) of the time, against 13.0% and 10.0% before. The full table is the "adopted + open changes" column on [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).

### What stays a false ghost bus

The 55 left are shown p50 1.1 min and p90 3.2 min, at the first stop. [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) judged that acceptable.

- **Listed over 15 min before, no trip in between: 22** (23 wrong min).
- **Listed after the departure time: 15** (21 wrong min), 0.1–2.4 min after it.
- **Listed 12–15 min before: 10** (8 wrong min). Five of these are 06 DF 8063's ~16:52 listing driving the 17:05, the case ticket 14 left here.
- **Expected vehicle in the garage at +3 min, then started: 4.** This is ticket 14's garage check, kept.
- **Back from another line, but not reached by the rule: 4.**
  - One trip never arrived.
  - Two vehicles were still at A2 Metro at the departure time, then drove 1.5 km to start from A1 Kapısı at +4 min.
  - One was a continuing bus for the Kahverengi 19:40, which it didn't drive, and then drove the Mor 20:30.

### Rejected

Each measured against the adopted rule (55 false, 137 missed, 82 + 556):

- **A standby vehicle:** a listing that assigns nothing still makes its vehicle expected for the next departure from its nearest first stop, within 60 min.
  - 31 false and 141 missed, 57 + 582: the wrong minutes net out. With 30 min it's 36 and 139, 62 + 562.
  - It would undo ticket 14's "a listing that assigns nothing expects nothing". 06 DF 8063's ~16:52 listing would then show as a waiting bus for the 17:05 on all 56 spring weekdays it opened, though it drove nothing on 30 of them.
- **A listing opened after the departure time takes the departure back.** It saves at most 10 of the 21 wrong minutes over five months, and the map would switch a ghost bus back to a waiting bus.
- **A 0–13 window.** See above.

### Live

Under 0–9, a listing that opens in the 9 min before a departure is assigned it. The new logger closes a listing after 10 polls without the plate, so a tracker that goes quiet briefly opens a new listing. That new listing can now be assigned a departure its vehicle won't drive. The far and garage checks take it away by +3 min.

The quick re-listing question in [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md) covers this, and it now matters more.

### Terms

`GLOSSARY.md`:

- **Continuing bus** now covers a vehicle back from a trip of any line, as above.
- **Assigned bus** now says the listing opened "shortly before that departure, usually about 8 minutes before, sometimes only a minute or two".

### On the map

The continuing-bus row from [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) reads "The 14:30 bus should be back by 15:22 to drive it."

That doesn't fit a continuing bus that is already back, or one from another line. A Kahverengi 18:20 row would name a Sarı-Kırmızı departure and a return time that has passed.

The wording goes to [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md), in a comment there.

Scripts and outputs: [assets/unexpected-vehicle-drives-departure/](../assets/unexpected-vehicle-drives-departure/README.md), run against the replay on branch `research/expected-vehicle-accuracy`.
