# Which frontend framework and map library does the map use?

Type: grilling
Status: resolved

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

## Answer

**The page is React on Vite, drawing the map with MapLibre GL 6 through react-map-gl, and served from Cloudflare Pages. It ships in English and light only, installs nothing on the phone, and has no safety nets for old phones or old tabs.** Settled over four rounds with the user. Measurements: [`sizes.sh`](../assets/frontend-stack/sizes.sh) → [`out/sizes.txt`](../assets/frontend-stack/out/sizes.txt), [`tiles.py`](../assets/frontend-stack/tiles.py) → [`out/tiles.txt`](../assets/frontend-stack/out/tiles.txt).

### Stack

- **React, Vite and TypeScript**, the user's pick: their other React projects use the same libraries.
- **Tailwind 4 with the `cn` helper** (clsx and tailwind-merge), **lucide-react** for icons and **luxon** for times.
- **framer-motion for animation and zustand for state management**, if the page needs either. They are used instead of code written from scratch.
- **No router and no data library.** The page is one screen that swaps in a whole new state with every answer ([How do phones get live positions and estimates from the server?](30-serving-phones.md)).
- **Size**: React is 69 KB compressed, next to MapLibre's 300 KB.

### The map

- **MapLibre GL 6 through react-map-gl** (`react-map-gl/maplibre`, 8.1.3), which the user has always used.
  - Its `<Marker>` is MapLibre's own marker, the one the prototypes used, so pins follow the map as they did there.
  - A gliding pin changes place every frame. The page moves it through the marker the component hands out by ref, not through React props.
  - MapLibre 6 ships as modules only and needs WebGL2. react-map-gl bundles with it as it is.
- **The user's style ships with the page.** It is the prototypes' `basemap-style.json`, 100 layers, and today it exists only on the prototype branches.
- **Tiles, map fonts and map icons come from OpenFreeMap's public servers**: free, no key, no request limit, and no uptime promise ([openfreemap.org](https://openfreemap.org/)).
- **When OpenFreeMap can't be reached the basemap is blank**, and nothing is drawn in its place. Stop dots, pins and sheets still work.
- **The map credit shows**, as MapLibre's ⓘ button that opens on tap. OpenFreeMap and OpenStreetMap require it, and the prototypes hid it.
- **The rider's own location**: MapLibre's location button, under the zoom buttons. The phone asks permission only when the rider taps it, and the position never leaves the phone.

### Look and copy

- **Inter, bundled with the page.** Its two pieces that Turkish stop names need are 133 KB together. Plates and times use its fixed-width digits, so the prototypes' IBM Plex Sans and Mono go.
- **Light only.** The prototypes' sheets followed the phone's dark mode; v1's don't.
- **English only.** All rider copy sits in one file, with no translation library.
- **Times show in 24-hour Europe/Istanbul time**, whatever the phone is set to.

### Phone behaviour

- **Back does what × does.** Opening a sheet from the bare map adds one history entry, and going from one stop to another replaces it.
  - However many stops were opened, back goes: vehicle sheet, the stop sheet it was opened from, the bare map, out of the site.
  - × goes back in history too, so the two can't fall out of step.
- **A stop has no address.** Nothing about the open sheet is in the URL.
- **The page comes back as the rider left it.** It stores, on the phone only, which stop sheet is open, and forgets it when the sheet is closed. The next visit opens with that sheet.
  - A sheet reopened this way behaves like one opened by hand: back closes it.
  - Only a stop sheet is remembered, never a vehicle sheet.
- **No home-screen install and nothing offline**: no manifest and no service worker. Nobody uses "Add to Home Screen", and the domain is easy to remember (the user).

### Serving

