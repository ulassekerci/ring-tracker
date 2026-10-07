# How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?

Type: grilling
Status: resolved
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

## Answer

**v1 goes live in one sitting, straight onto the real host names: today's page and the Express app's API are a prototype nobody uses. The Express app then keeps running as the legacy logger for a couple of weeks. A Claude session compares the two records, and if they agree the Express app is deleted. The live rules use listings as the new logger records them, and nothing is measured before the switch.** Settled over three rounds with the user.

### What runs today

Checked on 2026-10-04.

- **`ringnerede.com` is a prototype page on Cloudflare Pages**, titled "Ring Nerede", with Google Analytics. Nobody knows of it or uses it (the user).
- **`api.ringnerede.com` is an Express app on the Oracle server.** It answers `/`, `/schedule` and `/ghosts`. It is also the legacy logger: the same process polls upstream and writes the legacy tables.
- **Nothing else reads that API or the legacy databases** (the user).
- **`www.ringnerede.com` doesn't resolve.**
- **Legacy rows can't say whether the legacy logger is running.** It writes nothing while no tracked bus is listed, and silences of nearly two days are normal: Sat 2026-09-19 11:23 to Mon 09-21 09:12. Its newest row on 2026-10-04 was Fri 2026-10-02 17:20:31.

### The switch

One sitting, once everything is built. There is no trial address, no quiet hour to wait for and no way back to the old site.

1. `pnpm db:setup` creates the tables.
2. The logger starts. Its record begins here.
3. The backend starts on `api.ringnerede.com`. The Express app loses that name and keeps running, only as the legacy logger.
4. The import, by hand in the backend's container. It stops where step 2 began ([How do the legacy logs get into the new schema?](08-legacy-import.md)). The running backend skips its rows from before today's 06:00 ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
5. The backend is restarted. The import also added today's rows from before step 2, and the running backend read them after the newer rows it already held. The restart rebuilds today from the record in time order.
6. A nightly run by hand over all history. The backend learns of it from the finished-run row, by notification or on its 3 s read, and reloads history without a restart ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)). Lines with 30 scored trips then show estimates.
7. The new page gets its own Pages project and takes `ringnerede.com`. The old Pages project is deleted. `www.ringnerede.com` gets its record and its redirect.

- **Between steps 3 and 7 the old page shows nothing.** Nobody sees it.
- **The new logger doesn't start earlier than the rest.** The user doesn't need real listings sooner.

### While both loggers run

- **A couple of weeks.** No fixed length, and no condition that code checks.
- **Upstream gets two polls a second for that time.** One a second is all that had been tried ([upstream.md](../../../docs/upstream.md)).
- **While the legacy logger runs, the new record can be started again without a hole.** Example: on 10-20 the comparison finds that the new logger skipped fixes since 10-06. The logger is fixed, the rows it wrote are deleted and it starts again on 10-20. The import is rerun and fills 10-06 to 10-20 from the legacy rows, the nightly run is rerun by hand, and the backend is restarted, so it rebuilds today from the new record.
- **Once the Express app is deleted, a fault in the new logger is a blind spot for good.**

### The comparison

v1 ships no script for it. The user asks a Claude session to do it from this list, which the spec repeats in its last section, "After the switch".

- **Legacy fixes missing from the new record**, per service day. Both loggers poll the same upstream every second, so a legacy fix should be in the new record with the same plate and position at the same time.
- **Whether redeploying the logger once leaves a blind spot.** Dokploy stops the old logger, then starts the new one, and for a few seconds nobody polls. 2–5 s are expected and nobody has measured it. Under 10 s costs nothing: upstream serves each fix for 16–30 s, so the new logger still finds it. From 10 s the logger records a blind spot, and every later logger deploy would leave one. The check: press Deploy on the logger and look at the blind-spot table.
  - Fine: the old one stops at 14:00:01 and the new one first polls at 14:00:04. No row appears.
  - Not fine: the first poll is at 14:00:13 and a blind spot 14:00:01–14:00:13 appears. The logger's stop and start then need fixing.
