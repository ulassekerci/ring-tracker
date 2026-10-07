# How should the map show a waiting or continuing bus once its departure time has passed?

Type: prototype
Status: resolved
Blocked by: 14, 15

## Question

[How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) shows a bus expected to drive a departure with confidence:

- a ⏱ pin at the garage, "Bus is at the garage, departs A1 Kapısı at 20:30"
- a continuing bus: "The 14:30 bus should be back by 15:22 to drive it"

[How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) found that these states go wrong soon after the departure time. Share of departures still shown as waiting or continuing that turn out to be ghost buses, under the draft rule (spring / Summer School):

| after departure time | wrong |
|---|---|
| +0:30 | 3.7% of 2,607 / 4.9% of 736 |
| +1:30 | 20.7% of 463 / 15.9% of 227 |
| +2:30 | 55.2% of 174 / 43.9% of 82 |
| +3:30 | 72.2% of 90 / 59.6% of 47 |
| +5:30 | 86.7% of 75 / 93.3% of 30 |

- A missed ghost bus stays waiting or continuing for p50 10 min, the whole window. That's 20.6% (spring) and 23.9% (Summer School) of waiting and continuing minutes after departure time. Under the best rule changes tested it's 16.3% and 10.1%.
- How should the pin and the stop-sheet row read once the departure time is a minute or two past? Does the wording soften, or does the pin change?
- Ghost buses show from the departure time. A 2-min hold would remove 146 of the 174 false ghost buses (44 of 52 under the best rule changes), with every correct ghost bus appearing 2 min late. Is the first-minute flicker at the first stop worth a row like "Departure 17:05, no signal yet"?
- The shares are network-wide, so they're upper bounds for a rider at one stop. Per-stop numbers weren't measured.
- The earlier prototype is on branch `prototype/ghost-bus-map-ux` and can be extended.

Blocked by [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md) and [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md): the rule they settle decides how often these states go wrong.

## Comments

From [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md):

- **Two pins for one bus.** The 150 m start rule rejects 4 of 3,763 real trips from Feb 2026, whose tracker's first fix came 161–323 m out. Each is a listed, moving vehicle whose departure still shows as a ghost bus, so the map draws a ghost bus pin and an unmatched vehicle's "?" pin for the same bus, minutes apart. v1 adds no suppression rule; how that reads is this ticket's to decide.

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **The rule is now color-free, with three more loss conditions.** At +3 min, a vehicle in the garage or over 1.5 km from the first stop loses its departure. It also loses it when it is back in the garage later, or, as a continuing bus, when upstream unlists it after it arrived back. Missed ghost buses aren't fewer, but they end sooner. What's left after +3 is an expected vehicle, out of the garage and within 1.5 km of the first stop, that never starts. No upstream color, 2-min garage dwell (spring / Summer School):

  | | draft | adopted | adopted + open changes |
  |---|---|---|---|
  | waiting or continuing minutes after the departure time that are really a ghost bus | 21.1% / 23.9% | 12.7% / 8.3% | 12.7% / 9.2% |
  | still waiting or continuing at +1:30, and turns out a ghost bus | 20.7% / 15.9% | 19.7% / 11.2% | 19.2% / 11.7% |
  | same, at +2:30 | 55.2% / 43.9% | 52.1% / 27.0% | 49.4% / 28.8% |
  | same, at +3:30 | 72.8% / 59.6% | 60.0% / 20.8% | 56.7% / 23.1% |
  | same, at +5:30 | 87.0% / 93.3% | 71.0% / 33.3% | 70.6% / 50.0% |
  | service time with a missed ghost bus somewhere on the map | 0.9% / 0.6% | 0.5% / 0.2% | 0.5% / 0.2% |

  - Open changes: the 0–9 min offset and idle vehicle still open in [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md).
  - The counts shrink fast. At +3:30 the adopted rule still shows 60 spring and 24 Summer School departures as waiting or continuing. At +5:30 it's 31 and 3.
  - The first-minute flicker the 2-min hold question is about: a ghost bus shown at +0:30 is wrong 13.0% / 10.0% of the time under the draft and the adopted rule, and 4.1% / 3.3% with the open changes.
- **An unmatched vehicle** is a dark "?" pin, shown while it is outside the garage and inside campus.
  - It names no line, carries no upstream colour and appears in no stop sheet.
  - Its sheet is titled "Unknown Ring". Rows: Departure: Unknown, Plate, Bus, Doors, Listed at, then "No arrival estimate."
  - A vehicle that loses its departure while out of the garage on campus becomes one. It then shows as a "?" alongside that departure's ghost bus pin: the same double pin as above, reached another way.
- Scripts: [assets/listed-vehicle-not-driving/](../assets/listed-vehicle-not-driving/README.md) (`rider16.py`).

From [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md):

