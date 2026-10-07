# How should ghost buses and arrival estimates look on the map?

Type: prototype
Status: resolved
Blocked by: 03

## Question

On a phone at a stop, how does a rider tell a tracked vehicle from a ghost bus, and how do they see upcoming arrivals?

- How a ghost bus pin differs from a tracked pin, and how uncertainty shows.
- How a rider picks a stop and reads its next arrivals, tracked and ghost.
- What the map shows when a line has no departures in progress.

## Comments

From [What should the new logger store?](05-logger-storage.md):

- **Assigned buses are for the live map.** About 8 min before a departure, upstream lists the vehicle it expects to drive it, usually still in the garage. The map can show that a departure has a bus, and where it's waiting, before the bus leaves. Otherwise it only knows once the bus starts, a median 1.0–1.4 min after departure time. The draft rules and the back-to-back gap are in the comments on [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md).
- **Departure states in progress** (not due yet, bus waiting, driving) are live state and aren't stored. How they read to riders belongs here.
- **A listed bus isn't always a driving bus.** Upstream's timetable expects a Sarı-Kırmızı 17:00 on default weekdays that doesn't exist, so it lists a bus at about 16:52. On 21 of 47 spring weekdays that bus never left `a2Metro`, sometimes sitting listed in the garage for about 50 min.

From [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md):

- **Tracked and ghost-bus estimates have a range.** The predictor hands over an estimate and its range. For a ghost bus's position the range is a stretch of route. For an arrival it's a time range. A departure that hasn't started gets no range.
- **Departures that haven't started get estimates too**, counted from their departure time.
- **When a departure becomes a ghost bus.**
  - From its departure time, unless a vehicle is expected to drive it: its assigned bus or a continuing bus.
  - While a vehicle is expected the departure is due, for at most 3 min past the departure time. If that vehicle loses the departure sooner, it becomes a ghost bus then.
  - How often this is wrong: [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).
- **A line and semester status with under 30 scored trips in the replay shows no estimates** ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)):
  - **Ghost buses**: no pin and no ghost-bus arrival estimates. The map says the departure is running, position unknown.
  - **Tracked buses**: no arrival estimates. The map shows how many stops are left instead. Live pins always stay.
  - Which lines show can change as history grows.
- **A range more than 6 min wide is marked** with a "!" ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).

### 2026-09-15 · prototype ready to react to

Three radically different phone UIs for the same live state, on real route geometry: [`assets/ghost-bus-map-ux/`](../assets/ghost-bus-map-ux/README.md) (`prototype.html`, built by `build.py`), published at https://claude.ai/artifact/MQnHM8LthAANHiS1qTHjd1. Switch with the yellow bar or `?variant=A|B|C`; the same bar picks one of six scenarios (ghost + tracked, bus waiting in garage, estimates hidden, continuing bus, nothing running, the never-tracked Mor 00:30).

- **A · Map + stop sheet**: ghost = dashed pin at the likely spot plus a translucent smear over the p10–p90 stretch of route. Uncertainty is geographic.
- **B · Arrivals board**: the stop is the unit; the time *range* is the headline, status is a plain sentence, a strip of the line sits under each row, the map is a peek panel. Uncertainty is a time range.
- **C · Line ladder**: pick a line; its stops as a vertical ladder with buses slotted between them, ghost = shaded band over the stops it is probably between. Uncertainty is a span of stops.

Positions, ranges and trip counts are a toy model; only geometry and timetable times are real.

The map is MapLibre GL on the user's OpenFreeMap style (`assets/ghost-bus-map-ux/src/basemap-style.json`). The published copy can't load the tiles, so only the local file shows the real basemap.

**To settle with the user (not for the agent to answer):**

1. Which variant, or which parts of which: the map smear (A), the range-first board (B), the ladder band (C)?
2. How should a ghost bus's uncertainty read to a rider: a stretch of route, a time range, or a span of stops?
3. When the replay hides estimates (Mor at 22:40 in the prototype): are "running, position unknown" and "10 stops away" the right words, and should the hidden ghost get any mark on the map at all?
4. A listed vehicle on no departure (06 DF 8063 at 16:52): a "?" pin at the garage with its plate, or nothing until it starts a trip?
5. Departures that haven't departed yet: list every one at the stop with a timetable-based time, or only the next?
6. An assigned bus waiting in the garage: a pin at the garage, a line in the list, or both?

### 2026-09-16 · round 2: Variant A carries the user's reactions

