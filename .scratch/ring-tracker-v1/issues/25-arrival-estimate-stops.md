# Which stops and passages get an arrival row?

Type: grilling
Status: resolved

## Question

A stop's sheet lists one row per arrival, and every remaining departure of the service day ([How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md)). The predictor can estimate every stop passage of every trip. Should every one become a row?

- **First and last stop.** Every line's last stop is its first stop. At `a2Metro`, `a1Kapisi` and `doguYurtlar`, riders wait for the next departure ("departs 15:30"). Does a bus coming back to end its trip also get a row? It may be the continuing bus for that departure.
- **Stops a trip passes twice.** Sarı-Kırmızı passes `makine`, `endustri`, `yuva` and `mimarlik` once on Sarı and once on Kırmızı. Gri passes `isaOutbound`, `havacilik`, `isaInbound`, `odtukentSporInbound`, `teknokentInbound`, `iibf` and `rektorluk` twice. Two rows for one bus, or only the next pass?
- **`doguYurtlar` on Sarı-Kırmızı** is where Sarı ends and Kırmızı begins. Riders there board a bus going on as Kırmızı. One row or two?
- **Out-and-backs.** A stop sits on the first pass that has it on the right-hand side, so `havacilik` is on the way back on every line ([Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md)). Does a bus on the way out to `havacilik` get a row there?
- How far ahead does a tracked or ghost bus's row reach: to the end of its trip, or also to its vehicle's next trip?

## Answer

**A row for every stop passage a rider can board, up to the end of its bus's trip.** Settled with the user over three rounds. Headsigns follow GTFS: `stop_headsign`, and the loop-route examples in MobilityData's best practices.

### Which stop passages get a row

- **A trip's end gets no row.** Nobody boards a trip as it finishes. A line's first stop shows only its departures ("departs 15:30"), and a continuing bus coming back to drive one is already in that departure's row ("The 14:30 bus should be back by 15:22 to drive it."). A stop in the middle of another line's trip, such as `a1Kapisi` on Gri, still gets that line's rows.
- **Every other stop passage gets a row**, for tracked buses, ghost buses and departures not yet started alike. A stop a trip passes twice gets two rows.
  - **Sarı-Kırmızı** passes `makine`, `endustri`, `yuva` and `mimarlik` once on Sarı and once on Kırmızı, 5 km apart. The section names tell the two rows apart.
  - **Gri** passes stops twice within one section: Gri Sabah at `isaOutbound`, `havacilik`, `isaInbound`, `odtukentSporInbound`, `teknokentInbound`, `iibf` and `rektorluk`, Gri Akşam at the first three. The two go different ways. At Teknokent Karşısı the first heads into campus and the second, 10 km later, to A2 Metro. These rows carry a headsign.
- **`doguYurtlar` on Sarı-Kırmızı is one stop passage and one row**, since the sections meet there.
- **Out-and-backs add no row.** `havacilik`'s one row is timed to its stop passage on the way back, where riders board. A bus on the way out keeps counting down through the tip.
- **A bus's rows end with its trip.** Its vehicle's next trip shows as that departure's rows, estimated from the departure time like every departure not yet started.

### Naming a row

**By the section the bus departs the stop on.** At `doguYurtlar` that is "Kırmızı Ring", with "departed 16:40 as Sarı Ring" or "departs 17:05 as Sarı Ring" under it, like every Kırmızı row. It is the trip riders board and the card they read: drivers flip it to red while waiting there. GTFS models the same thing as two linked trips, an in-seat transfer. The first trip has no departure at its last stop, so the stop lists the second.

### Headsigns

- **At a stop its section passes twice, a row says "to <headsign>"**: the first of the section's headsigns after that stop passage. Gri Sabah and Gri Akşam get, in `data/lines.json`:

  ```json
  "headsigns": ["doguYurtlar", "a2Metro"],
  ```

  The first stop passage reads "to Doğu Yurtlar", the second "to A2 Metro Çıkışı". Rows at other stops carry no headsign. On Sarı-Kırmızı the section name already does the job.
- **Written out, the last one included**, as GTFS does. "The next stop that is some line's first stop" gives the same labels on every Gri repeat today, but a list is plainer to read and to change.
- **Loading fails** when a headsign isn't one of the section's stops, or when a stop the section passes twice would get the same headsign, or none, on both its stop passages.
- GTFS's own pattern for this shape is "destination via waypoint", "A2 Metro Çıkışı via Doğu Yurtlar". It is longer on a row, and "to Doğu Yurtlar" was kept.

### When a row goes away

- **Tracked**: it reads "now" while the bus is at the stop and drops at its departed stop passage.
- **Ghost bus**: it drops once its p90 arrival has passed.
- **First stop**: the departure's row drops at the start and comes back if the start is taken back ([Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md)).