- **The "adopted + open changes" column above is now the adopted rule.** Both changes were adopted:
  - an assigned bus is any listing opened 0–9 min before its departure;
  - a continuing bus that is back from its trip and still listed is expected for the first departure after its return from the first stop it is nearest to, on any line.

  False ghost buses fall to 55 and missed ones rise to 137, 82 + 556 wrong minutes. A ghost bus shown at +0:30 is wrong 4.1% (spring) and 3.3% (Summer School) of the time.
- **New wording needed, before the departure time too.** [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) reads a continuing bus as "The 14:30 bus should be back by 15:22 to drive it". That no longer fits two cases:
  - **A continuing bus that is back already.** "Should be back by" names a time that has passed.
  - **A continuing bus from another line.** A vehicle arrives back from the Sarı-Kırmızı 17:35 at A2 Metro a few minutes before 18:20 and drives to A1 Kapısı. It is then the continuing bus for the Kahverengi 18:20. That row would name a Sarı-Kırmızı departure, and a rider would read "17:35" as a Kahverengi one.

  This widens the question: the prototype should word these rows and pins before the departure time as well as after it.

## Answer

A departure that no vehicle has started is **due** while a vehicle is expected to drive it, for at most 3 minutes past the departure time. Otherwise it is a ghost bus: from its departure time when no vehicle is expected, and from the moment its last expected vehicle is lost when that comes before +3. The same 3 minutes apply to every line. The rows and pins were settled over three rounds of the user reacting to [`assets/waiting-bus-after-departure/`](../assets/waiting-bus-after-departure/README.md), captured on branch `prototype/waiting-bus-after-departure`. Only the README and `checks/` are on `main`; `git checkout prototype/waiting-bus-after-departure -- .scratch/ring-tracker-v1/assets/waiting-bus-after-departure` brings the prototype back. The prototype also has a "due" row for a departure with no expected bus, which v1 doesn't: that the wait needs an expected vehicle is from [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md).

### Before the departure time

The expected bus's row says where the bus is, and never names another line's departure:

- Its latest fix inside the garage polygon: "Bus is at the garage, departs A1 Kapısı at 20:30." One fix inside is enough here, with no 2-min stay.
- Within 150 m of the first stop: "Bus is waiting at A2 Metro Çıkışı, departs at 15:30."
- Anywhere else: "Bus is on its way to A1 Kapısı, departs at 18:20."
- A continuing bus still on its trip of the same line: "The 14:30 bus should be back by 15:22 to drive it." Its pin is the tracked pin of the trip it is on.
  - The time is the likely time at the last stop of the trip the bus is on. The rule that chose the departure counts the return its own way, from the start and the line's median trip duration.
  - On a line whose estimates don't show, the sentence is left out.
- A continuing bus is expected for another line only once it is back, so it reads like any other bus, by where it is. The Kahverengi 18:20 row never shows the Sarı-Kırmızı "17:35".

The ⏱ pin sits where the bus is, not only at the garage. While upstream doesn't list the bus it has no pin, and the row says nothing about a bus.

A departure with more than one expected vehicle reads by the one whose latest fix is nearest its first stop. Every one of them that is waiting has its own ⏱ pin.

Rows on a line's later section name the departure by its first section: "departs 17:05 as Sarı Ring", "departed 16:40 as Sarı Ring", "Departure 17:05 as Sarı Ring, no signal." Only Sarı-Kırmızı has two sections, so only Kırmızı rows carry this.

### Due: while a vehicle is expected, at most 3 minutes

- **Row**: minutes to the stop as if the bus departed now, with "due 20:30" under them, and where the expected bus is: "Bus is waiting at A1 Kapısı, due to depart now." / "The 14:30 bus is on its way back, due to depart now."
- **Pins**: the expected bus keeps its ⏱ where it is. There is no ghost bus pin yet. The ⏱ sheet reads "Not departed · due 20:30, departs now · waiting at A1 Kapısı".
- **A start**: turns the departure into a tracked bus as usual, e.g. "departed 20:32, 2 min late".
- **Nobody expected**: the departure is never due. It is a ghost bus from its departure time.

### A ghost bus

- **When**: an unstarted departure is a ghost bus
  - from its departure time, when no vehicle is expected for it;
  - from the moment its last expected vehicle is lost, when that comes before +3;
  - from +3 otherwise.
- **How it reads**: the row, pin and sheet from [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md), placed as if it had departed on time.
- **The expected vehicle loses the departure at +3.** If it is still listed, outside the garage and on campus, it becomes an unmatched vehicle: a dark "?" beside the ghost bus. While the departure's window is open, its sheet reads "No arrival estimate. It was due to drive the 20:30 Mor Ring and hasn't departed." Its status reads "Listed, waiting at A1 Kapısı" within 150 m of that departure's first stop, and "Listed" anywhere else.
- **A start always wins.** If that bus departs late, its "?" becomes the tracked pin, the ghost bus goes, and the row reads "departed 20:34, 4 min late". A ghost bus turning back into a tracked one is fine: riders are glad to see the real bus.
- **Two pins for one bus stay**, with no rule to hide either. This covers the case from [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md): when the start rule rejects a real trip (4 of 3,763), a ghost bus and a "?" run the whole trip.

