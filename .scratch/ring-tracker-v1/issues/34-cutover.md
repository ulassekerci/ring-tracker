# How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?

Type: grilling
Status: open
Blocked by: 33

## Question

The data boundary is settled: the import stops at the instant the new logger's own record begins, so the two never write the same period ([How do the legacy logs get into the new schema?](08-legacy-import.md)). What's open is the operational side.

- **How long both run**, and in which order the new logger, the import, the live side and the public map go live.
- **What gets compared while they overlap.** The new logger's observations and listings against the legacy rows for the same hours: fix counts, listings, starts and trips.
- **What the overlap measures.** Two live rules were tuned on listings the import infers with a 330 s split, while the new logger closes a listing after 10 polls without the plate:
  - A tracker that goes quiet for a few minutes may open a new listing live. Its vehicle can then lose the departure it was expected to drive, or be assigned one due in the next 9 minutes that it won't drive. Should a quick re-listing count as the same listing?
  - The 40-min cap that closes an unfinished trip for sequencing ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)).
  Which numbers, over how long, settle them?
- **What must hold before the legacy logger is switched off**, and what happens to its database afterwards?

## Comments

From [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md):

- **The map needs no order of its own.** With no finished nightly run, no line has 30 scored trips, so none shows estimates: tracked buses show stops left and ghost buses have no pin. Estimates appear by themselves once the import and a first nightly run are in.
- **The backend reads history only from a finished run**, at start-up and whenever a newer one finishes. A run started by hand after the import is picked up without a restart.

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **The new Postgres is reachable from outside until release, then closed.** Closing it is a cutover step. From then on the user's laptop reaches it through SSH, `pnpm db:setup` included.
- **`ringnerede.com` and `api.ringnerede.com` already answered through Cloudflare on 2026-10-04.** What serves them today, and when does it hand over to Pages and the new backend?
- **The order of the first set-up**: `pnpm db:setup` creates the tables, then the logger, then the backend, which needs the tables to turn healthy.
- **The import is a command in the backend's image**, run by hand in its container. It reads the two legacy databases' addresses from the backend's environment; both databases sit on the same server.
- **To measure in the overlap**: the seconds without polls when the logger is redeployed. 2–5 s are expected, and from 10 s every logger deploy would be a blind spot.
- **Nothing reports a stopped logger in v1.** Logging and monitoring come shortly after.