The user picked **A · Map + stop sheet** and answered the six questions. Their answers, now built into A (rebuild with `build.py`; the Artifact is not updated, it still shows round 1, because its sandbox blocks the tiles and the user checks locally):

- **Uncertainty reads as a time range.** A ghost bus's row leads with the range (10–13 min); a tracked bus shows one number with the range under it. The map keeps the dashed pin and the smear over the p10–p90 stretch.
- **Hidden estimates.** "Running, position unknown" and "N stops away" stay as the words. A hidden ghost gets no mark on the map: it's hidden for a reason.
- **A listed vehicle on no departure** is not shown while it sits in the garage. Once it moves it's an unidentified trip: a "?" pin where it is, no arrival estimate.
- **Every departure that hasn't departed yet is listed**, under "Not departed yet": minutes when within an hour, the clock time when later.
- **An assigned bus waiting in the garage** gets both a pin at the garage and a row.
- **Pins carry the section name** (Kırmızı, Sarı, Mor), not the plate. Rows name the section too: a bus on the red stretch is "Kırmızı Ring", not "Sarı-Kırmızı Ring".
- **Wording**: "no signal" everywhere the tracker is quiet. Trip counts and the "no tracked 00:30 in history" note are gone.
- **Gone from the map and the sheet**: campus and garage polygons, the semester/day/time display, the text pills (a small status icon after the section name instead, matching the pin).
- **New**: a stop finder (the 🔍 in the sheet head, or the pill at the top-left of the map when the sheet is closed; typed search, Turkish-insensitive), a × that closes the sheet, finger-sized targets around the stop dots, and a *words / p10–p90* toggle in the yellow bar to test the more statistical labels.
- **Lines with no departure in progress**: a line whose next departure is within an hour is drawn faint; a line starting later only appears in the list, as does a line that has finished for today.

**Still to settle with the user:**

1. Labels: *words* ("usually 2–3 min", "most likely 12 min", "probably between") or *p10–p90* ("p10–p90 2–3 min", "median 12 min", "position p10–p90")?
2. Lines not running: faint route when the next departure is within an hour, nothing on the map when later. Right rule?
3. With the range as the headline, is the smear on the map still wanted, or is the dashed pin enough?
4. Ghost pins lost the departure time under them (only "Sarı" now). Fine, or "Sarı · 17:05"?

### 2026-09-16 · round 3: the four questions answered

The user's answers, built into A (rebuild with `build.py`; the Artifact stays at round 1):

