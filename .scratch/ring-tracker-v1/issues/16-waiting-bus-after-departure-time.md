# How should the map show a waiting or due-back bus once its departure time has passed?

Type: prototype
Status: open
Blocked by: 14, 15

## Question

[How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) shows a bus expected to drive a departure with confidence:

- a ⏱ pin at the garage, "Bus is at the garage, departs A1 Kapısı at 20:30"
- a returning bus: "The 14:30 bus should be back by 15:22 to drive it"

[How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) found that these states go wrong soon after the departure time. Share of departures still shown as waiting or due back that turn out to be ghost buses, under the draft rule (spring / Summer School):

| after departure time | wrong |
|---|---|
| +0:30 | 3.7% of 2,607 / 4.9% of 736 |
| +1:30 | 20.7% of 463 / 15.9% of 227 |
| +2:30 | 55.2% of 174 / 43.9% of 82 |
| +3:30 | 72.2% of 90 / 59.6% of 47 |
| +5:30 | 86.7% of 75 / 93.3% of 30 |

- A missed ghost bus stays waiting or due back for p50 10 min, the whole window. That's 20.6% (spring) and 23.9% (Summer School) of waiting and due-back minutes after departure time. Under the best rule changes tested it's 16.3% and 10.1%.
- How should the pin and the stop-sheet row read once the departure time is a minute or two past? Does the wording soften, or does the pin change?
- Ghost buses show from the departure time. A 2-min hold would remove 146 of the 174 false ghost buses (44 of 52 under the best rule changes), with every correct ghost bus appearing 2 min late. Is the first-minute flicker at the first stop worth a row like "Departure 17:05, no signal yet"?
- The shares are network-wide, so they're upper bounds for a rider at one stop. Per-stop numbers weren't measured.
- The earlier prototype is on branch `prototype/ghost-bus-map-ux` and can be extended.

Blocked by [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md) and [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md): the rule they settle decides how often these states go wrong.

## Comments

From [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md):

- **Two pins for one bus.** The 150 m start rule rejects 4 of 3,763 real trips from Feb 2026, whose tracker's first fix came 161–323 m out. Each is a listed, moving vehicle whose departure still shows as a ghost bus, so the map draws a ghost bus pin and a "?" pin for the same bus on the same line, minutes apart. v1 adds no suppression rule; how that reads is this ticket's to decide.
