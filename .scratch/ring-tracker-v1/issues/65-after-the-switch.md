# 65: After the switch

Status: ready-for-human
Blocked by: 64

## What to do

Both loggers run for a couple of weeks. Then the user asks a Claude session to compare the two records, and decides whether the legacy logger can go.

- **No fixed length**, and no condition that code checks. Upstream gets two polls a second for that time.
- **v1 ships no script for the comparison.** The session works through the list below and reports what it found.
- **While the legacy logger runs, the new record can be started again without a hole.** Once the Express app is deleted, a fault in the new logger is a blind spot for good.
- **Release** is the day the user first tells people about the map. Nothing technical waits on it.

Rules and numbers: [part 11](../spec.md#11-after-the-switch). Detail: [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md), [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md), [What should the new logger store?](05-logger-storage.md).

## Acceptance criteria

The comparison, a couple of weeks after the switch:

- [ ] Legacy fixes missing from the new record, per service day. A legacy fix should be in the new record with the same plate and position at the same time.
- [ ] Whether redeploying the logger once leaves a blind spot: press Deploy on the logger and look at the blind-spot table.
  - No row: the gap was under 10 s, which is all that matters.
  - A new blind spot: the logger's stop and start need fixing, since every later logger deploy would leave one.
- [ ] How often blind spots start, how long each lasts, and how many listings each one closed.
- [ ] How often upstream dropped a bus and listed it again within 330 s. For information only.
- [ ] Trips aren't compared.
- [ ] The findings are written in this ticket's comments.

What follows:

- [ ] If upstream or the network often drops for a little over 10 s, the user raises the 10 s before a blind spot starts, by what the lengths say.
- [ ] If the records agree, the Express app is deleted, and its daily cleaner goes with it.
- [ ] If they don't, the new record is started again: the logger is fixed, the rows it wrote are deleted and it starts again. The import is rerun and fills that stretch from the legacy rows, the nightly run is rerun by hand, and the backend is restarted.
- [ ] On the day of release, Postgres is closed from outside. From then on the laptop reaches it through SSH, `pnpm db:setup` and the comparison included.
