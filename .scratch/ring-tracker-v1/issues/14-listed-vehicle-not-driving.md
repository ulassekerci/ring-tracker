# What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?

Type: grilling
Status: resolved
Blocked by: 10, 13

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) adopted the draft assigned-bus rules: a listing gets the departure due about 8 min later. It loses that departure only if the vehicle is still in the garage 3 min after departure time, or hasn't started by the end of the window.

[Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md) found a ring bus, 06 GE 5352, that ran a temporary extra service with its own route at about 17:00, on 30 weekdays from 2025-11-12 to 2026-01-13. The runs carried Sarı-Kırmızı's color. Which listing it had isn't logged; on 9 of the days its first row is in the garage at 16:52.

- If it was listed at ~16:57, it gets the 17:05. It isn't in the garage 3 min after departure time, so the garage check never fires, and the 17:05 becomes a ghost bus only when the window closes at 17:15. Should an assigned bus lose its departure sooner, for example once it's well away from the first stop without having come within 150 m?
- If it was listed at ~16:52 (upstream's phantom 17:00), it gets nothing. Does anything else need to stop it counting as an expected vehicle?
- Spring's ~16:52 listing (06 DF 8063, often sitting in the garage for about 50 min) is the other known case of a listed vehicle that drives nothing. Should one rule cover both?
- How does the map show a listed vehicle that isn't driving any departure, on a route no line has, while upstream gives it a line's color? This ties in with [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).

Blocked by [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), whose replay shows where the rule goes wrong in spring and summer, and by [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md), which decides whether a run like this can ever start a departure.

## Comments

From [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), replaying Spring and Summer School 2026 (4,816 covered departures):

- **Listed vehicles that drive nothing are common**: 214 of 1,758 spring listings (12%) and 32 of 522 Summer School listings (6%).
  - The 86 of them assigned a departure caused 52 of the draft rule's 132 missed ghost buses.
  - Missed ghost buses are shown as a waiting or continuing bus for the whole window, p50 10 min.
- **Spring's ~16:52 listing is always 06 DF 8063** (56 weekday listings, 30 drove nothing).
  - Under 8 ± 1 min it assigns nothing, so it causes no missed ghost bus.
  - When the vehicle then drives the 17:05 (5 times) or 17:35 (3) without being listed again, that departure is a false ghost bus for about a minute.
- **Loss conditions the replay supports**, against the draft rule's 174 false and 132 missed:
  - Unlisted after arriving back: the 65 missed ghost buses it catches are noticed earlier, wrong minutes 1,077 → 667, +3 false. Losing on any unlisting instead adds 24 false.
  - Over 1.5 km from the first stop at +3 min: −138 wrong minutes, +1 false. None of 22 such vehicles started, and 53 of 82 within 150 m did.
    - 06 DN 6789 was parked 5.3 km away all day on 2026-04-29.
    - A run like 06 GE 5352's winter extra service would likely trip it, but these periods have none.
  - Back in the garage later in the window: −23 wrong minutes, no new false ones.
- **These interact with [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md).** The replay measured them together there. Its script has every change as a parameter (`rule.py`), so a combination can be rerun in seconds.

## Answer

Who counts as expected doesn't change. What changes is when an expected vehicle stops counting. One general rule covers every case, with no plate lists and no "phantom listing" entries in `data/`.

### Losing a departure

An expected vehicle that hasn't started its departure loses it at the first of these:

1. **+3 min after the departure time, if it is in the garage or over 1.5 km from the line's first stop.** It is one check, and it applies to every expected vehicle, including a continuing bus still out on its trip, which can't be back in time. To keep the departure, the vehicle must be out of the garage and within 1.5 km of the first stop.
2. **Back in the garage later in the window.** Examples: 06 DF 8063 on 2026-06-10 and 06 BR 2698 on 2026-08-17 pulled up to `a2Metro`, then went back in right after the check.
3. **Upstream unlists it**, unless it is a continuing bus still on its trip. Upstream unlists a continuing bus that arrived back when the bus goes off duty. That was the biggest cause of missed ghost buses: this condition catches 65 of 66, earlier. An assigned bus loses its departure the same way, so that another vehicle or a ghost bus can take it. That case wasn't measured.
4. **The window closes.**

Under [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md) a departure unstarted at +3 min is a ghost bus, and its expected vehicle loses it then, so conditions 1, 2 and 4 no longer change what the map shows. Condition 3 still does when it comes before +3: the departure is a ghost bus from then, unless another vehicle is expected for it. An expected vehicle also loses its departure when another vehicle starts it, or when its own start is taken back because it went into the garage or step 4 rejected it ([Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md)).

A start always wins. After a loss the departure becomes a ghost bus unless a vehicle starts it. If any vehicle then starts it, including the one that lost it, the departure is tracked. The vehicle that lost it is expected for nothing until it next finishes a trip or a new listing assigns it a departure, which can be the one it lost. 3 of the draft's 174 false ghost buses were assigned buses that lost in the garage and then started.

A listing that assigns nothing makes its vehicle expected for nothing until the vehicle finishes a trip. That covers both ~16:52 listings, 06 GE 5352's in winter and 06 DF 8063's in spring. Neither assigns the 17:05, under 8 ± 1 or 0–9. A run of the winter extra service is never a trip under the 150 m start rule, so that vehicle can't become a continuing bus either. If 06 GE 5352 was instead listed nearer 17:00 and got the 17:05, check 1 takes it away at 17:08: on all 18 run days in the logs it was 2,043–2,774 m from `a2Metro` then. 06 DF 8063 driving the 17:05 without being expected is a false ghost bus, which is for [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md).

A new listing decides afresh, also for a vehicle that was expected for a departure or had lost one: from then the vehicle is expected for the departure the new listing assigns, or for nothing. That can be a departure it lost. Being replaced this way is not a loss ([How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md)).

A continuing bus still on its trip that upstream unlists keeps the departure it is expected for. Its trip follows [How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md).

### In the garage

A vehicle is **in the garage from the first fix of a stay of at least 2 min inside the garage polygon**. The definition applies everywhere the polygon is used:

- check 1 and check 2 above
- a trip ending as lost ([What should the new logger store?](05-logger-storage.md))
- a trip staying open ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md))

