# How is v1 split into processes and packages, and deployed on Dokploy?

Type: grilling
Status: open
Blocked by: 30, 31, 32

## Question

v1 has a logger polling upstream every second, a live side holding today's state, a nightly derivation and replay, a legacy import, an API and a web page, over one Postgres. The stack is TypeScript, Hono, pnpm, luxon, turf and postgres.js, deployed with Dokploy on the user's Oracle server.

- **Processes.** Which of these run together? The logger and the live side both follow listings and open trips as they happen ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)), so they may be one process. Is the nightly run a cron inside it, a separate job, or a Dokploy schedule? Where does the one-time import run?
- **Failure.** If the API crashes, the logger must keep logging. If the logger restarts, what does the API serve? Which restarts are allowed to cut the record?
- **Packages.** The pnpm monorepo's packages: a shared domain package (schedule loading, projection, the start and expected-vehicle rules, the predictor) used by the live side, the nightly run and the import alike? Where does `data/` move, and is it built into images or mounted?
- **Dokploy.** Services, the Postgres instance (the legacy database is separate and read-only), domains and TLS, backups of observations, and how deploys happen without losing polls.

## Comments

From [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md):

- **A daily check at 09:00 sends the user a reminder through ntfy** when today or tomorrow is out of semester with no holiday and no temporary schedule. Which process runs it, and where the ntfy topic is configured, is decided here.

From [How do phones get live positions and estimates from the server?](30-serving-phones.md):

- **Cloudflare sits in front as a firewall.** To decide here:
  - whether the server accepts web traffic only from Cloudflare's ranges, or through a Cloudflare Tunnel;
  - that no other DNS record, such as one for the Dokploy panel, points straight at the server;
  - TLS between Cloudflare and Traefik.
- **A restart shows riders "No connection"** once their newest answer is 10 s old, and removes pins and rows at 60 s. A Cloudflare error page counts the same.
- **Load**: 500 to 1,000 phones at the busiest minute, up to 333 requests a second for a response held in memory. The process that holds the live state has to serve it, or hand it to the one that does.
- **Cloudflare settings to switch off**: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries. Its docs say they can remove an ETag ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)), and without it every poll carries a body.
- **To test once the map is live**: that an unchanged answer comes back through Cloudflare with no body, and whether Cloudflare Free honours a cache time of a few seconds from the server's own headers.

From [Which frontend framework and map library does the map use?](32-frontend-stack.md):

- **The page is served by Cloudflare Pages, on a different host from its two addresses.** To decide here: the two host names, and how Pages gets a build from the monorepo (its git integration, or an upload from CI).
- **The server allows the page's origin and exposes `Date`.** The page counts down from that header, and a page on another host can't read it otherwise. Both responses are for the map's own page only.
- **The page and the server deploy separately, and nothing detects a mismatch.** A deploy that changes what the server sends leaves riders with wrong or empty rows until both have finished and the tab is reloaded. Does the order of the two deploys matter?
- **The page's package** is React, Vite and Tailwind 4, built for iOS 15. Does it share the two responses' types with the server?
- **The basemap style** (`basemap-style.json`, 100 layers) exists only on the prototype branches. It needs a home in the page's package.

From [How does the user change a timetable without disrupting service?](35-timetable-editing.md):

- **`data/` is built into the images.** A change to it is a push to `main`, which deploys at once, at any hour, and restarts everything a code push does.
- **Deploys should start the new version first, which needs a health check route** (the user). To decide here: the route, whether it answers healthy only once today's state is rebuilt, and what two copies running side by side do to the logger's record.
- **A version that can't load `data/` must never replace a running one.** Nothing else guards against a bad edit.
- **What Dokploy does**, from its docs:
  - By default a deploy stops the running container, then starts the new one ([Zero Downtime](https://docs.dokploy.com/docs/core/applications/zero-downtime)).
  - With a health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"`, the new one starts first and the old one stops only once the new one passes. If it never passes, the old one stays ([Rollbacks](https://docs.dokploy.com/docs/core/applications/rollbacks)).
  - Builds run on the server by default. The docs warn that a build can freeze a small server, and recommend building the image in CI ([Going Production](https://docs.dokploy.com/docs/core/applications/going-production)).
  - Watch Paths limit a service's deploys to pushes that touch given paths ([Watch Paths](https://docs.dokploy.com/docs/core/watch-paths)). v1 doesn't use them to spare the logger a timetable-only push.
  - It can send "App Deploy" and "App Build Error" to ntfy ([Ntfy](https://docs.dokploy.com/docs/core/ntfy)). v1 asks for neither.
- **Docker waits 10 s for a container to stop before it kills it.** A process that ignores the stop signal adds those 10 s to every swap. This is Docker's default, not from Dokploy's docs.
- **The loader's check is a command**: the code that reads `data/` and rejects a bad file, run by itself. The user and Claude run it before committing an edit to `data/`. Its name is decided with the packages.
- **`data/README.md` describes every file under `data/` for people**, and one line in `CLAUDE.md` points to it. It moves with `data/` into its package.

From [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md):

- **The user wants the logger split from the backend.** The backend is the live side and the API together: the process that holds today's state and answers phones.
- **To decide here: how the backend learns that a nightly run finished.** A run writes a finished-run row along with its trips, stop passages and replay results, and the backend reloads history and results when it learns of a newer one. Two ways:
  - it looks at the row once a minute;
  - the run sends a Postgres notification. A notification sent while the backend isn't connected is lost, so the backend also looks at the row when it starts and whenever its listening connection reconnects.

  No bus is listed before about 08:20 and the run finishes soon after 06:00, so the minute doesn't matter by itself.
- **It should go the way new fixes go.** With the logger split off, every new fix, listing change and blind spot has to reach the backend within about a second, and so does the fact that upstream hasn't answered for 10 s. Whatever carries those should carry the nightly signal too.
- **A starting backend reads today's record from 06:00, then carries on from the last row it read**, without missing or doubling one. The route for new fixes has to allow that.
- **The 09:00 check also reports a nightly run that didn't finish**, from the finished-run row. Whichever process runs the check has to read it.
- **A restart never starts a nightly run.** It runs at its hour, or when the user starts it by hand.
- **The logger writes a listing's row when the listing opens, and keeps the time of its last successful poll in Postgres.** A backend that rebuilds today from the record has to know who was listed when the logger stopped.
- **A backend restart leaves no gap in the record** once the logger is its own process. Only a logger that stops for 10 s or more makes a blind spot.
- **The rebuild is expected to take about a second**, measured when built, with no hard limit. Until it is done the backend answers "not ready".
