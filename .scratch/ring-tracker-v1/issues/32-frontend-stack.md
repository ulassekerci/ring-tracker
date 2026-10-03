# Which frontend framework and map library does the map use?

Type: grilling
Status: open

## Question

The map prototypes ran on MapLibre GL with the user's OpenFreeMap style, and the user reviewed five rounds on them ([How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md)). Nothing has chosen either for v1.

- **Map library.** MapLibre GL with the OpenFreeMap style as prototyped, or something lighter (Leaflet with raster tiles)? The map shows stop dots, vehicle pins and, on a vehicle sheet, one route. Who hosts the tiles and the style?
- **Framework.** Plain TypeScript, Preact, Svelte, Solid or React, with Vite? The page is one screen with two sheets. How is it served: from Hono, or as static files?
- **Language.** The prototypes' copy is English. Does v1 ship in Turkish, English or both?
- **Phone concerns.** Installable as a PWA? What does the page show offline or on a bad connection? Which browsers must it support?
- Stack notes on the map: TypeScript, Hono, pnpm.

## Comments

From [How do phones get live positions and estimates from the server?](30-serving-phones.md):

- **What the page does with data**: it polls one address every 3 s while visible, holds the live response and the route data, counts minutes down from the server's clock, and glides pins along a path.
- **The "!" is the page's.** It marks a range more than 6 min wide from the numbers it shows ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). The live response carries the range, not the mark.
- **A page left open can be older than the server.** Both responses can change shape with any deploy, and route data has no version. How does an open page learn it is out of date and reload?
- **Moving a pin needs no projection rule.** Where each stop sits along its path comes with the route data, so the page only places a point at a distance along a line.
- **Make and doors come with the route data.** The live response names a vehicle by its plate only.
- **"What does the page show on a bad connection" is settled for live data**: a "No connection" banner and a grey, frozen map once the newest answer is 10 s old, and no pins or rows at 60 s. What is left here is the page itself: whether it opens offline at all.