The wording of those two decisions stays as it is. Each links here, and the spec carries this definition.

- **Why a dwell.** The polygon is 6 m from `garajlar` and 22 m from `kolej`, and the Sarı, Kırmızı and Gri paths pass 4–12 m from it. In Spring and Summer School, 60 trips ended as lost in the garage:
  - **51 were stray fixes.** They were Sarı-Kırmızı buses on the last stretch toward `a2Metro`, each with 1–3 fixes at most 4 m past the edge, out again within 55 s and at `a2Metro` about a minute later. The stray turned an arrival into a loss for 1.8% of Sarı-Kırmızı trips, and the predictor lost those trips' last-stop times.
  - **9 were real stays**, lasting 11 min to over 2 h and reaching 40–99 m past the edge.
- **The cost is small.** With the dwell the 51 become normal arrivals, starts don't change, and the rule's false and missed counts stay the same. Missed-ghost minutes rise by 15–24 across the five months, because a real garage catch can now fire up to 2 min later. 78 of the 80 buses caught in the garage at +3 had already been inside for more than 2 min.
- **Rejected: a depth margin** (a fix at least 20 m inside, which is the same as redrawing the polygon 20 m back from the road). It rests on strays measured only up to 4 m deep, and GPS error near buildings can be larger.
- **The spec records that the polygon runs 4 m from the road by `garajlar` and `kolej`**, so it must not grow toward that road, just as the 150 m start radius must not grow toward the garage.

### Numbers

Spring and Summer School 2026, 4,816 covered departures, no upstream color, 2-min dwell:

| rule | false ghost buses | missed | wrong minutes (false + missed) |
|---|---|---|---|
| draft | 174 | 132 | 244 + 1,101 |
| + unlisted after arriving back | 177 | 132 | 245 + 690 |
| + back in the garage later | 177 | 132 | 245 + 660 |
| + in the garage or over 1.5 km at +3: **adopted** | **178** | **132** | **250 + 520** |
| adopted + the offset and idle-vehicle changes still open in [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md) | 55 | 137 | 82 + 556 |

- None of the conditions changes which ghost buses are missed. They shorten how long each one shows as a waiting or continuing bus: missed-ghost minutes fall by more than half.
- Rider view:
  - Waiting or continuing minutes after the departure time that are really a ghost bus: 21.1% → 12.7% in spring, 23.9% → 8.3% in Summer School.
  - Service time with a missed ghost bus somewhere on the map: 0.9% → 0.5%, and 0.6% → 0.2%.
  - The full table is on [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).
- Without the dwell, the adopted rule gives 250 + 505 and, with the open changes, 82 + 541.

### Rejected

Measured without the dwell, against the adopted rule plus the open changes (55 false ghost buses, 82 + 541):

- **Every expected vehicle loses at +5 min if it hasn't started**: 74 false, 102 + 439. It cuts 102 missed-ghost minutes, but it adds 19 false ghost buses (+35%). It also breaks the continuing bus: one expected back at +7 would lose its departure at +5.
- **An assigned bus loses when it's unlisted, at any time**: 58 false, 84 + 535. That is +3 false ghost buses to save 6 minutes, and it is more exposed to the new logger's noisier listings.
- **A far check running continuously from +3**, only for vehicles not on a trip: 55 false, 82 + 603. **1 km instead of 1.5 km**: 2 more false ghost buses.

Whatever misleading state is left after the departure time is for [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md) to soften on the map.

Live closes a listing after 10 polls without the plate, so a tracker that goes quiet briefly fires check 3. The vehicle's next listing assigns it a departure like any new listing, as in [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md).

### Terms

`GLOSSARY.md` now has **Continuing bus**, **Expected vehicle** and **Unmatched vehicle**.

- **Continuing bus** replaces "due-back bus" and "returning vehicle" across the map and tickets. The research branches keep their old wording.
- A continuing bus that has arrived and is waiting at the first stop stays a continuing bus until it starts or loses the departure. Check 3 depends on that.
- Whether an idle listed vehicle back from a trip on *any* line counts as expected is for [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md). If it does, that widens "same line" in the entry.

### On the map

An **unmatched vehicle** is a dark "?" pin, shown while it is outside the garage and inside the campus polygon. All 36 stops are inside campus, so a listed bus outside it is going somewhere riders can't use it.

- The pin names no line and carries no upstream colour. It appears in no stop sheet.
- Its sheet is titled "Unknown Ring" with the "?" icon, and has these rows: Departure: Unknown, Plate, Bus, Doors, Listed at. Under them: "No arrival estimate."
- The winter extra service stayed inside campus on the two days checked, so it would have shown as a "?" for its whole run. 06 DN 6789's parked day on 2026-04-29 was mostly inside campus (1,527 of 1,732 rows), so it shows too.
- This amends one line of the decision in [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md), which the ticket now carries.

Scripts and outputs: [assets/listed-vehicle-not-driving/](../assets/listed-vehicle-not-driving/README.md), run against the replay on branch `research/expected-vehicle-accuracy`.
