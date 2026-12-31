# How does the user change a timetable without disrupting service?

Type: grilling
Status: resolved

## Question

Today a timetable change is an edit to `data/schedule.json`, committed and pushed, which redeploys. The user asked whether v1 should have an interface for it instead ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)).

- **What does a deploy do to service?** Nobody knows yet. Find out on Dokploy before deciding anything: how many polls the logger misses, what the map shows meanwhile, and whether a change to `data/` alone has to restart the logger at all. Code changes deploy too, so a deploy has to be safe either way.
- **Where do timetables live?**
  - Files in git, built into the image, as now.
  - Files mounted on the server and reloaded when they change.
  - Rows in Postgres, edited through an interface.
- **How does a change reach the running system?** The live side needs it at once: an entry added mid-day changes what the map shows today. The nightly run needs it to rebuild past days whose timetable changed.
- **What the user wants from an interface**: to edit from the phone when the email arrives, and to see when the next unknown stretch is. The morning reminder could link to it.
- **What an interface costs**: a login, forms for each line's departures in weekday and weekend blocks, and the checks the loader does on a file (entries that don't overlap, departure windows that don't collide). It reopens [What shape should the schedule file have?](04-schedule-file-shape.md), and loses the change history git gives a file.
- **Is it v1?** Or does v1 keep the file, with a deploy that doesn't cut service, and get the interface later?
- **What does it cover**: `schedule.json` only, or `semesters.json` and `vehicles.json` too?

## Answer

**Timetables stay files in git, built into the image, and a change is a deploy like any other. v1 has no editing screen.** The user edits from the phone by telling Claude, which runs the loader's check, commits to `main` and pushes. Settled over three rounds with the user.

### Where they live

- **All of `data/` is files in git, built into the backend's image**: `schedule.json`, `semesters.json`, `vehicles.json`, the route data and the paths. A running system never sees its files change.
- **How often**: about 6 edits to `schedule.json` in the logged year (Semester Break, July, Summer School, September, the June `default: true` entry and a holiday change), and `semesters.json` once a year.
- **The email with a break's timetable usually arrives the day before its first day** (the user).

### How a change gets in

- **A push to `main` deploys at once, at any hour.** A timetable change doesn't wait for the night.
- **The user edits from the phone by telling Claude.** Claude makes the edit, runs the loader's check, commits to `main` and pushes. Nothing goes through github.com's editor.
- **The loader's check is a command in the repo**: the code that reads `data/` and rejects a bad file, run by itself. The user can run it in a terminal too. Its name is fixed when the pnpm monorepo is set up.
- **A timetable-only push redeploys only the backend.** Each piece redeploys only when its own folders change, and `data/` is the backend's ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)). The logger reads no timetable and isn't touched.
- **Today is redone from 06:00 under the new files.** When an entry lands mid-day, the restart rebuilds today's state with it. Example: on the first day of a break with no entry, the map shows live buses only, each a dark "?". The break's timetable is pushed at 14:00. Buses already on a trip get their line and estimates at once, and the morning's trips count for the pace.
- **Past days** are re-derived by the nightly run, through each day's timetable fingerprint ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)). A changed path, stop or polygon changes no fingerprint: after one, the nightly run is run by hand over all history.

### A bad edit

- **Nothing extra guards against one.** Claude runs the check before it commits, so a bad file normally never gets pushed.
- **If one is pushed**, the new backend refuses to start on a file it can't load. It never turns healthy, so it never takes over, and the old one keeps running on the old files ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)).
- **Nothing tells the user that night.** For a break with no entry, the map is still live-only the next day and the 09:00 reminder comes again.
- **No check in the build and no Dokploy message to ntfy.** Both can be added later without touching anything else.

### `data/README.md`

- **One readme for everything under `data/`, written for people**: what each file holds, its fields, and how to change it.
  - It carries the rules for entering a timetable: dates are service days and both ends count, temporary entries and holidays are sorted by start and never overlap, a holiday entry has one timetable, so an arife with its own gets its own entry, and a line missing from a block doesn't run.
  - It ends with the steps: run the check, commit to `main`, push.
- **One line in `CLAUDE.md` points to it**, so an agent session always finds it.
- It is written when the loader is built, as part of v1, and moves with `data/` into its package.

### The reminder

- **Nothing beyond the 09:00 reminder shows the next stretch with no entry.** The stretch always starts the day after a semester ends, and nothing can be entered before the email arrives. On 2026-10-04 the next one is 2027-01-17..02-14, and the reminder first comes on Sat 16 Jan.
- **The reminder carries no link.** Its text stays as it is.

### What a Dokploy deploy does

From Dokploy's docs. Nothing is measured: there is no code to deploy yet, and how long a restart takes depends on how fast the live side rebuilds today.

- **By default it stops the running container, then starts the new one** ([Zero Downtime](https://docs.dokploy.com/docs/core/applications/zero-downtime)). Riders get no answer from the stop until the new one has rebuilt today's state: "No connection" at 10 s, pins and rows gone at 60 s ([How do phones get live positions and estimates from the server?](30-serving-phones.md)).
- **With a health check and an update config of `"Order": "start-first"`**, the new container starts first and the old one stops only once the new one passes. With `"FailureAction": "rollback"`, a new one that never passes leaves the old one running ([Rollbacks](https://docs.dokploy.com/docs/core/applications/rollbacks)). Two copies run side by side meanwhile.
- **Builds run on the server by default**, while the old version keeps serving. The docs warn that a build can freeze a small server, and recommend building the image in CI ([Going Production](https://docs.dokploy.com/docs/core/applications/going-production)).
- **Watch Paths** limit a service's deploys to pushes that touch given paths ([Watch Paths](https://docs.dokploy.com/docs/core/watch-paths)).
- **It can send "App Deploy" and "App Build Error" to ntfy** ([Ntfy](https://docs.dokploy.com/docs/core/ntfy)).

### Why not the others

- **The running server fetches the files from git**, with no restart. `data/` would enter the system by a second route, the nightly run would have to fetch the same version, and the private repo needs a token on the server.
- **A file on the server, edited in Dokploy's panel.** No change history, and the panel is awkward on a phone.
- **Rows in Postgres with an editing screen.** A login, forms for each line's weekday and weekend departures, the loader's checks redone as form errors, and a change history built by hand. It reopens [What shape should the schedule file have?](04-schedule-file-shape.md). Six edits a year don't pay for it.

### After v1

- An editing screen for timetables.

### Left to other tickets

- **Starting the new version first, and its health check route**; that a version which can't load `data/` never replaces a running one; whether a deploy loses polls: [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).
- **How fast a restart rebuilds today**: [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md).

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **The new backend starts before the old one stops**, and counts as healthy only once today is rebuilt. Riders don't see a timetable push.
- **A timetable push redeploys only the backend**: Dokploy's Watch Paths give each piece its own folders.
- **The loader's check is `pnpm check-data`.** `data/` and its `README.md` stay at the repo root.