- **How often blind spots start, how long each lasts, and how many listings each one closed.** A blind spot starts after 10 s without a successful poll and closes every open listing ([What should the new logger store?](05-logger-storage.md)). If upstream or the network often drops for a little over 10 s, the user raises the 10 s, and the lengths say to what.
- **How often upstream dropped a bus and listed it again within 330 s.** For information only.

Trips aren't compared: legacy trip ids are unreliable, and the new trips come from the same code the import runs.

- **If the records agree**, the Express app is deleted, and its daily cleaner goes with it.
- **If they don't**, the new record is started again, as in the example above.

### Listings and the 40-min cap

The rules of the earlier tickets stand. They were tuned on listings inferred from legacy rows, where a silence under 330 s is one listing. The new logger closes a listing after 10 polls without the plate, so a bus that upstream drops and lists again within minutes has two listings live.

- **Live rules use listings as the logger records them.** Nothing joins a listing to the next one. A new listing decides afresh what its vehicle is expected for, also after a loss: the departure it assigns, or nothing. That can be a departure it lost. Being replaced this way is not a loss.
- **Two brief wrong states follow, and both correct themselves.**
  - A bus on the 10:00 Sarı-Kırmızı trip goes silent at 10:12. Upstream drops it at 10:15 and lists it again at 10:16:30. That listing opened 3.5 min before the 10:20, so the bus is assigned the 10:20. If the 10:20's own bus has a dead tracker, the row reads "due 10:20" until 10:23 and only then shows a ghost bus.
  - A bus waiting at A2 Metro for the 17:35 is dropped at 17:20 and listed again at 17:21:30. It lost the 17:35 when it was dropped, and the new listing opened more than 9 min before the 17:35, so it assigns nothing. The bus shows as a dark "?", and a ghost bus appears at 17:35 until the bus departs. Listed again from 17:26 on, it would be assigned the 17:35 and wait for it as before.
- **At most 2.4 a day**, against 44 departures on a default weekday. Since 2026-02-17 the legacy rows hold 463 silences of 120–330 s by one vehicle in 189 service days. In 151 the vehicle moved over 100 m, and in 312 it stood still, where most are a parked tracker's slow reporting and not a drop ([quiet_gaps.sql](../assets/cutover/quiet_gaps.sql) → [output](../assets/cutover/out/quiet_gaps.txt)).
- **The 40-min cap stays, unmeasured.** A shorter cap invents trips on the import: 28 a year at 25 min, 5 at 40 ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)). At 5 a year, a few weeks of real listings would hold none.

### Release

- **Release is the day the user first tells people about the map.** Nothing technical waits on it.
- **Postgres is closed from outside that day.** From then on the laptop reaches it through SSH, the comparison included if it comes later.

### The legacy databases

- **Both stay where they are, untouched**, and reachable as they are today. The legacy one is 248 MB. The import can be rerun from them.

### Rejected

- **A trial**: the page on Pages' own address and the backend on a temporary host name until release.
- **The new logger starting as soon as it is written**, weeks before the backend.
- **A comparison script in v1**, and the legacy logger stopping once 7 service days show under 1% of fixes missing.
- **The legacy logger stopping at the switch.**
- **A listing reopened within 330 s counting as the same listing**, with whatever its closing did undone.
- **Rerunning the cap's sweep on real listings after a semester.**
- **Dumping the legacy databases to R2, or dropping them.**
- **Postgres closed on the day of the switch, or in the sitting that deletes the Express app.**

### What changes elsewhere

- **[How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)**: "until release" means until the user first tells people. The seconds without polls at a logger redeploy aren't measured as a number; the comparison checks whether one redeploy leaves a blind spot.
- **[What should the new logger store?](05-logger-storage.md)**: the 10 s before a blind spot starts may be raised after the comparison.
- **Spec assembly** is no longer fog: [Assemble the v1 spec from the decisions](36-spec-assembly.md).
