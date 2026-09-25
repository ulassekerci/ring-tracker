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
