# 64: The switch

Status: ready-for-human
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

- [ ] A new Postgres database run by Dokploy on the same server, apart from the legacy ones. It is reachable from outside until release.
- [ ] It is dumped to Cloudflare R2 every night at 06:30, keeping the last 14. If Dokploy's backup form has no keep-count, an R2 lifecycle rule deletes dumps older than 14 days.
- [ ] Two applications, the logger and the backend, each deploying from the GitHub repo on a push to `main` that matches its Watch Paths: `apps/logger` for the logger; `apps/backend`, `packages/types` and `data` for the backend.
- [ ] Environment variables: the Postgres address for both. For the backend also the ntfy address with its topic, and the two legacy databases' addresses.
- [ ] The backend has its health check and an update config of `"Order": "start-first"` and `"FailureAction": "rollback"`.

Set up in Cloudflare:

- [ ] `api.ringnerede.com` is a proxied record to the server, with a Let's Encrypt certificate on Traefik and Cloudflare on Full (strict).
- [ ] Off for `ringnerede.com`: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries.
- [ ] A new Pages project builds `apps/web` with pnpm through its git integration, with build watch paths `apps/web` and `packages/types`.

The seven steps, in order:

- [ ] 1. `pnpm db:setup` creates the tables, run from the laptop.
- [ ] 2. The logger starts. Its record begins here.
- [ ] 3. The backend starts on `api.ringnerede.com`. The Express app loses that name and keeps running.
- [ ] 4. The import, by hand in the backend's container. It stops where step 2 began.
- [ ] 5. The backend is restarted, so it rebuilds today from the record in time order.
- [ ] 6. A nightly run by hand over all history. The backend reloads history without a restart, and lines with 30 scored trips show estimates.
- [ ] 7. The new Pages project takes `ringnerede.com`. The old Pages project is deleted. `www.ringnerede.com` gets its record and its redirect.

To test once live:

- [ ] An unchanged answer comes back through Cloudflare with no body.
- [ ] In Safari and Chrome, an unchanged answer still gives the page a fresh `Date`.
- [ ] Whether Cloudflare Free honours a cache time of a few seconds set by the backend's own headers. The answer is written in this ticket's comments.
- [ ] The map on a phone shows buses, rows and estimates, and the user's phone gets the ntfy message for each line that started showing estimates in step 6.
- [ ] A push that touches only docs deploys nothing. A push that touches `data/` redeploys only the backend.
- [ ] The first 06:05 run after the switch finishes by itself, and the 06:30 dump is in R2.

## Comments

From [63](63-images.md):

- **Each application builds from its own Dockerfile, with the repo root as its build context**: `apps/logger/Dockerfile` and `apps/backend/Dockerfile`, build type Dockerfile. The backend listens on port 3000.
- **The backend's health check is in its image**: `/health` every 5 s, with a start period of 1 min. My reading, not tried on Dokploy: with Dokploy's own health check field left empty, the image's applies, and only the update config needs setting.
- **The import in step 4 and the nightly run in step 6 were tried in the backend's image** on a local copy: `pnpm legacy-import` took 6 min 49 s and `pnpm nightly-run` over all history 113 s, and the running backend loaded history from the run without a restart.
- **The backend's terminal in Dokploy is opened with `sh`**: the image is Alpine, with no `bash`.
- **A push that changes only the root `package.json` redeploys neither image.** Both read `packageManager` from it, and the backend's commands their script lines. Adding `package.json` to the backend's Watch Paths would redeploy it on such a push, and on every other change to the root `package.json` too.