- **Words, not percentiles.** "usually 2–3 min", "most likely 12 min", "probably between X and Y" stay. p10–p90 might confuse and "9 times in 10" was hated. The toggle is gone.
- **Faint route within an hour stays.** Lacivert was invisible in the 17:12 scenario because it ran under Sarı-Kırmızı, so overlapping routes are now drawn side by side: a road that several drawn sections share is split into lanes 7 px apart, direction-aware (a section running the other way sits on its own side), and a stretch nobody shares stays on the centreline. Sarı and Kırmızı separate the same way where the line retraces a road.
- **Ghost bus: the dashed pin alone.** The translucent smear over the p10–p90 stretch was barely visible and hard to understand; it is gone (B's peek map loses it too). The ghost icon keeps the pin from reading as a known position.
- **No labels under pins; pins are tapped.** A pin opens a vehicle sheet. A live bus: colour (section), departure, plate, make and doors (real, from `data/vehicles.json`). A ghost bus: colour, departure, where it probably is, past trips of that departure, a confidence word (good / fair / low). A waiting bus adds when it was listed. An unidentified trip: plate, make, doors, "no departure matched", no estimate. Every vehicle sheet ends with what the bus means for the selected stop ("At Makine Mühendisliği: 2 min · usually 2–3 min"). The tapped pin gets a ring; × returns to the stop sheet, or to the closed map if the tap came from there.

**Still to settle with the user:**

1. Side-by-side lanes: does it read? A lane starts and ends with a small jog where a shared road begins or ends, and the gap is 7 px at every zoom.
2. The vehicle sheet: right fields? The "At <stop>" line is the agent's addition; the per-departure trip counts are fake numbers.
3. Confidence as one word (good / fair / low, from the width of the range and the trip count): right, or better as a sentence, or not at all?

### 2026-09-16 · round 4: the map loses its lines

The user's reactions to round 3, built into A (rebuild with `build.py`; the Artifact stays at round 1). Only A is built now; the A/B/C switcher is gone.

- **Side-by-side lanes regretted: the map got too complex.** Route lines are no longer drawn at all. Each moving pin gets a short arrow along its route to the next stop, so direction reads without the line: solid in the section colour for a tracked bus, grey dashes for a ghost bus, grey dots for an unidentified trip, with an arrowhead pointing into the stop. Because campus stops are 100–400 m apart and vanish under the 30 px pin at the zoom that fits a line, the arrow is at least 80 px on screen: zoomed out it ends at the first stop that far along, zoomed in at the next stop. Where stops are sparse (Mor's last leg) it ends mid-route at 160 px. Two buses into one stop queue their arrowheads.
- **A vehicle sheet draws what is left of that bus's route**, from the bus to the end of the line, under the arrows. The past is not drawn. A bus waiting at the garage gets the whole line, and the garage stays in the map's extent while a bus waits there.
- **The "At <stop>" line is gone** from the vehicle sheet.
- **Confidence in statistics terms.** "good / fair / low" sounded too simple. The ghost sheet now says "Confidence: p10–p90 ±1.4 min" and "Past trips: n = 54 of this departure".
- **"Departed", never "left".** Rows and sheets say "departed 16:40", "departs 17:35", "Not departed yet"; the user liked "Departure" on the vehicle sheet and wants that family everywhere.
- **Lines starting within the hour** lost their faint route with everything else; their stops are dim dots and they keep their chip in the top bar.

**Still to settle with the user:**

1. The arrow: at the zoom that fits a line it reaches past the next stop (the 80 px minimum), and the ghost's arrow is grey dashes rather than the section colour. Right?
2. Confidence wording: "p10–p90 ±1.4 min" and "n = 54" as two rows. Or σ, or one row?
3. With no routes drawn, do the dim dots of a line about to start read at all, or should those lines only live in the top bar until they run?

### 2026-09-16 · round 5: dots and pins only

The user's reactions to round 4, built into A (rebuild with `build.py`; the Artifact stays at round 1):

- **The arrows are gone.** The user hated them, and disliked seeing several buses' route pieces on the map while a stop was selected. Until a pin is tapped the map is stop dots and vehicle pins, nothing else.
- **The remaining route stays, on the bus sheet only.** Tapping a pin still draws what is left of that bus's route, from the bus to the end of the line, now with no arrow on top of it. A waiting bus gets the whole line.
- **Confidence stays as "p10–p90 ±1.4 min".** The "n = 54" row is gone; no standard deviation.
- **The top bar chips are gone**; the map runs to the top of the screen.

Nothing is left open on this ticket from the agent's side.

## Answer

A full-screen map that stays quiet until touched: stop dots and vehicle pins, no route lines. A stop opens a sheet of its next buses; a pin opens a sheet about that bus and draws what is left of its route. Settled over five rounds of the user reacting to [`assets/ghost-bus-map-ux/`](../assets/ghost-bus-map-ux/README.md), captured on branch `prototype/ghost-bus-map-ux` (the asset is not on `main`; `git checkout prototype/ghost-bus-map-ux -- .scratch/ring-tracker-v1/assets/ghost-bus-map-ux` brings it back). The prototype ran on MapLibre GL with the user's OpenFreeMap style; nothing below depends on the library.

### The map

- **Stop dots** for every stop. Should be easy to click and easy to understand which one is the selected stop.
- **Vehicle pins, no labels.** A tracked bus: a pin in its section colour (Kırmızı, Sarı, Mor) with a heading notch. A ghost bus: pin in its section colour at its most likely spot; the ghost icon keeps it from reading as a known position. A bus expected to drive a departure that hasn't departed: a ⏱ pin where the bus is, at the garage or anywhere else, until 3 min past the departure time ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). An unmatched vehicle: a dark "?" pin where it is, never in Gri Ring's grey ([What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md)), while it is outside the garage and inside campus. It names no line and carries no upstream colour ([What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md)). A ghost bus on a line with under 30 scored trips in that semester status gets no pin ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)).
- **Nothing else.** Rejected on the way: a translucent smear over the p10–p90 stretch of route, whole route lines (with or without side-by-side lanes on shared roads), a short arrow from each pin to its next stop, labels under pins, a top bar of line chips, campus and garage polygons, a clock. Each made the map busier without telling a rider more.
- **The stop finder**: a pill at the bottom of the map when the sheet is closed; typed search, Turkish-insensitive.

### The stop sheet

