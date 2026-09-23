# How should the map show a waiting or continuing bus once its departure time has passed?

Type: prototype
Status: open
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
- **An unmatched vehicle** is a neutral grey "?" pin, shown while it is outside the garage and inside campus.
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
