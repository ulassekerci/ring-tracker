# 37: Workspace skeleton and `pnpm db:setup`

Status: resolved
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

- [x] `pnpm install` at the repo root installs everything, with one lockfile. `pnpm-workspace.yaml` lists `apps/*` and `packages/*`.
- [x] `apps/backend` and `apps/web` depend on `packages/types` as `workspace:*`. `apps/logger` uses nothing from another folder of the repo.
- [x] The stack is the spec's: TypeScript, Hono, luxon, turf and postgres.js on the server side; React, Vite, TypeScript and Tailwind 4 for the page.
- [x] The logger, the backend and the page each start locally with one command.
- [x] On an empty local Postgres, `pnpm db:setup` applies every numbered file in order. Run again, it applies nothing. With one file added, it applies only that file.
- [x] Nothing applies SQL files when a process starts.
- [x] The Postgres address comes from the environment, and `.env` stays out of git.
- [x] The test command and the type-check command pass.

## Comments

- **`apps/logger` uses nothing from another folder when it runs.** Its tests get their database from `packages/db`, which is a dev dependency of the logger and of the backend (`@ring/db/testing`).
  - Installed the way its image will be, with only its own `package.json` present (`pnpm install --filter logger --prod --frozen-lockfile`), the logger gets 1 package, `postgres`, and starts.
- **`pnpm db:setup` was tried by hand on an empty database on the test server**, as this Mac has no Postgres. With throwaway files numbered 1, 9 and 10:
  - the first run applied 1, 9 and 10, in that order;
  - the second run applied nothing;
  - with a file numbered 5 added, it applied only that file;
  - a broken file numbered 11 failed with its name and exit code 1, and left nothing behind.
- **`packages/db` holds no numbered file yet.** The table that remembers them, `applied_sql_files`, is made by the command itself.
- **A test's own database** takes about 200 ms to create and 90 ms to drop on the test server. 24 created at once took 0.8 s.
- **Started by hand**: the logger prints one line and exits, as nothing keeps it running yet. The backend answered 404 on port 4037. The page was blank on port 5137, with Tailwind's stylesheet loaded and no console error.
- **pnpm**: `pnpm install` stops on no dependency's build script on macOS, so `pnpm-workspace.yaml` needs no `allowBuilds`. A pnpm other than the pinned 11.28.2 (11.18.0 here) fetches the pinned one by itself and runs it.
- **Turf** is the eight per-function packages the research used, in `apps/backend`: along, bearing, boolean-point-in-polygon, distance, length, line-slice-along, nearest-point-on-line and point-to-line-distance.
