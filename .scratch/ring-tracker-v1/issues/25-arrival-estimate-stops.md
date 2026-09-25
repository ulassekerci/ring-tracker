# Which stops and passages get an arrival row?

Type: grilling
Status: open

## Question

A stop's sheet lists one row per arrival, and every remaining departure of the service day ([How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md)). The predictor can estimate every stop passage of every trip. Should every one become a row?

- **First and last stop.** Every line's last stop is its first stop. At `a2Metro`, `a1Kapisi` and `doguYurtlar`, riders wait for the next departure ("departs 15:30"). Does a bus coming back to end its trip also get a row? It may be the continuing bus for that departure.
- **Stops a trip passes twice.** Sarı-Kırmızı passes `makine`, `endustri`, `yuva` and `mimarlik` once on Sarı and once on Kırmızı. Gri passes `isaOutbound`, `havacilik`, `isaInbound`, `odtukentSporInbound`, `teknokentInbound`, `iibf` and `rektorluk` twice. Two rows for one bus, or only the next pass?
- **`doguYurtlar` on Sarı-Kırmızı** is where Sarı ends and Kırmızı begins. Riders there board a bus going on as Kırmızı. One row or two?
- **Out-and-backs.** A stop sits on the first pass that has it on the right-hand side, so `havacilik` is on the way back on every line ([Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md)). Does a bus on the way out to `havacilik` get a row there?
- How far ahead does a tracked or ghost bus's row reach: to the end of its trip, or also to its vehicle's next trip?
