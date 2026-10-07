# 47: Legacy import

Status: ready-for-agent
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

- [ ] It reads the 2026-01-18 backup, `ring_history` and `ring_archive`, and takes their union, keyed on the legacy `id`. `ring_archive` rows get no flag.
- [ ] It opens the legacy databases read-only and writes nothing to them.
- [ ] One observation is written per fix, with its first row's `timestamp`. Rows are the same fix when they have identical position and, where they have `fix_ts`, their `fix_ts` are within 6 s. `fix_ts` exists from the evening of 2026-08-02, and before that identical position decides alone.
- [ ] Legacy `address`, `color` and `state` become `addr`, `clr` and `key`. `dir` and `sp` are empty.
- [ ] `ago` is `timestamp − fix_ts` in minutes where `fix_ts` exists, and empty otherwise.
- [ ] `legacy_id` holds the legacy row id.
- [ ] A vehicle's listings split wherever two consecutive rows are over 330 s apart.
- [ ] It writes no blind spots.
- [ ] Run again, it only appends, keyed on `legacy_id`, and writes no duplicate. With no new legacy rows it writes nothing.
- [ ] It stops at the moment the new logger's record begins. A test starts a local logger first and checks that the import writes nothing from then on.
- [ ] It prints, per source, the rows it read, the observations and listings it wrote, and the first and last day.
- [ ] Run into a local Postgres from the real sources, its counts are compared with what the detail ticket measured, and each difference is explained:
  - the sources' sizes then (`ring_history` 856,239 rows, `ring_archive` 106,466, the backup 511,089);
  - 27% of `ring_history` rows being the same fix served again;
  - no rows for 2026-01-18..02-07 and 2026-07-06..07-12.

## Comments

Notes for the builder, checked against the legacy databases on 2026-10-07:

- **214 rows in `ring_archive` have no `timestamp`.** They are ids 1010669 to 1010908, all of plate 06 GE 5352. With no time, they can't become observations, so the import leaves them out. `ring_history` and the backup have no such rows.
- **Test each row for `fix_ts` itself, not its date.** `fix_ts` starts partway through 2026-08-02, so rows of that day come both with and without it. After the first row that has it, no row is without it.
