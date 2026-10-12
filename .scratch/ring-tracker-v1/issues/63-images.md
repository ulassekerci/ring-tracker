# 63: Images

Status: resolved
Blocked by: 41, 43

## What to build

The logger and the backend each build into their own image and run as containers, the way Dokploy will build and run them.

- **The logger's image** holds the logger only. It stops at once when Docker asks, so a redeploy leaves under 10 s without polls.
- **The backend's image** holds the backend, `data/` and the commands that are run by hand or by its timers.
- **The backend's health check** lets Dokploy start a new backend first and stop the old one only once the new one is healthy.

Nothing is deployed here. Dokploy and Cloudflare are set up in [64](64-the-switch.md).

Rules and numbers: [part 8](../spec.md#8-processes-tables-and-deploys), The pieces, Folders, Deploys and the environment variables under Dokploy. Detail: [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [x] `apps/logger` and `apps/backend` each have their own Dockerfile. Each installs only its own app's dependencies, from the workspace's one lockfile.
- [x] Both images build from a clean checkout.
- [x] The backend's image holds `data/`. The logger's holds none of it.
- [x] Each command built so far runs from the backend container's terminal: the loader's check, and the nightly run, the 09:00 check and the legacy import once they exist. A later command needs no change to the image.
- [x] The Postgres address comes from the environment in both images. The backend also reads the ntfy address with its topic, and the two legacy databases' addresses.
- [x] No address, password, topic or host name is built into an image or written in the repo. The server's address and host name appear nowhere.
- [x] The backend's image has a health check on `/health`, asked every 5 s. The container is healthy only once today is rebuilt.
- [x] A backend container started with a `data/` file it can't load never turns healthy.
- [x] `docker stop` on the logger's container returns at once, not after Docker's wait runs out.
- [x] Stopping the logger's container and starting a new one, as a redeploy does, leaves no blind-spot row. How many seconds passed without a poll is measured and reported: 2–5 s are expected.
- [x] Run locally as two containers against a local Postgres: the logger writes the record, and the backend turns healthy and serves both responses.
- [x] Killing the backend's container changes nothing in the record. Killing the logger's for over 10 s leaves a blind spot with the reason `logger`.

## Comments

Built on 2026-10-12:

- **`apps/logger/Dockerfile` and `apps/backend/Dockerfile`, each built from the repo root**: `docker build -f apps/logger/Dockerfile .`. The README's The images says how.
  - Each installs its app's dependencies alone with `pnpm install --frozen-lockfile --prod --filter <app>`, from the one lockfile, with the pnpm that `packageManager` names. The logger's image has `postgres` and nothing else. The backend's has its own 13 dependencies and `packages/types`, and no dev dependency.
  - **`.dockerignore` keeps `.env`, `.git`, `.scratch`, every `node_modules`, the tests and their helpers out of both builds.** Besides their dependencies, the logger's image holds `apps/logger/src` and its `package.json`, and the backend's `apps/backend/src`, `packages/types/src`, `data/`, the root `package.json`, the lockfile and `pnpm-workspace.yaml`.
  - Built from a copy of the repo with only its tracked files and the new ones, without the build cache: 63 MB for the logger's image and 77 MB for the backend's, compressed.
- **Both run on Node 26, from `node:26-alpine`, as the user `node`.** The tests have only ever run on 26.7 (ticket 40 noted Node 24 was never tried), and the user wants 26 for its performance. The README's Set-up now says the repo runs on Node 26, with older versions not tried, and `@types/node` is 26. Node 24 should work, as no newer feature is known to be used. The tag names the major version only, so each build takes the newest 26: 26.11.1 today. Alpine's own `wget` asks the health check, so no second Node process starts every 5 s.
- **The containers run in UTC**, and every time the backend reads or prints is put on campus time by name. The backend's and the logger's 531 tests pass with `TZ=UTC`.
- **The backend's image keeps pnpm**, so a command in its terminal is typed as on the laptop: `pnpm nightly-run 2025-09-25 2026-09-13`. Each first prints ".env not found. Continuing without it." The image has `sh` and no `bash`, so Dokploy's terminal is opened with `sh`. The image copies the root `package.json` and all of `apps/backend/src`, so a later command, its script line and its file, needs no change to the image.
- **The health check** is `wget` on `/health` every 5 s, with a 3 s timeout and a start period of 1 min. The user should know this one: the 1 min and the 3 s are mine.
  - Docker's first check comes 5 s after the start, so a backend is healthy 5 s in at the soonest. Measured: 5.4 s on `ring_dev` (history 668 ms, today 958 ms), and 5.6 s on the record imported below, with today's 3,133 rows (history 759 ms, today 1,501 ms). The minute is room for a slower server.
  - **A backend that can't read a table** answers 503 until the minute is over, then three more checks fail and Docker marks it unhealthy, 70 s after it started. Tried on a database with no tables.
  - **A backend that can't load `data/`** prints why and exits with 1 as it starts. Tried with `doors` as text in `vehicles.json`: with `--restart=on-failure` it restarted 8 times in 20 s and was never healthy. `pnpm check-data` in the image names the same file and value.
- **The logger stops at once**: `docker stop` returned in 0.17 to 0.20 s, with exit code 0, five times.
- **A redeploy of the logger**, its container stopped and a new one started from the same image: 2.27, 2.70 and 2.88 s between the last successful poll before and the first after. No blind spot, and the three listings open before were still the ones open.
- **Two containers against a local Postgres**, from 18:16 to 18:28, on a throwaway database with every SQL file, on `ring-pg-54`. The logger polled the real upstream and wrote three vehicles' listings and fixes. The backend turned healthy and answered `/live` with them and `/network` with the route data.
  - **The backend's container killed**: the record went on as the logger wrote it, no blind spot, the same listings open. A new backend rebuilt today from the 16 rows there and turned healthy.
  - **The logger's container killed for 15 s**: a blind spot of 17.3 s, `logger`. The open listings were completed at its start, and new ones opened at its end.
- **Every command from the backend container's terminal**, by `docker exec` as Dokploy's terminal does, on that database:
  - `pnpm check-data`: "data/ loads: 6 lines, 36 stops and 12 vehicles."
  - `pnpm morning-check`, with `NTFY_URL` empty, printed the nightly-run message as not sent.
  - `pnpm legacy-import`, with the two legacy addresses from `.env` passed by `--env-file`: 1,543,116 rows read in 6 min 49 s, stopped at 18:16:52, where the containers' logger had begun. This is the switch's step 4.
  - `pnpm nightly-run`, then over all of that: 330 service days with a timetable, 10,429 departures, in 113 s with a 57 s replay. The running backend loaded history from it at once, 2,994 trips in 1,031 ms, and every line showed estimates.
  - **A start-first swap after it**: a second backend turned healthy 5.6 s after it started, and the first was then stopped. The user should know this one: **the old backend took 10.2 s to stop and exited with 137**, killed after Docker's wait, as the backend doesn't handle the stop signal (ticket 43 noted it, and the spec asks it of the logger only). It answers phones until then, so riders see nothing.
- **Memory, as `docker stats` showed each container every second**: the logger 32 to 38 MiB over 12 min. The backend 62 MiB with no history, 94 to 98 MiB once history was loaded, and 128 MiB when it started on the whole record. With a command running in it the container holds both: 290 MiB at most during the import, and 572 MiB during the nightly run over all history.
- **Read from the legacy databases**, for the import above: `ring_history` and `ring_archive`, and the backup's `ring_history`, each in full and read-only, into the throwaway database, which was dropped after. Nothing of them is in the repo.
- **No test was added.** Nothing in the code changed, and building and running images doesn't fit the suite. Every box above was checked by hand, as described.
- **For [64](64-the-switch.md)**, in Dokploy: build type Dockerfile, the Dockerfile paths `apps/logger/Dockerfile` and `apps/backend/Dockerfile`, and the repo root as each one's build context. The backend listens on 3000. My reading, not tried on Dokploy: with Dokploy's own health check field left empty, the image's applies.
  - **A push that changes only the root `package.json` redeploys neither image**, by the Watch Paths. Both read `packageManager` from it, and the backend's commands their script lines. A new command touches `apps/backend` too, so its push redeploys the backend.
