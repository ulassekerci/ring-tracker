# 37: Workspace skeleton and `pnpm db:setup`

Status: ready-for-agent
Blocked by: None (can start immediately)

## What to build

The empty frame every other ticket builds in. `main` holds only `data/` and docs today.

- **One pnpm workspace** with the folders the spec names: `apps/logger`, `apps/backend`, `apps/web`, `packages/types` and `packages/db`. `data/` stays at the repo root.
- **Each app starts and does nothing yet**: the logger and the backend as TypeScript processes, the page as a blank Vite page.
- **`pnpm db:setup`** applies the numbered SQL files in `packages/db` to the Postgres it is pointed at. A table remembers which files were applied.
- **One command each** runs every test and every type check in the workspace.

Later tickets add their tables as new numbered files. A file that has been applied is never edited.

Rules and numbers: [part 8](../spec.md#8-processes-tables-and-deploys), Folders and Tables. Detail: [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [ ] `pnpm install` at the repo root installs everything, with one lockfile. `pnpm-workspace.yaml` lists `apps/*` and `packages/*`.
- [ ] `apps/backend` and `apps/web` depend on `packages/types` as `workspace:*`. `apps/logger` uses nothing from another folder of the repo.
- [ ] The stack is the spec's: TypeScript, Hono, luxon, turf and postgres.js on the server side; React, Vite, TypeScript and Tailwind 4 for the page.
- [ ] The logger, the backend and the page each start locally with one command.
- [ ] On an empty local Postgres, `pnpm db:setup` applies every numbered file in order. Run again, it applies nothing. With one file added, it applies only that file.
- [ ] Nothing applies SQL files when a process starts.
- [ ] The Postgres address comes from the environment, and `.env` stays out of git.
- [ ] The test command and the type-check command pass.
