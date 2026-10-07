# 63: Images

Status: ready-for-agent
Blocked by: 41, 43

## What to build

The logger and the backend each build into their own image and run as containers, the way Dokploy will build and run them.

- **The logger's image** holds the logger only. It stops at once when Docker asks, so a redeploy leaves under 10 s without polls.
- **The backend's image** holds the backend, `data/` and the commands that are run by hand or by its timers.
- **The backend's health check** lets Dokploy start a new backend first and stop the old one only once the new one is healthy.

Nothing is deployed here. Dokploy and Cloudflare are set up in [64](64-the-switch.md).

Rules and numbers: [part 8](../spec.md#8-processes-tables-and-deploys), The pieces, Folders, Deploys and the environment variables under Dokploy. Detail: [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [ ] `apps/logger` and `apps/backend` each have their own Dockerfile. Each installs only its own app's dependencies, from the workspace's one lockfile.
- [ ] Both images build from a clean checkout.
- [ ] The backend's image holds `data/`. The logger's holds none of it.
- [ ] Each command built so far runs from the backend container's terminal: the loader's check, and the nightly run, the 09:00 check and the legacy import once they exist. A later command needs no change to the image.
- [ ] The Postgres address comes from the environment in both images. The backend also reads the ntfy address with its topic, and the two legacy databases' addresses.
- [ ] No address, password, topic or host name is built into an image or written in the repo. The server's address and host name appear nowhere.
- [ ] The backend's image has a health check on `/health`, asked every 5 s. The container is healthy only once today is rebuilt.
- [ ] A backend container started with a `data/` file it can't load never turns healthy.
- [ ] `docker stop` on the logger's container returns at once, not after Docker's wait runs out.
- [ ] Stopping the logger's container and starting a new one, as a redeploy does, leaves no blind-spot row. How many seconds passed without a poll is measured and reported: 2–5 s are expected.
- [ ] Run locally as two containers against a local Postgres: the logger writes the record, and the backend turns healthy and serves both responses.
- [ ] Killing the backend's container changes nothing in the record. Killing the logger's for over 10 s leaves a blind spot with the reason `logger`.
