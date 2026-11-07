# 69: Sheets that move, and moving the map only as far as a tapped stop needs

Status: resolved

## What to build

Sheets appear and vanish in one frame, and a phone's map gets shorter under every sheet, which uncovers nothing but jolts the whole map. A tapped stop also throws the map to the middle of the screen, though the rider was just looking at it.

- **A phone's sheet lies over the bottom of the map**, at most 58% of the page, and the map keeps its height. It covers the map's ⓘ while it is open.
- **Sheets spring as they open, close and change height**, on Material 3's springs: the default spatial spring (stiffness 700, damping ratio 0.9) for what moves or grows, and the effects spring (stiffness 1600, damping ratio 1) for every fade.
  - On a phone, a stop or vehicle sheet comes up from the bottom edge and goes back down there. Going from one sheet to the next (stop to stop, stop to vehicle, × back to the stop) the sheet stays up, what it says changes, and its top edge springs to its new height.
  - A phone's stop finder only fades: a search box that moves as it takes focus has the phone scroll after it. Picking a stop fades it out as the sheet comes up.
  - On a wide screen, a card, the stop finder's search included, grows a little from its top (from 0.97) as it fades in, and shrinks back as it fades out, over the search box, which is back at once. Its foot springs when it changes height. From one card to the next only the height springs.
  - With reduced motion asked for, sheets and cards only fade, and height changes jump. The map's moves jump as well, which MapLibre does by itself.
- **A stop tapped on its sign moves the map only as far as it takes to be seen.** Where the stop closest to it is under 48 px away, the map centres it and zooms in, as now. Otherwise the map moves only if the stop is under 48 px from the sheet, the column or the map's edge, and then only until it is 48 px clear.
  - A wide screen's whole column counts, however short its card: the card's height changes with its rows.
  - Banners, the map's buttons and the find pill don't count.
- **A stop chosen from the stop finder, or brought back by a reload, is centred at the zoom the map is at**, close neighbour or not. A list leaves no stop to mistake for its neighbour, and the selected stop's sign is drawn over its neighbour's. A reload has the map at its campus view and doesn't know how the stop was chosen, so it centres.
- **The map doesn't follow the sheet's height after it opened.** A stop tapped low, then a pin tapped from its sheet, can end up under the taller vehicle sheet, and that is accepted. The map still never zooms out by itself.

The curves, the overlay and the map rule are on branch `prototype/sheet-motion`, in `SheetMotion.prototype.tsx`, `App.tsx`, `CampusMap.tsx` and `SheetFrame.tsx`. Copy from it only what is already clean, and write the rest anew. None of its scaffolding comes: the `?slow=` setting, the `sheetsMove` switch and the old layout it keeps for the tests, and the 150 ms and 200 ms fades it still has. The `map.resize()` before centring, which ticket 68 added because a phone's map changed size with its sheet, goes too: no map changes size now. The tests run the real layout, with Motion's animations turned off.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), The map and The page.

## Acceptance criteria

Phone:

- [x] A stop or vehicle sheet lies over the map, at most 58% of the page, and the map's height doesn't change as it opens or closes.
- [x] A sheet springs up from the bottom edge as it opens and down as it closes, on stiffness 700, damping ratio 0.9.
- [x] Going from one sheet to another, the sheet stays up and its top edge springs to its new height.
- [x] The stop finder's search fades in and out, and doesn't move.

Wide screen:

- [x] A card, the search included, grows from 0.97 at its top as it fades in, and shrinks back as it fades out, over the search box.
- [x] A card's foot springs when it changes height.

Both:

- [x] Every fade is on stiffness 1600, damping ratio 1.
- [ ] With reduced motion, sheets and cards only fade, and a change of height jumps.

The map:

- [x] A stop tapped on its sign with a stop under 48 px away is centred and zoomed in until that stop is 48 px away, up to zoom 18.
- [x] A stop tapped on its sign otherwise moves the map only if it is under 48 px from the sheet, the whole column or the map's edge, and only until it is 48 px clear. One already clear doesn't move the map.
- [x] A stop chosen from the stop finder, or brought back by a reload, is centred at the map's zoom, also with a stop under 48 px away.
- [x] The map never zooms out by itself.
- [x] Nothing of the prototype's scaffolding is left, nor `map.resize()` before centring.

## Comments

Built on branch `sheets-that-move`. Reduced motion is left unticked: the code fades only and lets heights jump when it is asked for, but no test and no browser has checked it, as the browser pane can't ask for it.
