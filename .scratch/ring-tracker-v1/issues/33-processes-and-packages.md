# How is v1 split into processes and packages, and deployed on Dokploy?

Type: grilling
Status: resolved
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

- **`data/` is built into the backend's image.** A change to it is a push to `main`, which deploys at once, at any hour.
- **Deploys should start the new version first, which needs a health check route** (the user). To decide here: the route, whether it answers healthy only once today's state is rebuilt, and what two copies running side by side do to the logger's record.
- **A version that can't load `data/` must never replace a running one.** Nothing else guards against a bad edit.
- **What Dokploy does**, from its docs:
  - By default a deploy stops the running container, then starts the new one ([Zero Downtime](https://docs.dokploy.com/docs/core/applications/zero-downtime)).
  - With a health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"`, the new one starts first and the old one stops only once the new one passes. If it never passes, the old one stays ([Rollbacks](https://docs.dokploy.com/docs/core/applications/rollbacks)).
  - Builds run on the server by default. The docs warn that a build can freeze a small server, and recommend building the image in CI ([Going Production](https://docs.dokploy.com/docs/core/applications/going-production)).
  - Watch Paths limit a service's deploys to pushes that touch given paths ([Watch Paths](https://docs.dokploy.com/docs/core/watch-paths)).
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

## Answer

**v1 runs as two always-on processes on the Oracle server, each with its own image: the logger, and the backend, which also starts the nightly run and the 09:00 check. They share one Postgres and no code. Cloudflare Pages builds and serves the page. Each piece redeploys only when its own folders change.** Settled over three rounds with the user.

### The pieces

| Piece | What it does | Where it runs |
|---|---|---|
| Logger | polls upstream every second, writes observations, listings and blind spots | its own image, always on |
| Backend | holds today's state and answers phones | its own image, always on |
| Nightly run | derives trips and stop passages, reruns the replay | a command the backend starts at 06:05 |
| 09:00 check | sends the ntfy reminders | a command the backend starts at 09:00 |
| Legacy import | brings the legacy logs in | a command run by hand |
| Page | the map | Cloudflare Pages |

- **Times are Europe/Istanbul.**
- **The commands live in the backend's image**: the nightly run, the 09:00 check, the legacy import and the loader's check.
- **Two timers in the backend start the nightly run and the 09:00 check, each as its own process.** The backend keeps answering phones while the replay computes (the research replays take 7–10 s for a year), and a crash in a run can't take the backend down.
  - A timer fires at its hour only. A backend that is restarting at 06:05 skips that night's run. The next run makes it up, and the 09:00 check says so ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
  - A run cut off by a redeploy dies with its container and writes nothing: a run writes everything in one transaction.
- **A run by hand is the same command, typed in the backend container's terminal**, in Dokploy's panel or over SSH. That is how a nightly run for a date range and the import are started.
- **The import reads the two legacy databases' addresses from the backend's environment.** Both sit on the same server as the new Postgres.

### How the logger and the backend talk

- **Only through Postgres.** Neither calls the other, and the logger doesn't need the backend to be up.
- **The backend has one read**: everything after the last row it read, from observations, listings and blind spots, along with which of its open listings have closed, the time of the last successful poll and the newest finished nightly run. A row from before today's 06:00, such as an imported one, is skipped.
  - At start-up it is asked from 06:00 and rebuilds today. From then on it carries on from the last row, so nothing is missed or read twice.
  - Afterwards the backend runs it whenever a Postgres notification arrives, and every 3 s whether one arrived or not.
- **A notification carries nothing. It means "read now".**
  - The logger sends one after each write the map can show: a new fix, a listing opening or closing, a blind spot's row.
  - The nightly run sends one when it finishes, and the backend then reloads history and the replay's results.
- **A lost notification costs at most 3 s.** One sent while the backend's listening connection is down is never delivered. The 3 s read picks the row up.
- **Upstream going quiet writes nothing, so nothing notifies.** The backend sees it on the 3 s read, once the last successful poll's time is 10 s old.

### When something stops

- **The backend.** The record is untouched. Phones show "No connection" once their newest answer is 10 s old and lose their pins and rows at 60 s ([How do phones get live positions and estimates from the server?](30-serving-phones.md)). Docker restarts a crashed container by itself.
- **The logger, or upstream.** The two look the same to the backend: the time of the last successful poll stops moving. "Live positions unavailable right now. Showing estimates." appears 10–13 s after that poll, and every tracked bus becomes a ghost bus carried on from its last fix. The first poll back writes, notifies, and the map recovers at once.
  - Under 10 s without a successful poll, nothing is recorded and listings carry on. Almost no fix is lost: upstream keeps serving a vehicle's latest fix until the next one, 16–30 s later, so a logger that was away for 5 s finds the same fixes when it returns. What is lost is the exact second a listing opened or closed.
  - From 10 s it is a blind spot. The first poll back writes its row ([What should the new logger store?](05-logger-storage.md)).
- **Postgres.** Example: it restarts at 14:00:00 and is back at 14:00:30. Upstream answers the logger the whole time, but nothing can be written. Those polls are lost and 14:00:00–14:00:30 is a blind spot. The logger holds nothing in memory to write later. The backend keeps answering phones from memory and shows "Live positions unavailable" from about 14:00:10. Both reconnect by themselves.
- **Nothing tells the user that the logger has stopped.** The legacy logs have no rows for 2026-01-18..02-07 and 2026-07-06..07-12, and nothing says why. The user wants proper logging and monitoring shortly after v1, and declined a ntfy message for it.
- **What can cut the record**: the logger's own restarts, Postgres stopping and the server rebooting. A backend restart, a nightly run, a page deploy and a timetable push can't.

### Deploys

- **A push to `main` redeploys a piece only when it touches that piece's folders.** Dokploy's Watch Paths do it for the two images, and Pages' build watch paths for the page ([Watch Paths](https://docs.dokploy.com/docs/core/watch-paths), [Monorepos](https://developers.cloudflare.com/pages/configuration/monorepos/)).

  | Piece | Redeploys when a push touches |
  |---|---|
  | Logger | `apps/logger` |
  | Backend | `apps/backend`, `packages/types`, `data` |
  | Page | `apps/web`, `packages/types` |

  - A push that touches only tickets, docs or `packages/db` deploys nothing. The user pushes ticket and docs commits to `main` all the time.
  - A timetable push redeploys only the backend.
  - A dependency change shows in the app's own `package.json`. A change to the lockfile alone deploys nothing; Deploy in Dokploy's panel does it by hand.
- **Backend: the new one starts first.** Dokploy stops the old container only once the new one is healthy, with a health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"` ([Zero Downtime](https://docs.dokploy.com/docs/core/applications/zero-downtime), [Rollbacks](https://docs.dokploy.com/docs/core/applications/rollbacks)). Phones never see the swap.
  - **`/health` says healthy only once today is rebuilt**: `data/` loaded, history read, today's record run through. It is the moment the backend stops answering phones "not ready".
  - **Docker asks every 5 s.** It can't tell by itself when the new backend is ready, so it runs a command inside the new container over and over. Dokploy's example asks every 30 s. Example: the new backend starts at 14:02:00 and is ready at 14:02:01. Asked every 5 s, the old one is stopped at 14:02:05; every 30 s, at 14:02:30. The old one serves phones meanwhile, so the number only decides how long both run.
  - **A version that can't load `data/`, or can't read a table it needs, never turns healthy, and the old one keeps running.** Only Dokploy's panel shows the failed deploy.
  - **While both run, a phone may be answered by either.** Both rebuilt today from the same record, so they agree.
  - **A swap under way at exactly 06:05 or 09:00 fires both backends' timers**: two runs, or two reminders. Nothing guards against it.
- **Logger: the old one stops, then the new one starts**, which is Dokploy's default, and only on a push that changes the logger.
  - **The logger exits at once on Docker's stop signal.** As a container's first process, Node ignores that signal unless the code handles it. Docker then waits 10 s and kills it, which would make every logger restart a blind spot.
  - **A starting logger reads the open listings and the last successful poll's time from Postgres**, and carries on from there ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
  - **The gap is unmeasured**: 2–5 s expected. Under 10 s it leaves no trace in the record.
  - **A new logger that crashes at start leaves no logger running** until the user notices.
- **Builds.** Dokploy builds each image on the server, from that app's own Dockerfile, while the old version keeps running. The docs' warning about builds freezing a server is for small ones; this one has 4 arm64 OCPU and 24 GB. Cloudflare Pages builds the page through its git integration.
- **Nothing orders the page's deploy and the backend's.** Both start from one push and finish minutes apart. Example: a push at 14:00 renames a field. Pages finishes at 14:01 and the backend at 14:03, and for two minutes rows are empty.

### Folders

```
apps/logger       its own image: polls upstream, writes the record
apps/backend      its own image: live state, the two responses, the timers, the commands
apps/web          the page, with basemap-style.json
packages/types    the two responses' types, used by apps/backend and apps/web
packages/db       numbered SQL files and the command that applies them
data/             at the repo root, copied into the backend's image
```

- **One pnpm workspace.** `pnpm-workspace.yaml` lists `apps/*` and `packages/*`, with one lockfile. `apps/backend` and `apps/web` depend on `packages/types` as `workspace:*`. Each Dockerfile installs only its own app's dependencies.
- **No shared rules package.** Schedule loading, the projection, the start and expected-vehicle rules, the predictor and the derivation are folders inside `apps/backend`. The live side, the nightly run and the import all run from that one image, so a package would have a single user.
- **The logger and the backend share no code, only the tables.** Nothing in the backend's code can change the logger's image.
- **`data/` stays where it is**, with its `README.md`, and every path in `CLAUDE.md`, the docs and the tickets stays valid. Only the backend's image holds it: the logger reads no file from it, and the page gets its route data from the backend.
- **`pnpm check-data` is the loader's check**, which the user and Claude run before committing an edit to `data/` ([How does the user change a timetable without disrupting service?](35-timetable-editing.md)).

### Tables

- **Numbered SQL files in `packages/db`, applied by hand with `pnpm db:setup`.** A table remembers which files were applied, and the command applies the rest. Nothing is applied at start-up. The same command sets up a local database.
- **Run the command, then push.** The version still running has to work with the changed tables for the minutes in between, so a change may only add a table or a column. Removing one takes two pushes: first the code stops using it, later the command drops it.
- **It runs from the user's laptop.** The new SQL file isn't in any running container before the push. While Postgres is reachable from outside that is direct; after release it goes through SSH.
- **If it is forgotten.** Example: a column the nightly run writes is added, and the push goes out at 14:00 without the command.
  - The backend swaps fine, the nightly run fails, and the 09:00 check tells the user.
  - If the live side reads the column, the new backend never turns healthy and the old one keeps running.
  - If it is a logger change, the new logger can't write and the record stops until the user notices.

### Dokploy

- **Two applications**, the logger and the backend, each deploying from the GitHub repo on a push to `main` that matches its Watch Paths.
- **Postgres**: a new database run by Dokploy on the same server, apart from the legacy ones.
  - **Reachable from outside until release, then closed.** From then on the laptop goes through SSH. Closing it is a step for [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md).
  - **Dumped to Cloudflare R2 every night at 06:30, keeping the last 14** ([Backups](https://docs.dokploy.com/docs/core/databases/backups)). If Dokploy's backup form has no keep-count, an R2 lifecycle rule deletes dumps older than 14 days. Only the record matters in a dump: derived tables can be rebuilt.
- **Environment variables, set in Dokploy**: the Postgres address for both applications; for the backend also the ntfy address with its topic, and the two legacy databases' addresses.
- **The server's address and host name are never written in the repo** (the user).

### Cloudflare

- **`ringnerede.com` is the page**, on Pages. `www.ringnerede.com` redirects to it.
- **`api.ringnerede.com` is the backend**: a proxied record to the server, a Let's Encrypt certificate on Traefik, and Cloudflare on Full (strict) ([Cloudflare](https://docs.dokploy.com/docs/core/domains/cloudflare)).
- **Ports 80 and 443 stay open to everyone.** The protection is that the server's address isn't published. On 2026-10-04 `ringnerede.com`, `api.ringnerede.com` and the Dokploy panel's host name all answered from Cloudflare's addresses. The user's other small projects on the server have to stay proxied too.
- **The backend allows the origin `https://ringnerede.com` and exposes `Date`** ([Which frontend framework and map library does the map use?](32-frontend-stack.md)).
- **Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries are off** for `ringnerede.com` ([How do phones get live positions and estimates from the server?](30-serving-phones.md)).
- **Pages**: connected to the GitHub repo, building `apps/web` with pnpm on pushes to `main` that match its build watch paths.

### Rejected

- **The backend reading Postgres once a second, with no notification.** The user wanted a push with a polling fallback.
- **Notifications alone.** One sent while the backend reconnects is lost.
- **The logger sending each poll to the backend.** The logger would depend on the backend being up.
- **Dokploy schedules for the nightly run and the 09:00 check.** Their cron lines would live in the panel, not in git.
- **A third always-on process for the timers.**
- **The nightly run inside the backend's own process.** Phones would get no answers while the replay computes.
- **The nightly run at 05:00.** The service day it derives ends at 06:00, so it would need a rule of its own for when a service day can be derived.
- **Every push restarting the logger.**
- **The new logger starting first and waiting on a lock in Postgres for the old one to exit.** About 1 s without polls, and a version that can't start never takes over, but it needs the lock and a health check for the logger.
- **A ntfy message when no poll has succeeded for 5 min.** Monitoring comes after v1.
- **One image for the logger and the backend.**
- **A backend that counts as healthy as soon as its process is up.** Dokploy could stop the old one while the new one still answers "not ready".
- **SQL files applied at start-up by the process that owns the tables.** A plain command is easier to follow, and neither process has to know about the files.
- **The logger keeping polls in memory while Postgres is down.**
- **Postgres closed from outside from the start.** The user wants it open until release.
- **Oracle's firewall letting only Cloudflare's ranges reach 80 and 443.** Every project on the server would have to sit behind Cloudflare's proxy.
- **A Cloudflare Tunnel** ([Cloudflare Tunnels](https://docs.dokploy.com/docs/core/guides/cloudflare-tunnels)). One more piece the map depends on.
- **A Cloudflare origin certificate.**
- **GitHub Actions building the images or the page.**

### After v1

- Logging and monitoring, including whatever reports a stopped logger.

### To measure once it runs

- The seconds without polls when the logger is redeployed.

### What changes elsewhere

- **[How does the user change a timetable without disrupting service?](35-timetable-editing.md)**: a timetable push redeploys only the backend and no longer restarts the logger.
- **[What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)**: the backend learns of a finished run by notification and by its 3 s read, and a deploy no longer shows to riders.
- **[How do phones get live positions and estimates from the server?](30-serving-phones.md)**: the upstream banner appears 10–13 s after the last successful poll, and a stopped logger or Postgres shows it too.
- **[What should the new logger store?](05-logger-storage.md)**: the logger notifies after each write the map can show, and exits at once when told to stop.
- **[How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)**: the backend's timer starts the 09:00 check.

### Left to other tickets

- **[How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md)**: closing Postgres from outside at release, what serves `ringnerede.com` and `api.ringnerede.com` today and when it hands over, and the order of the first set-up.

From [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md):

- **Release is the day the user first tells people about the map.** Postgres is closed from outside that day.
- **The first set-up is one sitting**: tables, logger, backend on `api.ringnerede.com`, import, a nightly run by hand, then the page on its own Pages project. Today's page and the Express app's API are a prototype nobody uses, and they go then.
- **The seconds without polls at a logger redeploy aren't measured as a number.** A couple of weeks after the switch, the logger is redeployed once: no new blind spot means under 10 s, which is all that matters.