Tap a stop dot or find it by name. One row per arrival, in time order ([Which stops and passages get an arrival row?](25-arrival-estimate-stops.md)). A row with no arrival time is placed by its departure time. Each row is named by the section the bus departs the stop on ("Kırmızı Ring") with a status icon that matches the pin:

- **Tracked**: one number, "2 min", with "usually 2–3 min" under it, and "2 stops away · departed 16:40". A "usually" range more than 6 min wide gets a "!" next to it ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). On a line with under 30 scored trips in that semester status: "N stops away" and "Estimates for Lacivert Ring aren't reliable enough to show."
- **Ghost bus**: the range leads, "10–13 min", with "most likely 12 min" under it, and "Departure 17:05, no signal. Probably between BÖTE Karşısı and ODTÜKENT Spor Salonu." The two stops are read from the ghost bus's stop ranges: the last stop along the route whose range has ended, and the first whose range hasn't begun ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). Until a range has ended the first is the line's first stop, and with none still to begin the second is the line's last stop. A range more than 6 min wide gets a "!" next to it. On a line with under 30 scored trips in that semester status: "running · position unknown" and "Estimates for Lacivert Ring aren't reliable enough to show." That row stays at every stop until the ghost bus is finished: once even the late end of its range has the bus at its last stop. The backend works the range out there too and uses it for this only. With no profile, the ghost bus is finished when its window closes.
- **Waiting**: minutes to the stop with "departs 20:30", and where the bus is: "Bus is at the garage, departs A1 Kapısı at 20:30." only while its latest fix is inside the garage, "Bus is waiting at A2 Metro Çıkışı, departs at 15:30." within 150 m of the first stop, and "Bus is on its way to A1 Kapısı, departs at 18:20." anywhere else. Past the departure time, while its bus is still expected and for at most 3 min, the row reads "due 20:30" and "Bus is waiting at A1 Kapısı, due to depart now." An unstarted departure with no expected bus is a ghost bus from its departure time ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)).
- **Not departed yet**: every remaining departure of the service day, under a "Not departed yet" heading: minutes when within an hour, "~22:05" when later. When a continuing bus still on its trip is expected to drive it: "The 14:30 bus should be back by 15:22 to drive it." The time is the likely time at the last stop of the trip the bus is on, and the sentence is left out on a line whose estimates don't show. Once back, it reads like a waiting bus, by where it is, and another line's departure time is never shown. On a line with under 30 scored trips in that semester status the row has no minutes: "departs Doğu Yurtlar at 19:00", naming the line's first stop, and "Estimates for Lacivert Ring aren't reliable enough to show." ([Assemble the v1 spec from the decisions](36-spec-assembly.md)).
- **Unmatched vehicles** appear in no stop sheet: they belong to no line and get no arrival estimate.
- **Lines finished for today**: "Mor Ring finished for today · first tomorrow 20:30". Only a line that had a departure today reads this. A line that doesn't run today isn't mentioned in the sheet.

Kırmızı rows name a Sarı-Kırmızı departure by its first section: "departs 17:05 as Sarı Ring", "departed 16:40 as Sarı Ring".

Words, not percentiles: "usually", "most likely", "probably between", "no signal". No "p10–p90" in rows, no "9 times in 10", no trip counts. "Departed" and "departs", never "left" or "leaves".

### The vehicle sheet

Tap a pin; the pin gets a ring and the map draws what is left of that bus's route, from the bus to the end of the line (the past isn't drawn; a bus waiting at the garage gets the whole line). Title: section swatch, section name, status icon; a line of status ("Tracked · departed 16:40").

- **Tracked or waiting**: Departure, Plate, Bus (make and model from `data/vehicles.json`), Doors; a waiting bus adds Listed at.
- **Ghost bus**: Departure, Probably between, Confidence as "p10–p90 ±1.4 min". No trip count, no standard deviation, no good/fair/low word.
  - Probably between reads as in the stop sheet.
  - Confidence is half the time between the two ends of the range at the next stop. The next stop is the first stop a rider can board whose likely time hasn't passed, or the last such stop once none is left.
  - It gets a "!" when that stop's row has one.
- **Unmatched vehicle**: titled "Unknown Ring" with the "?" icon; Departure "Unknown", Plate, Bus, Doors, Listed at, and "No arrival estimate."
- **No "at your stop" line**: the stop sheet already says that.
- × returns to the stop sheet, or to the closed map if the pin was tapped from there.
