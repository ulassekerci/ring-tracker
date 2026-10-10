# 55: Tracked buses on the map

Status: resolved
Blocked by: 45, 49

## What to build

A bus that starts a departure shows as that departure's bus, on the map and in the stop sheets.

- **A start shows at its leave-event**, as soon as the first three steps of the start rule name a departure. The departure reads "departed" from then.
- **The start is taken back** only on evidence: the vehicle goes into the garage or comes back to the first stop before it confirms, or step 4 rejects it.
- **The bus** is a pin in its section's colour, with rows at the stops ahead of it and a vehicle sheet.

Estimates come with [58](58-estimates-for-tracked-buses.md). Until then a tracked bus reads as it does on a line whose estimates don't show: its pin on its latest fix, and "N stops away". Lost tracking comes with [61](61-lost-tracking-and-blind-spots-on-the-map.md). Until then a trip ends on the map when its listing closes.

Rules and numbers: [part 6](../spec.md#6-live-rules), A departure's states, and A start, and a start taken back; [part 4](../spec.md#4-derivation), Starts; [part 7](../spec.md#7-the-two-responses-and-the-page), the tracked lines of the live response, The map, The stop sheet and The vehicle sheet. Detail: [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md), [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The live rule:

- [x] The backend runs the start rule and the trip rules of the derivation on the record as it reads it: the same code, with nothing copied.
- [x] A start shows at its leave-event, once steps 1–3 name a departure. The departure is tracked from then, whichever vehicle it is and whatever state the departure was in.
- [x] The vehicle's trip opens there too, so a later leave-event is that trip passing through.
- [x] The start is taken back when, before it confirms, the vehicle is in the garage, which is known 2 min after it goes in.
- [x] It is taken back when, before it confirms, the vehicle comes back within 200 m of the first stop.
- [x] It is taken back when step 4 rejects it, whenever that comes.
- [x] Then the vehicle's trip is closed, its tracked pin goes, and the departure is unstarted again. It can be started again.
  - In the garage: the vehicle isn't shown.
  - Back at the first stop, or rejected by step 4: the vehicle is an unmatched vehicle.
- [x] 25 min without confirming, while listed and out of the garage, changes nothing live.
- [x] A tracked trip on the map ends on arrival, or when its vehicle starts another trip.
- [x] A backend restarted mid-trip shows the same trips.
- [x] A past day's record run through the live rules gives the trips the derivation stored for that day. The only differences are starts that never confirmed and were never taken back.

The response:

- [x] A tracked departure names its vehicle and says when it started.
- [x] It adds the point its estimates count from: its latest fix, as a place along the path and a time.

The page:

- [x] A tracked bus is a pin in its section's colour with a heading notch, on its latest fix.
- [x] Its rows read "N stops away", with "Estimates for Lacivert Ring aren't reliable enough to show." A row shows only at stop passages still ahead of the bus, and the bus's rows end with its trip.
- [x] Kırmızı rows name the departure by its first section: "departed 16:40 as Sarı Ring".
- [x] At a first stop, a departure's row drops at its start and comes back if the start is taken back.
- [x] A row's status icon matches the pin.
- [x] The pin opens the vehicle sheet: section swatch, section name and status icon, then "Tracked · departed 16:40", then Departure, Plate, Bus and Doors.
- [x] While the sheet is open, the pin has a ring and the map draws what is left of the section that bus is on, from the bus to the section's end. No other route line is drawn.
- [x] Tests on made-up records cover a start, each way it is taken back, and a second vehicle starting the departure afterwards.
- [x] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables.

## Comments

Built on 2026-10-10:

- **The rules are the `Trips` class**, `apps/backend/src/trips/trips.ts`, for both. The derivation gives it a day's rows and asks `settled()`. The backend gives it each read's rows, in `Today.take`, and asks `standing()`: the starts that stand, each with its trip.
  - `take(row)` moved into the class, and the order of a day's rows is `inTimeOrder` in `record/service-day.ts`, which both use.
  - A listing's close is the one row a later read brings from before rows the backend already took: the logger writes it a few polls after the time it gives it. The rules read it for its vehicle alone, so they make the same of it.
  - At 06:00 the backend starts the new day's rules with the listings that are open, as the derivation starts a day.
- **A start is taken back by the backend's clock**: 2 min into its vehicle's stay in the garage, at the next refresh, as an unmatched vehicle stops being shown. The user chose this over the time of the record's last successful poll, which it was built with first.
  - The clock is ahead of the rows the backend has read, by the time a poll takes to reach it: about 3 s. So the backend can take a start back before it reads a row polled short of the 2 min. The derivation, and a backend started later, read that row first.
  - Two rows can then be read differently: the vehicle's own next fix outside the garage, which the others keep its trip for, and another vehicle's leave-event in that departure's window, which the others don't start the departure with. Either takes a stay that ends, or a leave-event that comes, in those few seconds.
  - While upstream can't be reached the clock goes on, so a start is taken back 2 min into the stay with no newer fix.
- **A trip that ends leaves the response at once**, with its departure: on arrival, when its vehicle starts another trip, or when its listing closes. The user should know this one.
  - A trip that resumes is back as tracked, with its departure.
  - So a line reads "finished" as soon as its last trip of the day is lost, and unfinished again if that trip resumes. 61 gives a lost trip its ghost bus.
  - **While upstream can't be reached no departure is tracked**, as no vehicle is shown then. The departures no vehicle started stay as they were. A line whose last departure is tracked reads "finished" meanwhile, under the banner.
- **A tracked departure's vehicle is shown wherever it is**: the garage and the campus polygon leave out only a vehicle no departure names.
- **The response**, as part 7 has it:
  - A tracked departure's vehicle is sent by its plate alone. An unmatched vehicle keeps its fix and when it was listed.
  - A tracked departure has `vehicle`, `startedAt` and `fix`: `place`, in whole metres along its line's path, and `time`. A trip whose projection kept no fix yet says place 0 at its start.
  - **A page loaded before this backend is deployed breaks at the first tracked vehicle**, until it is reloaded: it puts every vehicle on the map by a `lat` and `lng` that one doesn't have. The user should know this one.
- **The pin is where the line's path puts `fix.place`**, not on the fix's own coordinates, which the response no longer sends for it. So it is on the route line, as far from the fix as the fix is from the path. The user should know this one.
  - The line's path is its sections' paths joined. The pin's section, for its colour and the sheet's title, is the one that place is on, and the notch points the way the path runs there.
  - The page got `@turf/along`, `@turf/bearing`, `@turf/length` and `@turf/line-slice-along`. Its own script is 404 kB with them, 120 kB gzipped. It wasn't measured without them.
  - **A tracked bus has no pin until the route data has arrived**, as its place means nothing without the path.
  - The bus in the pin is dark on a light section, as Sarı Ring is, and white on the others. The notch has a dark edge, which the prototype's doesn't, so that it shows on the map's light ground.
- **A row's status icon is in the row's section's colour**, as in the prototype. So at a stop on Kırmızı Ring the icon is red while the pin is still yellow on Sarı Ring. The user should know this one.
- **"departed 16:40" is when the trip started**, its leave-event, as part 7's "departed 20:32 (2 min late)" has it. The vehicle sheet's Departure row is the timetable's time.
  - **"(4 min late)" follows the time** when the start reads a later minute than the departure time: the minutes between the two as the page reads them. A start at 16:44:53 for the 16:40 reads "departed 16:44 (4 min late)". One in 16:40's own minute, or before it, has none. The user asked for it here, ahead of 56.
  - It is in the rows and in the vehicle sheet's status: "Tracked · departed 16:44 (4 min late)". On a Kırmızı row it comes before the section: "departed 16:44 (4 min late) as Sarı Ring".
  - **In brackets, right after the time**, which the user asked for: "departed 16:44 as Sarı Ring, 4 min late" read as if the bus were 4 min late now. Part 7 had a comma, and has the brackets now.
- **"N stops away" counts the stop passages from the vehicle to the row's**, with the row's.
  - **A row reads "now" while its vehicle is at the stop**, from 40 m before it along the path to 40 m after, and drops beyond that: where a stop passage has the stop reached and departed. The user asked for it here, ahead of 58: a bus at the stop is when a rider most needs its row.
  - The page reads it from `fix.place`. At a line's first stop a departure's row still drops at its start.
  - With estimates, "now" in place of the minutes stays 58's.
- **The route line** is a GeoJSON source of the map with two line layers: a dark edge, then the section's colour. It stays in colour while the pins are grey.
  - **Only the section the vehicle is on is drawn**, from the vehicle to the section's end, which the user asked for. So a vehicle on Sarı Ring has no red line until it is on Kırmızı Ring. The criterion above and the spec said "to the end of the line" before, and were changed.
  - It is the section the pin's colour is from. In a section's last metre there is no line.
  - Two ways of drawing all that is left of the line were built first, and the user liked neither. Sarı Ring and Kırmızı Ring share 1.4 km of road, both driving it north, and 140 m more near the line's end, driven opposite ways.
  - With the earlier section over the later one, that road was yellow alone.
  - With the line split down its length, half its width in each colour, the two ends of that road didn't look right. The yellow had to cross the red at one end. And at about 6.6 m to the pixel the line is about 27 m of ground wide, where the turns at the junctions have radii of 7 to 14 m.
  - **A waiting bus's line and a ghost bus's follow the same rule now**, in the spec and in 56 and 59: the whole of the departure's first section, and what is left of the section the pin is on. The user said it of the section a bus is on, not of a waiting bus. The user should know this one.
- **`Swatch`** is the section's square, taken out of the stop sheet for the vehicle sheet to use.
- **Every recorded day through the live rules**: 328 days, 2025-09-29 to 2026-10-09, on the imported record. No day differs from what the derivation gives. 7 starts stand live that the derivation declines: never confirmed, never taken back.
  - **This was run before the take-back went to the backend's clock**, and wasn't run again. Each read's time in it was its last successful poll's, so it says nothing of a clock that is ahead of the rows.
  - Run by a script that isn't kept. Each day went through the rules two ways, and both were compared with the derivation: its trips, their starts, ends and how they ended, and how many fixes and stop passages each kept. The derivation's were compared with the stored `trips` too.
  - **As a backend that ran all 328 days**: one `Today`, given a read every 3 s, with each listing's close 30 s after its time, through every 06:00.
  - **As a backend started at the day's end**: the day as one read. A day is 2,131 rows on average and took 78 ms, 393 ms at most.
  - **Memory**: the script's heap peaked at 151 MB with a day's rows in it, and was 17 MB after a collection at the end, with the `Today` of 328 days still held. So what the rules keep doesn't grow from day to day. The backend's own process wasn't measured.
  - The imported record has no blind spot, so no day had one.
- **In the browser**, 375 × 812, with 2026-10-08's rows fed into a local logger's tables over the 16:00, 16:20 and 16:40 Sarı-Kırmızı:
  - A backend started mid-trip showed the trips that were on.
  - The 16:20 started at 16:21:02 and the 16:40 at 16:44:53. The 16:40 was on the page with the next answer, within 3 s, and A2 Metro's row for it dropped then.
  - The 16:00 arrived at 16:42:50: its pin and rows went, and its vehicle was an unmatched vehicle until it started the 16:40.
  - Pins were yellow on Sarı Ring and red on Kırmızı Ring, each with its notch. The open sheet's route line ran yellow, then red, from the pin to the line's end, as it was drawn then.
  - **No start was taken back in that window**, so the page wasn't seen taking one back. That is in the tests.
- **"now" and "4 min late" were looked at apart**, 375 × 812, with a made-up live response on the real route data: Teknokent's sheet read "now" over "departed 20:45, 4 min late" for a vehicle 10 m past the stop, and "3 stops away" over "departed 20:49" for the one behind it. The first one's sheet read "Tracked · departed 20:46, 4 min late", a minute on.
  - With the brackets, the same way: Doğu Yurtlar's Kırmızı row read "departed 21:08 (4 min late) as Sarı Ring" on one line, Rektörlük's Sarı row "departed 21:08 (4 min late)", and the sheet "Tracked · departed 21:08 (4 min late)".
