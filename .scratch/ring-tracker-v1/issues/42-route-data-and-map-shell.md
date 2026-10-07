# 42: Route data and the map shell

Status: ready-for-agent
Blocked by: 39

## What to build

The first thing on screen: a full-screen map with every stop on it.

- **The backend serves the route data**: stops, lines, paths, where each stop sits along its path, and each vehicle's make and doors.
- **The page fetches it once per load** and draws the map, the stop dots and the stop finder.
- **A stop opens its sheet**, which has nothing to list yet. Back, × and the remembered sheet already work as they will in v1.

The map stays quiet: stop dots only, with no route lines and no labels. Pins come with [44](44-live-pins-and-losing-contact.md).

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), Route data, The map, The page, and the last line of Losing contact with the backend. Detail: [Which frontend framework and map library does the map use?](32-frontend-stack.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`, which also holds `basemap-style.json`.

## Acceptance criteria

- [ ] The backend answers the route data in one response, with no version. Its types live in `packages/types`, and both sides use them.
- [ ] The backend allows the origin `https://ringnerede.com`.
- [ ] The page is built with the spec's stack: React, Vite, TypeScript, Tailwind 4 with the `cn` helper, lucide-react, luxon, and MapLibre GL 6 through react-map-gl. No router and no data library.
- [ ] The map fills the screen with the user's `basemap-style.json`, shipped with the page. Tiles, map fonts and map icons come from OpenFreeMap's public servers.
- [ ] The map credit shows as MapLibre's ⓘ button. MapLibre's location button sits under the zoom buttons.
- [ ] Every stop has a dot with a finger-sized target. The selected stop stands out.
- [ ] The stop finder is a pill at the bottom of the map while no sheet is open. Typed search is Turkish-insensitive: "isa" finds İsa Demiray and "dogu" finds Doğu Yurtlar.
- [ ] A stop dot or a finder result opens that stop's sheet, with the stop's name and no rows.
- [ ] Back does what × does. Opening a sheet from the bare map adds one history entry, and going from one stop to another replaces it. × goes back in history. Back from the bare map goes out of the site.
- [ ] Nothing about the open sheet is in the URL.
- [ ] The page stores, on the phone only, which stop sheet is open, and forgets it when the sheet is closed. A sheet reopened this way closes on back.
- [ ] Inter is bundled with the page, with fixed-width digits for times. Light only. English only, with all rider copy in one file.
- [ ] The page builds from a clean checkout with one pnpm command, as Cloudflare Pages will run it.
- [ ] No manifest and no service worker. The build targets iOS 15, which nobody has a phone to try it on.
- [ ] A map that fails to start doesn't take the page down: the stop finder and the stop sheets still work. With tiles unreachable the basemap is blank, and stop dots and sheets still work.
- [ ] Opened while the backend is down, the page shows a basemap and "No connection", with no time and no stop dots.
- [ ] Checked in a phone-sized browser window against a local backend.
