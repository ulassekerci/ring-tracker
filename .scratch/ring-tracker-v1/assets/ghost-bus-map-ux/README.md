# Ghost-bus map UX prototype (throwaway)

Asset of [How should ghost buses and arrival estimates look on the map?](../../issues/07-ghost-bus-map-ux.md).

Round 1 (2026-09-15) offered three radically different phone UIs for the same live state. The user picked **A · Map + stop sheet**; rounds 2 to 5 (all 2026-09-16) fold their reactions into it. Since round 4 only A is built: `src/variant-b.js` (arrivals board) and `src/variant-c.js` (line ladder) stay in `src/` for parts but are not part of `prototype.html`.

**A · Map + stop sheet.** A full-screen map with stop dots, no route lines. Tap a stop, or find it by name (the 🔍 in the sheet head, or the pill at the top-left when the sheet is closed; typing `yuk` finds Yüksel), and read its arrivals in a bottom sheet: a tracked bus shows one number with its usual range under it ("2 min · usually 2–3 min"), a ghost bus leads with the range ("10–13 min · most likely 12 min · probably between BÖTE Karşısı and ODTÜKENT Spor Salonu"). Rows name the section (Kırmızı Ring, not Sarı-Kırmızı Ring) with a status icon that matches the pin.

Until a pin is tapped the map is only stop dots and pins: a tracked bus (solid, section colour, a heading notch), a ghost bus (dashed grey), a bus waiting at the garage (⏱), an unidentified trip ("?"). Pins carry no labels; tap one for a vehicle sheet. A live bus: colour (section), departure, plate, make and doors. A ghost bus: colour, departure, where it probably is, "Confidence: p10–p90 ±1.4 min". A waiting bus adds when it was listed. While a vehicle sheet is open the map draws what is left of that bus's route, from the bus to the end of the line; the past is not drawn, and a bus still waiting at the garage gets the whole line (and the garage stays in the map's extent while a bus waits there). × returns to the stop sheet, or to the closed map if the tap came from there.

The bar at the bottom picks a scenario (`?scenario=<id>`):

| id | what it shows |
|---|---|
| `weekday-1712` | Sarı-Kırmızı: a tracked 16:40, a ghost 17:05, and a listed bus (06 DF 8063) driving on no departure, so a "?" pin. A second listed bus (06 DF 8065) sits in the garage and is deliberately not shown. Lacivert starts within the hour: its stops are dim dots |
| `weekday-2026` | Lacivert and Kahverengi tracked, Mor 20:30 with its assigned bus waiting in the garage (pin at the garage and a row; its sheet draws the whole Mor line) |
| `weekday-2240` | Mor misses the replay bar: the 22:30 ghost has no pin ("running, position unknown"), the tracked 21:50 shows stops left instead of minutes beyond 10 min |
| `saturday-1505` | Summer weekend, Gri Sabah: the 15:30 has no assigned bus but the 14:30's vehicle is due back in time; the rider's stop (Rektörlük) is visited twice |
| `weekday-0840` | Nothing running: Sarı-Kırmızı 09:00 is within the hour, so its stops are dim dots and the sheet lists the whole day |
| `friday-0038` | Mor 00:30, the departure that is never tracked: a ghost from its departure time |

Every other departure of the service day comes from `data/schedule.json` (default timetable): earlier ones are done, later ones are "not departed yet". A line whose next departure is within an hour shows its stops dimmed; a line starting later only appears in the list. There is no top bar: the map runs to the top of the screen, with the stop finder pill at the top-left when the sheet is closed.

## Run

```bash
python3 .scratch/ring-tracker-v1/assets/ghost-bus-map-ux/build.py
open .scratch/ring-tracker-v1/assets/ghost-bus-map-ux/prototype.html
```

`build.py` inlines `data/lines.json`, `data/stops.json`, `data/vehicles.json`, the default block of `data/schedule.json`, the geojson and `src/basemap-style.json` into `src/` and writes `prototype.html`. MapLibre GL 5.6.0 (the last build with a browser global) and the fonts load from CDNs, so it needs internet.

## Basemap and the route

The map is MapLibre GL with the user's OpenFreeMap style (`src/basemap-style.json`, tiles from `tiles.openfreemap.org`). The remaining route is a GeoJSON line layer (`drawRoutes` with `from`); stops, pins and labels are HTML markers so they keep the shared CSS. The first load fetches the tile index, sprite and glyphs, so the basemap can take a few seconds to appear.

What was tried and dropped on the map: the p10–p90 smear over the route (round 1–2), whole route lines with side-by-side lanes on shared roads (round 3), and a short arrow from each moving pin to its next stop (round 4). The user found each of them noise; the stop dots and pins alone, with one bus's remaining route while its sheet is open, is what stayed.

The published Artifact copy can't reach the tile server, so the user asked not to update it after round 1; it still shows round 1. The local file is the reference.

## What is fake

Positions and ranges come from a toy model in `src/engine.js` (280 m/min, a 1.2 min usual late start, ranges that widen with time; the ±minutes on the ghost sheet is the toy range's half-width). Geometry, timetable times and the vehicles (plate, make, model, doors from `data/vehicles.json`) are real. The predictor's real numbers are in the ticket that chose it.
