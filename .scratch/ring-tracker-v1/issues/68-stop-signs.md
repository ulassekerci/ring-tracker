# 68: Stop signs, and zooming in on a stop with a close neighbour

Status: ready-for-agent

## What to build

The stop dots don't look like bus stops and are hard to tap, and from far out a rider can't tell a stop from the one across the road, 8–23 m away.

- **A stop sign in place of each dot**: a teal square with a white D, as on Turkey's bus stop signs ("Durak"), centred on the stop. Below zoom 15.5 it is a small teal square with no D, and its target is smaller with it. The selected stop's sign is a size up, always has its D, and has a teal ring outside its white edge. Pins stay over signs, and a sign a pin covers stays where it is: the stop finder finds it.
- **The basemap's own bus stops go**, so every bus stop on the map is one of ours. Its other transit, such as the metro, stays.
- **A selected stop with a close neighbour is zoomed in on**, until the stop closest to it is 48 px away on screen, up to zoom 18. One rule for every stop, with no cut-off for "close": a stop in a pair across the road zooms to about 17–18, Ziraat only from further out than 14.7, A1 Kapısı almost never. It applies however the stop is selected: from its sign, from the stop finder, or as the sheet the page reopens. Gıda's two stops, 8 m apart, still nearly touch at 18, and that is accepted.
- **The map never zooms out by itself.** Closing the sheet leaves the map where it is, as in Google and Apple Maps. Zooming back out when the rider hadn't touched the map was turned down: closing a sheet to tap the stop across the road would send the pair back to two small squares.
- **The map is resized before a selected stop is centred.** A phone's sheet makes the map shorter, and MapLibre learns of it a frame later, so a move that starts first puts the stop under the sheet. The prototype found and fixed this. It is a fault of the main branch too.

The look and the zoom are on branch `prototype/stop-pins`, in `StopMarkers.prototype.tsx` and `CampusMap.tsx`. Six rounds tried a sign on a pole and a chip with the stop's name against the square sign, its colour, how the favicon's bus or a D sits on it, how a selected one stands out, and moving a sign a pin covers aside, which was dropped. Build from the prototype, without its scaffolding: `PrototypeSwitcher.tsx`, the `?variant=` bar and its readout, and the `window._map` hook go. The prototype zooms only on a tap and remembers the tap to do it, which the rule above makes unnecessary: the zoom is worked out wherever the selected stop is centred.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), The map.

## Acceptance criteria

- [ ] Every stop has a teal square sign on the map, with a D from zoom 15.5, and is a button named after the stop.
- [ ] The selected stop's sign is a size up, has its D at any zoom, and has a teal ring.
- [ ] The basemap shows no bus stops of its own, and still shows the metro.
- [ ] A stop whose closest stop is under 48 px away is zoomed in on until that stop is 48 px away, up to zoom 18, whether it was selected from its sign, the stop finder or a reopened sheet.
- [ ] A stop whose closest stop is 48 px or more away is only centred, and the map never zooms out, also not when the sheet closes.
- [ ] On a phone, a selected stop is centred in what the sheet leaves of the map, not under the sheet.
- [ ] Nothing of the prototype's switcher is left, and the tests speak of signs, not dots.
