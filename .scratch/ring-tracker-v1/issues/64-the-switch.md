# 64: The switch

Status: resolved
Blocked by: 46, 60, 61, 62, 63

## What to do

v1 goes live in one sitting, straight onto the real host names. The user does it, in Dokploy's and Cloudflare's panels and from the laptop.

- **Today** `ringnerede.com` is a prototype page on Cloudflare Pages, and `api.ringnerede.com` is an Express app on the server, which is also the legacy logger. Nobody uses either.
- **There is no trial address and no way back to the old site.** Between steps 3 and 7 the old page shows nothing.
- **The Express app keeps running** after it, only as the legacy logger ([65](65-after-the-switch.md)).
- **The legacy databases stay where they are**, untouched and read-only to v1.

The server's address and host name are never written in the repo, in a commit message or in a ticket.

Rules and numbers: [part 10](../spec.md#10-the-switch); [part 8](../spec.md#8-processes-tables-and-deploys), Tables, Deploys, Dokploy and Cloudflare. Detail: [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md).

## Acceptance criteria

Set up in Dokploy:

- [x] A new Postgres database run by Dokploy on the same server, apart from the legacy ones. It is reachable from outside until release.
- [x] It is dumped to Cloudflare R2 every night at 06:30, keeping the last 14. If Dokploy's backup form has no keep-count, an R2 lifecycle rule deletes dumps older than 14 days.
- [x] Two applications, the logger and the backend, each deploying from the GitHub repo on a push to `main` that matches its Watch Paths: `apps/logger` for the logger; `apps/backend`, `packages/types` and `data` for the backend.
- [x] Environment variables: the Postgres address for both. For the backend also the ntfy address with its topic, and the two legacy databases' addresses.
- [x] The backend has its health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"`.

Set up in Cloudflare:

- [x] `api.ringnerede.com` is a proxied record to the server, with a Let's Encrypt certificate on Traefik and Cloudflare on Full (strict).
- [x] Off for `ringnerede.com`: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries.
- [x] A new Pages project builds `apps/web` with pnpm through its git integration, with build watch paths `apps/web` and `packages/types`.

The seven steps, in order:

- [x] 1. `pnpm db:setup` creates the tables, run from the laptop.
- [x] 2. The logger starts. Its record begins here.
- [x] 3. The backend starts on `api.ringnerede.com`. The Express app loses that name and keeps running.
- [x] 4. The import, by hand in the backend's container. It stops where step 2 began.
- [x] 5. The backend is restarted, so it rebuilds today from the record in time order.
- [x] 6. A nightly run by hand over all history. The backend reloads history without a restart, and lines with 30 scored trips show estimates.
- [x] 7. The new Pages project takes `ringnerede.com`. The old Pages project is deleted. `www.ringnerede.com` gets its record and its redirect.

To test once live:

- [x] An unchanged answer comes back through Cloudflare with no body.
- [x] In Safari and Chrome, an unchanged answer still gives the page a fresh `Date`.
- [x] Whether Cloudflare Free honours a cache time of a few seconds set by the backend's own headers. The answer is written in this ticket's comments.
- [x] The map on a phone shows buses, rows and estimates, and the user's phone gets the ntfy message for each line that started showing estimates in step 6.
- [x] A push that touches only docs deploys nothing. A push that touches `data/` redeploys only the backend.
- [x] The first 06:05 run after the switch finishes by itself, and the 06:30 dump is in R2.

## Comments

From [63](63-images.md):

- **Each application builds from its own Dockerfile, with the repo root as its build context**: `apps/logger/Dockerfile` and `apps/backend/Dockerfile`, build type Dockerfile. The backend listens on port 3000.
- **The backend's health check is in its image**: `/health` every 5 s, with a start period of 1 min. My reading, not tried on Dokploy: with Dokploy's own health check field left empty, the image's applies, and only the update config needs setting.
- **The import in step 4 and the nightly run in step 6 were tried in the backend's image** on a local copy: `pnpm legacy-import` took 6 min 49 s and `pnpm nightly-run` over all history 113 s, and the running backend loaded history from the run without a restart.
- **The backend's terminal in Dokploy is opened with `sh`**: the image is Alpine, with no `bash`.
- **A push that changes only the root `package.json` redeploys neither image.** Both read `packageManager` from it, and the backend's commands their script lines. Adding `package.json` to the backend's Watch Paths would redeploy it on such a push, and on every other change to the root `package.json` too.

The switch, on the night of 12 to 13 Oct 2026, and the tests through 13 Oct. Times are campus time.

Set up in Dokploy:

- **Postgres 18, not 17.** The user chose `postgres:18` for its performance. Dokploy keeps 18's data on its volume only when the tag names the major version: it then mounts the volume at `/var/lib/postgresql/18/docker` (its `getMountPath`). With `postgres:latest` the data would sit outside the volume and be lost on a redeploy. Every test before ran on 17.11, and nothing failed on 18.6.
- **Its outside port is open to the user's home address only.** The server's ingress rules let in 80 and 443 from anywhere and everything else from that one address, so `pnpm db:setup` and [65](65-after-the-switch.md)'s comparison run from the user's home.
- **The backups**: Dokploy's form has a Keep the latest field, set to 14, so no R2 lifecycle rule. Its schedule has no time zone and runs in UTC, so 06:30 is `30 3 * * *`. The first scheduled dump came at 06:30: `2026-10-13T03-30-00-035Z.sql.gz`, 24.9 MB. Dumps go to `<bucket>/<the database's app name>/<prefix>/`.
- **The build context must be set: Build Path `/` and Docker Context Path `.`.** With the context path empty, Dokploy builds from the Dockerfile's own folder. The logger's first build failed with `"/apps/logger/src": not found`, from 368 B of context and a 2 B `.dockerignore`. The context path has its own Save button.
- **Watch Paths end in `/**`.** Dokploy matches each changed file's full path with micromatch, so `apps/logger` matches nothing under it. They are `apps/logger/**` for the logger, and `apps/backend/**`, `packages/types/**` and `data/**` for the backend.
- **An empty update config is start-first with rollback in Dokploy**, `{"Parallelism":1,"Order":"start-first","FailureAction":"rollback"}`, not stop-first. The logger's is set to Parallelism 1 and Order stop-first. The form lets Parallelism be empty, but its API requires it, and a save without it stores nothing. Docker reports for the logger `{"Parallelism":1,"FailureAction":"pause","Monitor":5000000000,"MaxFailureRatio":0,"Order":"stop-first"}`: pause is Docker's default, so a new logger that fails at start leaves none running. The backend's is start-first with rollback.
- **The logger's redeploy left 3.0 s without a poll**, from 03:12:06.167 to 03:12:09.173, and no blind spot. Ticket 63 measured 2.3 to 2.9 s.
- **The image's health check applies under Dokploy** with Dokploy's own field left empty: `docker ps` showed the backend healthy. Ticket 63's reading holds.

The seven steps:

- **1.** `pnpm db:setup` applied 13 files, `401_observations.sql` to `541_replay_results_factors.sql`.
- **2.** The logger's record began at 03:01:36.
- **3.** Traefik reused the Let's Encrypt certificate `api.ringnerede.com` already had, issued on 11 Oct through Cloudflare's proxy. `/` now gives the backend's 404. The Express app keeps logging: 4,574 rows of 7 plates on 13 Oct, from 08:52 to 20:38.
- **4.** `pnpm legacy-import` took under 30 s, against 63's 6 min 49 s from the laptop: the legacy databases are on the same server. 1,544,637 rows read and 1,091,031 taken; 750,724 observations and 4,435 listings, 25 Sep 2025 to 12 Oct 2026; 214 rows left out with no time.
  - **It printed "Stopped at 2026-10-13 03:32:21, where the logger's record begins."** With no observation or blind spot yet, that is the logger's last successful poll when the import ran, as the code says, not the 03:01:36 its record began. The legacy record had nothing after 00:24:10, so nothing fell between.
- **5.** The backend's Reload in Dokploy replaces its container with no build, start-first. From 03:34:49 to 03:54:48, across the Reload and step 6, all 987 reads of `/health` and of `/live` through Cloudflare got 200.
- **6.** `pnpm nightly-run` took 90 s, the replay 49 s, against 63's 113 s and 57 s. It derived 382 service days, 25 Sep 2025 to 11 Oct 2026: 10,429 trips, 188,751 stop passages and 6,680 trip fixes. The backend reloaded history without a restart: its connections stayed the ones from the Reload. Scored trips, and whether estimates show:

  | Line | In semester | Out of semester |
  |---|---|---|
  | yellow-red | 3,135, show | 682, show |
  | brown | 635, show | 18, don't |
  | blue | 533, show | 17, don't |
  | purple | 577, show | 182, show |
  | gray-day | 302, show | 55, show |
  | gray-night | 145, show | 28, don't |

  The nine ntfy messages, one for each "show", came to the user's phone.
- **7.** The Pages project builds with `pnpm --filter web build` into `apps/web/dist`, from the repo root, so Pages finds `pnpm-lock.yaml`. Its variables are `NODE_VERSION` 26.7.0 and `PNPM_VERSION` 11.28.2, on build system v3, with build watch paths `apps/web/*` and `packages/types/*`: Pages' `*` matches `/` too. The HTML and all 11 assets it serves are byte for byte a clean local build's. `www.ringnerede.com` is a proxied AAAA record to `100::` and a Redirect Rule: 301 to `https://ringnerede.com`, keeping the path and query.

Set up in Cloudflare:

- **Email Obfuscation stays on for the zone**, by the user's choice, for a contact address the page may show one day. A Configuration Rule, `(http.host eq "api.ringnerede.com")`, turns it off for the backend. The other three are off for the zone. It only rewrites HTML, so an address in a React component, which ends up in the JS bundle, gets nothing from it.
- **Cloudflare Web Analytics was injecting its beacon into the page**, so it is off now. The beacon was a script from `static.cloudflareinsights.com` and a POST to `/cdn-cgi/rum` on each load. Cloudflare adds it only when the request accepts `text/html`, so a plain `curl` doesn't show it. Visitor analytics is out of scope (part 1 of the spec). Fetched as a browser, the page is now the build's, byte for byte.
- **The page's assets come with `max-age=14400`**, not Pages' `max-age=0`. That is the zone's Browser Cache TTL, 4 h by default, which overrides a lower `max-age` on the file types Cloudflare caches. The HTML keeps `max-age=0, must-revalidate`, and every asset's name holds its content hash, so a reload still gets the newest page. Left as it is. Browser Cache TTL "Respect Existing Headers" would make every file re-checked to the letter.
- **The network the switch was done from blocks `*.pages.dev`**: a filtering box answers its TLS with an HTTP redirect. Riders use `ringnerede.com`, which isn't blocked.

To test once live:

- **An unchanged answer comes back through Cloudflare with no body.** `/live` asked again with its ETag: 304 and 0 B, with no compression, gzip, br, and a browser's `gzip, deflate, br, zstd`. For br, Cloudflare unpacked the backend's gzip and packed it again, and the weak ETag survived. The same held on the Express app before step 3.
- **A fresh `Date` in Safari and Chrome.** The page's asks for `/live` went out as 304s, and `fetch()` gave it a 200 whose `Date` moved on 2 s with each ask.
- **Cloudflare Free honours a cache time of a few seconds set by the origin's own headers.** Tried on a throwaway echo server behind a proxied name, removed after. With no rule, a path with no extension, as `/live` is, is never cached whatever its headers say. With a Cache Rule for the name, Eligible for cache, Edge TTL from the origin's headers and Browser TTL "Respect origin TTL":

  | Origin's headers | Cloudflare | The browser gets |
  |---|---|---|
  | `Cache-Control: no-cache`, `CDN-Cache-Control: max-age=3` | a hit for 3 s, then asks again | `no-cache` |
  | `Cache-Control: s-maxage=3` | a hit for 3 s, then asks again | `s-maxage=3` |
  | `Cache-Control: max-age=3` | a hit for 3 s, then asks again | `max-age=3` |
  | `Cache-Control: no-cache` | asks every time | `no-cache` |

  - **Without "Respect origin TTL", the zone's Browser Cache TTL reaches the browser** as `max-age=14400`, even in place of the origin's `no-cache`. Tried on `.js` paths with no rule. A cached `/live` would then keep phones on one answer for 4 h.
  - **On a hit, Cloudflare answers the phone's `If-None-Match` itself**: 304 and 0 B, comparing the weak ETag, with gzip, identity and a browser's list.
  - **Once a copy is stale, Cloudflare asks the origin with the copy's ETag.** With a body that didn't change, Cloudflare reported `REVALIDATED` and the phone still got a 304. So an unchanged answer costs the server one revalidation per cache time at each Cloudflare location, not "one full body" as ticket 30 has it. The origin's side wasn't seen.
  - Not tried: a cached copy of `/live`'s own gzipped body with its `Vary: Accept-Encoding`.
  - So caching `/live` one day takes a Cache Rule as above, and `CDN-Cache-Control: max-age=…` beside its `no-cache`.
- **The map on a phone**: the 20:30 Mor Ring on 13 Oct, tracked, its pin gliding along the route. The stop sheets showed estimates, ranges and the next departures. The vehicle sheet was as the spec has it. The ntfy messages: the nine above.
- **The first 06:05 run** finished at 06:05:50 and derived 12 Oct: 44 trips, a weekday's departures. The 06:30 dump is in R2, above. On 13 Oct the logger wrote 3,843 observations of 7 plates and 25 listings, with no blind spot.
- **The push tests hold**, as the user saw on pushes after the switch: a push that touches only docs deploys nothing, and one that touches `data/` redeploys only the backend.
