# 42: Route data and the map shell

Status: resolved
Blocked by: 39

## What to build

The first thing on screen: a full-screen map with every stop on it.

- **The backend serves the route data**: stops, lines, paths, where each stop sits along its path, and each vehicle's make and doors.
- **The page fetches it once per load** and draws the map, the stop dots and the stop finder.
- **A stop opens its sheet**, which has nothing to list yet. Back, × and the remembered sheet already work as they will in v1.

The map stays quiet: stop dots only, with no route lines and no labels. Pins come with [44](44-live-pins-and-losing-contact.md).

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), Route data, The map, The page, and the last line of Losing contact with the backend. Detail: [Which frontend framework and map library does the map use?](32-frontend-stack.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`, which also holds `basemap-style.json`.

## Acceptance criteria

- [x] The backend answers the route data in one response, with no version. Its types live in `packages/types`, and both sides use them.
- [x] The backend allows the origin `https://ringnerede.com`.
- [x] The page is built with the spec's stack: React, Vite, TypeScript, Tailwind 4 with the `cn` helper, lucide-react, luxon, and MapLibre GL 6 through react-map-gl. No router and no data library.
- [x] The map fills the screen with the user's `basemap-style.json`, shipped with the page. Tiles, map fonts and map icons come from OpenFreeMap's public servers.
- [x] The map credit shows as MapLibre's ⓘ button. MapLibre's location button sits under the zoom buttons.
- [x] Every stop has a dot with a finger-sized target. The selected stop stands out.
- [x] The stop finder is a pill at the bottom of the map while no sheet is open. Typed search is Turkish-insensitive: "isa" finds İsa Demiray and "dogu" finds Doğu Yurtlar.
- [x] A stop dot or a finder result opens that stop's sheet, with the stop's name and no rows.
- [x] Back does what × does. Opening a sheet from the bare map adds one history entry, and going from one stop to another replaces it. × goes back in history. Back from the bare map goes out of the site.
- [x] Nothing about the open sheet is in the URL.
- [x] The page stores, on the phone only, which stop sheet is open, and forgets it when the sheet is closed. A sheet reopened this way closes on back.
- [x] Inter is bundled with the page, with fixed-width digits for times. Light only. English only, with all rider copy in one file.
- [x] The page builds from a clean checkout with one pnpm command, as Cloudflare Pages will run it.
- [x] No manifest and no service worker. The build targets iOS 15, which nobody has a phone to try it on.
- [x] A map that fails to start doesn't take the page down: the stop finder and the stop sheets still work. With tiles unreachable the basemap is blank, and stop dots and sheets still work.
- [x] Opened while the backend is down, the page shows a basemap and "No connection", with no time and no stop dots.
- [x] Checked in a phone-sized browser window against a local backend.

## Comments

- **The route data is `GET /network`**, made once when the backend starts. It was `/route-data` until 2026-10-09, when the user asked for the new name. Its types are in `packages/types/src/index.ts`.
  - `stops` is stop id to name, `lat` and `lng`. `vehicles` is plate to brand, model and doors. A stop's `address` in `data/stops.json` is not sent.
  - `lines` come in `data/lines.json`'s order. A line has `sections` (name, color, path as `[lng, lat]` points) and `stops`, its stop order.
  - Each stop of a line has `place`, in metres along the line's path from its start, not rounded. A metre is turf's, which the comment on `place` spells out, so the page can measure the same way.
  - Each also has `section`: the section a vehicle departs the stop on, as its position in `sections`. Where two sections meet it is the later one, and the line's last stop has the section it is reached on.
  - `headsign` is a stop id, only at a stop its section passes twice.
  - It is 82 KB, and 9 KB gzipped, which the backend does itself when the browser takes gzip.
- **The backend allows one origin.** `PAGE_ORIGIN` names another, in `.env` or the shell: `http://localhost:5173` for a local page. The user should know this one.
  - It replaces `https://ringnerede.com`. It doesn't add to it, so it must stay out of the server's `.env`.
  - It isn't in the spec's list of environment variables. Neither is `VITE_BACKEND_URL`, which the page's build reads.
- **The page asks `http://localhost:3000` when started with `dev`**, and `https://api.ringnerede.com` when built. `VITE_BACKEND_URL` names another backend for either.
- **With no answer the page shows "No connection" and asks again every 3 s**, as agreed, until it has the route data. An error page in the backend's place, such as a 502, counts as no answer.
  - **A request that hangs has no time limit.** The user should know this one. The page then shows the basemap alone, with no "No connection", until the browser gives up. The spec's 3 s limit is written for the live response, and a slow phone could need longer than that for 9 KB plus the connection.
  - In `dev` the page asks twice per load, which is React's StrictMode. The built page asks once.
- **The stop finder's search fills the screen.** The user should know this one. The prototype's was a sheet 58% tall. On a phone the keyboard takes the lower half, which would leave a sheet that tall almost no list.
  - The search is its own history entry, as agreed: Back and × close it, and picking a stop takes the entry over.
  - While it is open the map behind it is `inert`, so a keyboard or a screen reader doesn't reach the dots.
  - It lists every stop by name in Turkish order, and typing narrows the list. A name is matched anywhere in it, in any case, with or without the Turkish dots and tails: "KARSISI" finds İsa Demiray Karşısı.
  - The prototype's line swatches and its search by address are not in it. The route data has no address, and which lines serve a stop comes with the rows.
  - The browser's own × in the search field is hidden. It sat next to the one that closes the search.
- **The map brings the selected stop to its middle.** The user should know this one. The spec doesn't ask for it.
  - A stop picked in the finder can be off screen, and a sheet takes the lower part of the map.
  - It also happens on a tap of a dot, so the map moves under the finger. Dropping it for taps is a small change.
- **A dot's target is 28 px across**, as the prototype's was. The dot is 10 px, and 18 px with a ring when selected.
  - **Opposite stops overlap at the zoom the map opens at**: İsa Demiray and İsa Demiray Karşısı are 23 m apart, which is 8 px there, and the closest pair, Gıda Mühendisliği and its opposite, 8 m. A tap where two targets overlap opens the one drawn later, so the rider zooms in or uses the finder. Zoomed all the way in, 8 m is 35 px, and no two targets overlap. The user should know this one.
- **The map opens on the campus**, on fixed corners, before it knows of any stop. It zooms from 11 to 18.
  - It can't be turned or tilted: there is no compass button to turn it back with. Two fingers only zoom.
  - The location button follows the rider once tapped, and asks for high accuracy.
- **The credit is closed by the page when the map starts.** On a phone-sized map MapLibre opens it until the first drag, which put it over the finder's pill. The page removes the class a drag removes, on MapLibre's own element, so a MapLibre update can undo this. A tap on ⓘ still opens it.
- **A stop sheet is a history entry with no URL.** `history.state` holds it, so a reload keeps the sheet and adds no entry.
  - The phone stores the stop's id in `localStorage`, under `stop-sheet`. The search isn't stored.
  - A stored stop the route data no longer has is forgotten, and the page opens on the bare map.
  - A page opened with the backend down brings its sheet back once the backend answers.
  - **Chrome may let Back skip a sheet that was reopened this way.** The user should know this one. Chrome skips an entry a page added before the rider touched the page. So Back from a reopened sheet can go out of the site, where the spec has it close the sheet. After any tap it closes the sheet. It can't be tried in the browser here, where Back is `history.back()`, which Chrome doesn't treat so.
- **The build is `pnpm --filter web build`**, into `apps/web/dist`. It was run in a copy of the tree with no `node_modules`, after `pnpm install --frozen-lockfile`: 7 s to install and 2.5 s to build.
  - The page is 309 KB of script (90 KB gzipped) and 98 KB of styles (15 KB). MapLibre is fetched after it: 1,076 KB (289 KB), and its worker 508 KB.
  - Vite warns that MapLibre's part is over 500 kB. It is one library, loaded on its own, so nothing was done about it.
  - **MapLibre's worker is bundled as a file of its own.** MapLibre looks for it next to its own file, which is nowhere after bundling, so `CampusMap.tsx` hands it the address.
- **The build targets iOS 15**, the worker too. MapLibre ships class static blocks, 11 in the library and 6 in the worker, and the built files have none.
  - **The target is `['ios15', 'chrome119']`**, as the user asked on 2026-10-09. Chrome 119 is the last one Android 7 gets, so it names the oldest Android the page aims at. It changes nothing: the built files are the same, byte for byte, as with `ios15` alone.
  - Ticket 32's aim was Android 6, and says Android 7 now, to match. The built files are the same with `chrome106`, Android 6's last Chrome, so such a phone still gets the same page.
  - Against Vite's own default, which is Chrome 111 and iOS 16.4, targeting iOS 15 costs 1 KB, and 121 bytes once compressed with brotli.
  - `Object.hasOwn` and `.at()` remain in MapLibre, 5 each. They need iOS 15.4, which is what ticket 32 expected. Nobody has tried it on such a phone.
- **Inter is bundled in all seven of its alphabets**, 218 KB in all. A phone fetches only the ones a page's letters need: Latin and Latin Extended here, 133 KB.
  - **Nothing on the page shows a time yet**, so no fixed-width digits are used. The bundled font has them: every digit is as wide as every other with `tabular-nums`, measured in the browser.
- **luxon is installed and not used yet.** The ticket lists it, and the first time on screen comes with ticket 44. zustand and framer-motion are not installed.
- **All rider copy is in `apps/web/src/copy.ts`**: five strings so far. The page's title, "Ring Nerede", is in `index.html`.
- **Light only**: the page says so to the browser, so a phone set to dark doesn't darken form fields or scroll bars.
- **Not done**: a time limit on the route data request, and anything for a rider whose browser has no WebGL beyond the finder and sheets still working.
- **Tests**: 23 in `apps/web/src/` and 10 in `apps/backend/src/api/`. The whole suite passes, 202 tests, against a throwaway Postgres in Docker.
  - The page's render the whole page in jsdom. `fetch` answers as the backend, with four stops, and a stand-in takes the map library's place: it renders the dots as buttons and no map.
  - One file uses the real map library, which can't start in jsdom, as there is no WebGL. The finder and a sheet still work.
  - The backend's call the app with the files as committed: 36 stops, 12 vehicles, each line's stop order, places, sections and headsigns, the allowed origin and gzip.
  - Five of the page's tests passed when written, as the behaviour was already there: loading adds no history entry, nothing is in the URL, the search isn't stored, a reload keeps the sheet, and the map failing to start.
- **Checked by hand on 2026-10-08**, in a 375 by 812 browser window against a local backend:
  - The basemap, 36 dots, the pill, the zoom buttons with the location button under them, and ⓘ closed in the corner.
  - A dot opens its sheet, the dot gets its ring, and the address doesn't change. × and Back close it, and the stored id goes.
  - The finder: "isa" lists both İsa Demiray stops, "dogu" finds Doğu Yurtlar, and a pick opens the sheet in the same entry.
  - A stored sheet came back on a fresh load and closed on Back.
  - Backend stopped: the basemap and "No connection", no dots, no pill. Started again: the dots and the pill came within 4 s, with no reload.
  - Tiles unreachable, by pointing the style at a host that doesn't exist: a blank map, 36 dots, and a sheet opens. The style file was put back, and is the same as the prototype's, byte for byte.
  - The built page, served by `vite preview`: the same, with the worker loading.
  - **Not checked**: a real phone, iOS 15, the location button (the browser here has no location), and a keyboard on screen.
- **The review** found no rule broken and nothing missing. From it: `RingMap` became `CampusMap`, as the glossary keeps "ring" out of code; the map's set-up and its centring are two components; `cn.ts` imports its type on a line of its own; an unused color is gone; the tests' repeated queries are helpers. The notes on `PAGE_ORIGIN`, the request with no time limit, the map moving to the selected stop and the credit come from it too.
  - Left as it is: `routeData` works out a line's stop order from its sections, as the loader in `lines.ts` does in its own way. The test of the stop where two sections meet holds the two together.
