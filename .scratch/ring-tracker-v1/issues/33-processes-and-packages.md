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
- **Do the page and its two addresses share one domain?** Both responses are for the map's own page only.
- **Cloudflare settings to switch off**: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries. Its docs say they can remove an ETag ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)), and without it every poll carries a body.
- **To test once the map is live**: that an unchanged answer comes back through Cloudflare with no body, and whether Cloudflare Free honours a cache time of a few seconds from the server's own headers.
