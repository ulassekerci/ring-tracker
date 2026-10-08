# 41: Logger: blind spots and restarts

Status: resolved
Blocked by: 40

## What to build

The record says which stretches it can't speak for. 10 s without a successful poll is a blind spot, whatever the cause: upstream failing, Postgres stopped, or the logger not running. A logger that stops and starts again inside 10 s leaves no trace.

Example: the logger is redeployed at 14:00:00.

- **It polls again at 14:00:04.** Listings carry on, and no row says it stopped.
- **It polls again at 14:00:15.** The stretch is a blind spot with the reason `logger`. The listings that were open are completed at the last successful poll before it, and the vehicles still listed get new listings.

Rules and numbers: [part 3](../spec.md#3-the-record), Blind spots and Stopping and failing; [part 8](../spec.md#8-processes-tables-and-deploys), the logger's lines under Deploys. Detail: [What should the new logger store?](05-logger-storage.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [x] New SQL files create the blind-spot table, and a place for the time of the last successful poll, which the logger keeps as it goes.
- [x] A blind spot starts after 10 s without a successful poll. The 10 s is one number in the code, since it may be raised after the switch.
- [x] Its row is written once, by the first successful poll after it, with its start, its end and why.
- [x] The same write completes the listings that were open, at the last successful poll before the blind spot. Vehicles still listed after it get new listings.
- [x] Why is `logger` when the blind spot had already started when the logger did. Otherwise it is what stopped the first poll in it: `upstream` when the poll failed, `postgres` when it couldn't be written.
- [x] A starting logger reads the open listings and the last successful poll's time from Postgres, and carries on from there. After a crash, the blind spot starts at that time.
- [x] Under 10 s without a successful poll leaves nothing in the record, and listings carry on.
- [x] A Postgres notification goes out after a blind spot's row.
- [x] Tests cover: upstream failing for 8 s and for 12 s; Postgres unreachable for 12 s while upstream answers; the logger killed and started 4 s later; the logger killed and started 15 s later.

## Comments

- **The tables are `packages/db/411_blind_spots.sql` and `412_last_successful_poll.sql`.**
  - `blind_spots` has `started_at`, `ended_at` and `why`, which can only be `logger`, `upstream` or `postgres`.
  - `last_successful_poll` holds `polled_at` in one row. The table can't hold a second, and has none before the logger's first successful poll.
- **A blind spot runs from the last successful poll before it to the first one after it.** It is one when the two are 10 s or more apart. The 10 s is `blindSpotAfter` in `logger.ts`. The backend shares no code, so ticket 43 has its own 10 s.
- **Every successful poll now writes to Postgres**: the last successful poll's time, in the same transaction as the poll's rows. So no poll is successful while Postgres is down.
  - That write alone sends no notification. One goes out with a blind spot's row, also when no vehicle is listed after it.
- **Every listing open at a blind spot is completed at the last successful poll before it.** The user should know this one.
  - That goes for a listing whose plate was already missing from up to 9 polls too. Its `unlisted_at` is then not the last poll that showed it, but up to 9 polls later.
  - It is what the spec says ("at the last successful poll before it"), and a logger that started inside the blind spot knows no other time.
- **A vehicle still listed after a blind spot gets an observation at its new listing's first poll**, also when it is served unchanged. This is ticket 40's rule for every listing, so a fix can be in two rows across a blind spot.
- **Why**:
  - "When the logger started" is the time of its first poll, which comes 1 s after the process starts. `logger` is written when that is 10 s or more after the last successful poll Postgres holds.
  - Otherwise it is what stopped the first poll since the last successful one, as far as the running logger knows. A poll the logger before it lost isn't known: upstream stops the old logger's polls, it restarts inside 10 s, Postgres stops the new one's, and the row says `postgres`.
  - A running logger that made no poll for 10 s, with none stopped, writes `logger`. It happens when the process is held up, or one poll takes that long.
- **The start-up read is part of the first poll.** `main.ts` didn't change.
  - With Postgres down at the start, each poll is one stopped by `postgres`, and the logger carries on from the record once it can read it.
- **A restart inside 10 s: each open listing is held as if the last successful poll showed its vehicle as the listing's newest observation has it.** The user should know this one too.
  - A vehicle served unchanged after the restart, with a higher `ago`, writes nothing. So the restart leaves no row.
  - **A fix can be missed**: a vehicle that hasn't moved gets a new fix while the logger is away, every other field the same, and its `ago` isn't below the one the newest observation has. Only a fix first served in those seconds can be missed. The vehicle's next one is written as usual.
  - The review asked for the held `ago` to be raised by the time since that observation. It isn't: `ago` comes in steps of 0.1 min, so the comparison would need a margin, and a wrong margin writes a fix twice at every restart.
  - A carried-on listing whose plate never shows again closes on the new logger's 10th poll without it, with the last successful poll before the start. The old logger's count of polls without the plate is lost.
- **Not handled**:
  - **A record with open listings and no last successful poll's time.** Only ticket 40's logger could have written one, into a local database. Its open listings stay open and their vehicles get new ones. Production's record begins with this logger.
  - **A write that Postgres finished but couldn't say so.** The logger counts the poll as lost, and the next one writes the blind spot's row, or a listing, a second time. Ticket 40's listings had the same gap.
- **`close()` waits for nothing.** postgres.js never finishes a plain `end()` when the last write lost its connection, which hung the tests for 10 s each. Only tests close a logger.
- **One of ticket 40's tests changed**: "a poll that can not be written to Postgres is lost" lost 12 polls, which is now a blind spot. It loses 8, and the 12 s case is a test of its own.
- **Run against upstream on 2026-10-08, 22:05 to 22:06**, three times into one local database, with `06 DV 5326` listed.
  - Stopped with the stop signal and started 3 s later: the listing carried on, and no row was written until the vehicle's next fix.
  - Killed and started again: 15.3 s between two successful polls. One blind spot, 22:05:55.062 to 22:06:10.339, `logger`. The listing was completed at 22:05:55.062, and a new one opened at 22:06:10.339 with an observation.
- **Tests**: 46 in `apps/logger/src/`, 18 of them new. The whole suite passes, 169 tests, against a throwaway Postgres in Docker.
  - The ticket's five: upstream failing for 8 s and for 12 s, Postgres unreachable for 12 s, and a logger killed and started 4 s and 15 s later. A killed logger is one that is no longer polled, and the started one is a new logger on the same database.
  - One more starts `src/main.ts` as a process, kills it and starts it again: the listing stays the one open, and no row says it stopped.
  - The others: the three ways of why, a blind spot at exactly 10 s, one with no listing open, two in a row, a carried-on listing closing, and Postgres down at the start.
  - Five were checked by breaking the logger on purpose: `>` for `>=`, no notification with a blind spot's row, listings left open, a notification with every poll, and a carried-on listing closed at the wrong time. Each made a test fail.
- **The review** found no rule broken. From it: the two "user should know" notes, the notes on why across a restart and on the two cases not handled, the test of two blind spots in a row, and `logger.ts` tidied (why is set where a poll is stopped, one check for "10 s or more").
