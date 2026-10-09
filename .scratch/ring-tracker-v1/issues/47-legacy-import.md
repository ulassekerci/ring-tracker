# 47: Legacy import

Status: resolved
Blocked by: 40

## What to build

A command, run by hand, that brings the legacy logs into the record, so the predictor has a year of history on the first day.

- **Observations**: one per fix, from the union of the three legacy sources.
- **Listings**: rebuilt, since the legacy logger never stored them.
- **Blind spots**: none.

It writes nothing derived. Trips and stop passages come from the same derivation as every other day, run over the imported range ([48](48-starts-and-trips-from-the-record.md)).

The legacy databases are read-only: the import never writes to them. Their addresses are `LEGACY_DATABASE_URL` and `RESTORED_DATABASE_URL` in the environment.

Rules and numbers: [part 4](../spec.md#4-derivation), The legacy import. Detail: [How do the legacy logs get into the new schema?](08-legacy-import.md), with what the legacy rows hold and what is missing from them.

## Acceptance criteria

- [x] It reads the 2026-01-18 backup, `ring_history` and `ring_archive`, and takes their union, keyed on the legacy `id`. `ring_archive` rows get no flag.
- [x] It opens the legacy databases read-only and writes nothing to them.
- [x] One observation is written per fix, with its first row's `timestamp`. Rows are the same fix when they have identical position and, where they have `fix_ts`, their `fix_ts` are within 6 s. `fix_ts` exists from the evening of 2026-08-02, and before that identical position decides alone.
- [x] Legacy `address`, `color` and `state` become `addr`, `clr` and `key`. `dir` and `sp` are empty.
- [x] `ago` is `timestamp − fix_ts` in minutes where `fix_ts` exists, and empty otherwise.
- [x] `legacy_id` holds the legacy row id.
- [x] A vehicle's listings split wherever two consecutive rows are over 330 s apart.
- [x] It writes no blind spots.
- [x] Run again, it only appends, keyed on `legacy_id`, and writes no duplicate. With no new legacy rows it writes nothing.
- [x] It stops at the moment the new logger's record begins. A test starts a local logger first and checks that the import writes nothing from then on.
- [x] It prints, per source, the rows it read, the observations and listings it wrote, and the first and last day.
- [x] Run into a local Postgres from the real sources, its counts are compared with what the detail ticket measured, and each difference is explained:
  - the sources' sizes then (`ring_history` 856,239 rows, `ring_archive` 106,466, the backup 511,089);
  - 27% of `ring_history` rows being the same fix served again;
  - no rows for 2026-01-18..02-07 and 2026-07-06..07-12.

## Comments

Notes for the builder, checked against the legacy databases on 2026-10-07:

- **214 rows in `ring_archive` have no `timestamp`.** They are ids 1010669 to 1010908, all of plate 06 GE 5352. With no time, they can't become observations, so the import leaves them out. `ring_history` and the backup have no such rows.
- **Test each row for `fix_ts` itself, not its date.** `fix_ts` starts partway through 2026-08-02, so rows of that day come both with and without it. After the first row that has it, no row is without it.

Built on 2026-10-09:

- **The command is `pnpm legacy-import`**, which is `apps/backend/src/legacy-import/main.ts`. It reads `DATABASE_URL`, `LEGACY_DATABASE_URL` and `RESTORED_DATABASE_URL`, and stops with "… is not set" where one is missing, as the logger and the backend do. The README and `.env.example` have it.
  - `importLegacy` in `legacy-import.ts` does the work, in one transaction on the record. `report.ts` makes what is printed.
  - **`packages/db/471_observations_legacy_id.sql` is new**: a unique index on `legacy_id`, of the rows that have one. It finds the last legacy id written and refuses a second row for one. The logger's observations aren't in it. `pnpm db:setup` applies it.
  - `@ring/db/testing` now also gives `createEmptyDatabase`, for the tests' made-up legacy databases.
  - Both legacy sessions have `default_transaction_read_only` on, as the backend's session on the record has.
- **The union**: `ring_history` and `ring_archive` are read in one statement, so that a row the cleaner moves meanwhile is in one of them, and merged with the backup by id.
  - A row that two sources hold is taken from `ring_history`, then `ring_archive`, then the backup. On 2026-10-09 every such row was the same in all its fields, and no row was in both tables.
- **A row is compared with the first row of its vehicle's fix, not with the row before it.** The user should know this one. The spec doesn't say which. The observation's time and `ago` are the first row's, so "within 6 s" is counted from it.
  - Over the real rows it changes 3 rows. Each is 7 s from the row before it and within 6 s of its fix's first row, at the same position, and is the same fix.
  - Positions are compared as numbers. Every real `lat` and `lng` reads as one, and two are the same number only where they are the same text.
  - A fix whose first row has no `fix_ts` takes the first one a later row has. No real fix is so: no row lies between the last one without `fix_ts`, 2026-08-02 17:10:30, and the first with it, 18:22:02.
- **A listing's first row is always an observation**, also at the position its vehicle was last shown at. The user should know this one. The ticket has no such exception. The logger does the same, and 1 real row is so, 7 days after the vehicle's row before it.
- **Listings** run from their first row's time to their last row's, the same fix served again included. All of them are complete.
  - Rows are taken in the order of their ids. One real row, id 515970, is 4 minutes before the rows around it. It doesn't take its listing's end back, and its observation is written after later ones.
- **A row with no plate or no position is left out too**, as the record's columns can't be empty. The user should know this one. The ticket names only the 214 with no time. No real row is so.
- **Run again**, it reads the rows after the highest `legacy_id` in the record, and takes each vehicle's last fix and last listing from the record.
  - **A later run changes the `unlisted_at` of a listing an earlier run wrote**, where the vehicle's next row is within 330 s. The user should know this one. It is the one write that isn't a new row. Without it every run would end each listed vehicle's listing where it stopped reading, and two runs wouldn't write what one does.
  - The rows after the last observation are read again by each run. They are the same fix served again, and change nothing.
- **Where the logger's record begins is the first of three times**: its first observation, its first blind spot's start and its last successful poll. The user should know this one. The record doesn't hold the logger's first poll.
  - A logger that has seen no vehicle and had no blind spot has only its last successful poll, which moves on. A legacy row from before it is written. Over that stretch the logger polled every second and saw no vehicle.
  - A later run leaves the logger's listings alone: it takes a vehicle's last listing from before that time.
  - A logger first started while a run is under way is no trouble as long as the two clocks agree. The run reads the legacy rows as they were when it started, all from before the logger's first poll.
  - It sends no `read_now`. The switch restarts the backend after the import (part 10, step 5).
- **What it prints**, here from the real sources on 2026-10-09:

  ```
                rows read      taken  observations  listings  first day   last day
  ring_history    903,332    903,332       663,484        62  2025-09-25  2026-10-09
  ring_archive    118,335    118,335        59,301     3,037  2025-09-25  2026-10-08
  backup          511,089     57,483        17,778     1,282  2025-09-25  2026-01-17
  all           1,532,756  1,079,150       740,563     4,381  2025-09-25  2026-10-09
  A row that two sources hold is taken from the one listed first.
  214 rows left out: 214 with no time, 0 with no plate or no position.
  ```

  - **"taken", the line for all and the lines under the table are more than the ticket asks.** "taken" is the rows no source above has. A later run also says which legacy id it read on from, where it stopped, how many listings it carried on, and "Nothing written." when so.
  - The days are service days.
  - A listing is counted for the source of its first row. `ring_history` has 62 because the cleaner moved the rows before a trip to `ring_archive`.
- **The run from the real sources**, into a throwaway Postgres in Docker, took 6 min 36 s. Nearly all of it is the read from the server: from a local copy of the same rows it takes 26 s.
  - **The sizes**: `ring_history` has 903,332 rows against 856,239 and `ring_archive` 118,335 against 106,466. The legacy logger has kept running since the detail ticket. The backup has its 511,089.
  - The union is 1,079,150 rows. 453,606 of the backup's rows are in the tables too, 438,344 in `ring_history` and 15,262 in `ring_archive`, and 57,483 are only in the backup.
  - **The same fix served again**: 239,848 of `ring_history`'s 903,332 rows, which is 26.6% against the 27% measured. Over the union it is 338,373 of the 1,078,936 rows with a time, 31.4%.
  - **2026-01-18..02-07 and 2026-07-06..07-12 have no observation**, 21 and 7 service days. So have 2026-05-23..05-30 and 26 other service days, alone or in twos. Every service day with a legacy row has an observation, 312 of them.
  - **Checked against SQL over a local copy of the rows**: 4,381 listings both ways. The SQL compared each row with the row before it and had 3 observations more, the 3 rows above.
  - **A second run a few minutes later** read the 17 rows the legacy logger had written meanwhile, wrote 10 observations and 1 listing, and carried 1 listing on. From the local copy, where nothing is new, a second run wrote nothing.
  - The record then held 740,573 observations and 4,382 listings, all complete, and no blind spot. `dir` and `sp` are empty on every row, and `ago` is on 113,527, from 0 to 5 minutes.
- **What was read from the legacy databases**: the three tables in full, twice, in read-only sessions. Once into the throwaway Postgres, to measure what is above, and once by the import. Nothing of them is in the repo.
- **Tests**: 378 in the whole suite, against a throwaway Postgres in Docker. 29 are new, in `apps/backend/src/legacy-import/legacy-import.test.ts`, with made-up legacy databases.
  - One starts the logger as a process on a made-up upstream, then runs the import. Three more put the logger's rows in the record by hand: a blind spot before its first observation, only a last successful poll, and a run after the logger started.
  - Three run `pnpm legacy-import` and read what it prints.
  - One has 11,000 rows in two databases, over what is read and written at once.
  - **The made-up upstream and the start of the logger are copied from `apps/logger/src/main.test.ts`**, since a test imports nothing from another app.
- **The review** found every criterion built and tested, and no standard broken.
  - It found the fix whose first row has no `fix_ts`, which is fixed and tested.
  - It asked for the two tests of the union's order and of 11,000 rows, which are added.
  - Names, a repeated column list and the report's counting were tidied after it. The command now stops as the logger does when an address isn't set.
- **Not checked**: a run into a record that a real logger has written. The switch's step 4 is the first.
