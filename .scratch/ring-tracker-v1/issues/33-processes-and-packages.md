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