- **Cloudflare Pages serves the built files.** The page and the two addresses it polls are on different hosts.
- **Pages makes browsers re-check every file on each load** (`max-age=0, must-revalidate`, [Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)), so a reload always gets the newest page.
- **The server has to allow the page's origin and let it read `Date`**, the header the page counts down from. A page on another host can't read `Date` unless the server exposes it.
- **A poll should need no permission request first.** The browser sends one before any cross-host request that carries a header the page set itself, such as `If-None-Match`. So the page sets none, and lets the browser's own cache send the ETag.
  - To test once live, in Safari and Chrome: that an unchanged answer still gives the page a fresh `Date`.
- **The page opens while the server is down**: a basemap and "No connection", with no time and no stop dots, since route data comes from the server.
- The page is `ringnerede.com` and its two addresses are on `api.ringnerede.com`. Pages builds `apps/web` through its git integration ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)).

### Old phones and old tabs

- **The build targets iOS 15.** MapLibre 6 ships code written for 2022 browsers, so Vite rewrites it into older syntax.
  - A scan of MapLibre 6.11.2 found one thing iOS 15 lacks: static blocks in classes, which is syntax Vite rewrites. Everything else it uses is in iOS 15.4.
- **Nobody has run it on iOS 15.** The user has no such phone, and the simulator doesn't run on their Mac. So the reach is an aim, not a promise:
  - iPhone 6s and later (2015), on iOS 15.4 or newer;
  - Android 7 and later (2016). Its last Chrome is 119, which the build names as a target next to iOS 15.
- **Tailwind 4 is designed for Safari 16.4, Chrome 111 and Firefox 128.** Since 4.1 it carries fallbacks that keep a page usable on Safari 15, where the odd shadow or colour can differ ([Tailwind CSS v4.1](https://tailwindcss.com/blog/tailwindcss-v4-1#improved-compatibility-with-older-browsers)).
- **MapLibre 6 can't run without WebGL2**, which iPhones have from iOS 15. An iPhone 6 or older gets no map.
- **A map that fails to start doesn't take the page down.** The stop finder and the stop sheets need no map. Vehicle sheets open only from pins, so they are out of reach then.
- **No check and no message for a phone that can't run the page.** People on phones older than iOS 15 are used to broken sites (the user).
- **Nothing detects a tab older than the server.** A tab left open across a deploy that changes what the server sends shows wrong or empty rows until the rider reloads it. The same holds for the minutes in which Pages and the server have deployed different versions.

### After v1

- Turkish copy.
- Dark mode, with a dark version of the style.
- Visitor analytics. Cloudflare's dashboard doesn't give a reliable visitor count (the user).
- The campus's tiles bundled with the page, so nothing depends on OpenFreeMap: 22 tiles and 830 KB for zooms 12–14.
- Native apps with real offline support.

### Rejected

- **Leaflet.** 43 KB, but it only draws image tiles, which OpenFreeMap doesn't serve, so the user's style would go. It also doesn't zoom smoothly (the user).
- **Preact, Solid, Svelte or plain TypeScript.** 5–6 KB where measured, but the user writes React.
- **MapLibre without a wrapper.** Its one gain, moving pins outside React, react-map-gl's ref gives too.
- **Tailwind 3.** It reaches the same iPhones as Tailwind 4 with its fallbacks, and Android 5 on top.
- **Google Fonts.** Browsers have kept a separate cache per site since 2020 (Safari since 2013), so a font is never reused from another website. It also means connecting to two more hosts before text can draw.
- **A campus outline when the basemap fails.** Bundled tiles after v1 make it pointless.
- **The page on the server's own domain.**
- **A stop's address in the URL**, for bookmarks and shared links.
- **A number in the server's answers that an old tab compares with its own**, raised by hand whenever a response changes shape, **or the commit id** in its place. Either would reload an out-of-date tab.
- **A sentence telling an old browser that the map needs a newer one.**

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **The page lives in `apps/web`**, with `basemap-style.json`. It shares the two responses' types with the backend through `packages/types`.
- **Pages rebuilds only on a push that touches `apps/web` or `packages/types`.**
- **Nothing orders the page's deploy and the backend's.** Both start from one push and finish minutes apart.