### Why 3 minutes, and only with an expected vehicle

The app first says "departed" when the bus is 150 m out from the first stop. That comes a median 1.1 min after the departure time; p90 is 1.7 min in spring and 2.2 in Summer School. The table shows how many of the departures still unstarted after a wait then get a start ([departure_delay.py](../assets/waiting-bus-after-departure/checks/departure_delay.py) → [output](../assets/waiting-bus-after-departure/checks/out/departure_delay.txt)):

| wait | spring | Summer School |
|---|---|---|
| 2 min | 14% (168 of 1,199) | 27% (99 of 368) |
| 3 min | 4.7% (51 of 1,082) | 11.8% (36 of 305) |
| 4 min | 2.5% (26 of 1,057) | 4.9% (14 of 283) |

- **By line.** Gri gains most from the third minute: 32% of its departures unstarted at +2 then start, and 4–8% at +3. Lacivert departs latest: 13.7% of its spring departures unstarted at +3 still start.
- **One number for every line.** Driver habits can change, and a single number is easy to re-measure by hand: among tracked trips, the delay within which 19 in 20 started ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).

Of the 4,816 departures, 3,600 had a vehicle expected at the departure time and 1,216 had none ([no_expected_vehicle.py](../assets/replay-reruns/no_expected_vehicle.py) → [output](../assets/replay-reruns/out/no_expected_vehicle.txt)):

- **Nobody expected almost always means a ghost bus.** 1,163 of the 1,216 never got a start. 50 got one after the departure time, a median 1.0 min after and at most 4.8. Worst is Sarı-Kırmızı in spring, where 30 of 394 did.
- **With a vehicle expected, 3 min costs least.** 137 of the 3,600 never got a start. Minutes a ghost bus is on the map before a start replaces it, plus minutes a real ghost bus shows late:

  | wait | ghost buses a start replaces | wrong minutes + late minutes |
  |---|---|---|
  | 2 min | 261 | 266 + 274 = 540 |
  | 3 min | 84 | 116 + 411 = 527 |
  | 4 min | 38 | 59 + 548 = 607 |

- **Wrong ghost buses.** 134 of 4,816 departures (2.8%) show a ghost bus that a start then replaces: 50 shown from the departure time and 84 shown at +3, for 179 wrong minutes in all.
- **No missed ghost buses.** Every departure unstarted at +3 is one. The rule from [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md) had 55 false and 137 missed ghost buses, 82 + 556 wrong minutes.
- **The cost.** The 137 departures that had an expected vehicle and never got a start read "due" for up to 3 min before their ghost bus shows. The other 1,163 with no start show it from the departure time.

### Rejected

- **3 min for every departure**, expected vehicle or not: it shows 87 wrong ghost buses instead of 134, for 119 wrong minutes instead of 179. But the 1,163 real ghost buses nobody was expected for show 3 min late, and their "due" rows count minutes as if the bus departed now, so their estimates drift later for 3 min and then jump back.
- **A · Say it's late**: keep the ⏱ with "N min late" until the rule gives up, which can be the window close, 10–20 min after the departure time. That is too long.
- **B · Both stories in one row**: confusing.
- **D · By where the bus is**: late while the bus waits at the first stop, a ghost bus at once when it is still on its previous trip, in the garage or without signal, and 2 min anywhere else ([rider_by_place.py](../assets/waiting-bus-after-departure/checks/rider_by_place.py) → [output](../assets/waiting-bus-after-departure/checks/out/rider_by_place.txt)). It leans on where drivers happen to wait, which can change. Its on-trip call also rested on spring alone: 51% wrong at +0:30, but 27% in Summer School.
- **Scripting a bus that waits at the first stop and never departs.** It barely happens. At +2 min an expected bus was still at the first stop for 234 departures. In 218 of them it then departed itself, all by +5.8 min; in almost all of the rest it went off duty or lost signal ([waiting_at_first_stop.py](../assets/waiting-bus-after-departure/checks/waiting_at_first_stop.py) → [output](../assets/waiting-bus-after-departure/checks/out/waiting_at_first_stop.txt)). A bus fails to drive its departure by going into the garage, going off duty, or running without signal.

### What changes elsewhere

- **When a ghost bus shows.** Up to +3 the expected-vehicle rule decides it: an unstarted departure with an expected vehicle is due, and one without is a ghost bus. The rule also decides whom a row names and where the ⏱ sits. From +3 every unstarted departure is a ghost bus.
- **Loss conditions.** Of the losses in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md), the ones at +3 and later (garage, 1.5 km, back in the garage, window close) no longer change what the map shows. A loss before +3 does: when upstream unlists a vehicle that isn't on a trip, or a start is taken back because the bus went into the garage or step 4 rejected it ([Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md)), the departure is a ghost bus from then, unless another vehicle is expected for it. An expected vehicle also loses its departure when another vehicle starts it.
