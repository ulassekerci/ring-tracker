# Lost-tracking prototype (throwaway)

Asset of [How should the map show a tracked bus that loses its tracking mid-trip?](../../issues/23-tracking-lost-mid-trip.md). A copy of the [waiting-bus prototype](../../issues/16-waiting-bus-after-departure-time.md) (branch `prototype/waiting-bus-after-departure`), with the map and stop sheet from [ticket 07](../../issues/07-ghost-bus-map-ux.md). It shows one tracked trip at a time, with a time slider across the moment its tracking goes.

The prototype (`build.py`, `src/`, `vendor/`, `prototype.html`) is on branch `prototype/tracking-lost-mid-trip`, not on `main`. To bring it back: `git checkout prototype/tracking-lost-mid-trip -- .scratch/ring-tracker-v1/assets/tracking-lost-mid-trip`. `checks/` is on both.

## Rounds

- **Round 1** (2026-09-25): A "Carry on", B "Last seen", C "Upstream decides". The user picked A's switch after 60 s, but a bus without signal should look like any other ghost bus.
- **Round 2** (2026-09-25): D "Carry on as a ghost", the default. The user picked D. Its estimate is the tracked one made at the last fix, and whether it shows follows the ghost-bus bar, so on a line and semester status without ghost buses the bus disappears at the switch.

## Run

```bash
python3 .scratch/ring-tracker-v1/assets/tracking-lost-mid-trip/build.py
open .scratch/ring-tracker-v1/assets/tracking-lost-mid-trip/prototype.html
```

The URL takes `?variant=A|B|C|D&scenario=<id>&outcome=<id>&t=<minutes from the departure time>`. The controls pick a variant, a scenario, what really happens and the time; ← → cycle the variants, and ▶ plays the slider in 10 s steps. The yellow bar prints what the live side sees at that moment (listed or not, the latest fix and its age) and what the bus is really doing.

| variant | switches when | pin between fixes | pin after the switch | rows after the switch |
|---|---|---|---|---|
| A · Carry on | latest fix over 60 s old, or the listing closes | glides along the route at the bus's pace | faded bus, still gliding from the last fix | a range: "No signal since 16:47 … probably between X and Y" |
| B · Last seen | latest fix over 60 s old, or the listing closes | sits on the latest fix | faded bus on the last fix, tagged "6 min ago" | no estimate: "No signal. Last seen at Jeoloji at 16:47" |
| C · Upstream decides | the listing closes | sits on the latest fix | ghost bus, carried on from the last fix | a ghost-bus range |
| D · Carry on as a ghost | latest fix over 60 s old, or the listing closes | glides along the route at the bus's pace | ghost bus, gliding from the last fix | ticket 16's ghost row and sheet: "Departure 16:30, no signal. Probably between X and Y" |

All four estimate the same way: the arrival estimate made at the latest fix, counted down since then. A bus back on the route ahead within 15 min of its listing closing is tracked again (ticket 05's resume rule). One listed again anywhere else ends the trip on the map, and so does its late estimate reaching the last stop.

| scenario | outcomes |
|---|---|
| `sari-dead` · Sarı-Kırmızı 16:30, tracker dies at Jeoloji | never listed again; listed again 9 min later, 2.5 km on; stands at Jeoloji 9 min, then listed again there |
| `gri-closed` · Gri Akşam 20:30, upstream closes the listing at A1 Kapısı | drives the rest without signal |
| `sari-stand` · Sarı-Kırmızı 11:30, stands at Rektörlük with a working tracker | stands 2.6 min; stands 1.6 min |

## What is fake

Positions, ranges and the other departures come from the toy model in `src/engine.js`: 280 m/min, dwell included. So the clock times differ from the real cases (Jeoloji comes at minute 17, not 10.5). `src/timeline.js` scripts the bus, its tracker and upstream's listing:
- fixes every 25 s while driving, none after 30 s standing;
- upstream drops a silent tracker 4.6 min after its last fix;
- the logger closes the listing 10 polls later.

The geometry, the Summer School 2026 timetable, the plates and the vehicles are real.

## checks/

`checks/lost_trips.py` reads the extract of branch `research/same-day-adjustment`: set `SDA_EXTRACT` to its `extract/` folder. Its output is `checks/out/lost_trips.txt`, and the outcomes are scripted from it:

- **How many trips are lost, per line and semester status**, and where on the route. Gri Akşam out of semester loses 26 of 39, all at about 54% of the route (A1 Kapısı).
- **What came next**: 149 of 240 are never listed again within 3 h. 15 are resumed, listed again 6–14 min later. 34 come back in the garage, 32–124 min later.
- **Fix age at the last row of lost trips**, where the rows carry upstream's fix time (August 2026 on):
  - Dead trackers: 216–282 s. Upstream serves the stale fix for about 4–5 min, then drops the bus.
  - Gri Sabah and Gri Akşam: 0 s. Upstream closes the listing while the tracker is fine.
- **Fix age over every row of arrived trips**: p99 18 s. Only 4 of 494 trips went over 60 s, all standing still, at 96–156 s.
- **Silent stretches while moving**, on trips not lost.
