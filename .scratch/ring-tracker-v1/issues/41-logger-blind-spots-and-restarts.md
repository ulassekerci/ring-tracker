# 41: Logger: blind spots and restarts

Status: ready-for-agent
Blocked by: 40

## What to build

The record says which stretches it can't speak for. 10 s without a successful poll is a blind spot, whatever the cause: upstream failing, Postgres stopped, or the logger not running. A logger that stops and starts again inside 10 s leaves no trace.

Example: the logger is redeployed at 14:00:00.

- **It polls again at 14:00:04.** Listings carry on, and no row says it stopped.
- **It polls again at 14:00:15.** The stretch is a blind spot with the reason `logger`. The listings that were open are completed at the last successful poll before it, and the vehicles still listed get new listings.

Rules and numbers: [part 3](../spec.md#3-the-record), Blind spots and Stopping and failing; [part 8](../spec.md#8-processes-tables-and-deploys), the logger's lines under Deploys. Detail: [What should the new logger store?](05-logger-storage.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

## Acceptance criteria

- [ ] New SQL files create the blind-spot table, and a place for the time of the last successful poll, which the logger keeps as it goes.
- [ ] A blind spot starts after 10 s without a successful poll. The 10 s is one number in the code, since it may be raised after the switch.
- [ ] Its row is written once, by the first successful poll after it, with its start, its end and why.
- [ ] The same write completes the listings that were open, at the last successful poll before the blind spot. Vehicles still listed after it get new listings.
- [ ] Why is `logger` when the blind spot had already started when the logger did. Otherwise it is what stopped the first poll in it: `upstream` when the poll failed, `postgres` when it couldn't be written.
- [ ] A starting logger reads the open listings and the last successful poll's time from Postgres, and carries on from there. After a crash, the blind spot starts at that time.
- [ ] Under 10 s without a successful poll leaves nothing in the record, and listings carry on.
- [ ] A Postgres notification goes out after a blind spot's row.
- [ ] Tests cover: upstream failing for 8 s and for 12 s; Postgres unreachable for 12 s while upstream answers; the logger killed and started 4 s later; the logger killed and started 15 s later.
