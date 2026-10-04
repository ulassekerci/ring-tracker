# Assemble the v1 spec from the decisions

Type: task
Status: open
Blocked by: 34

## Question

Write `.scratch/ring-tracker-v1/spec.md`, the destination of the map: a spec for v1, ready to build from. Nothing is left to decide. Every decision sits in a resolved ticket, and the map's Decisions so far is the index.

- **The spec states what v1 is, not how it was decided.** No research numbers beyond the ones the code needs (thresholds, windows, minimums), no rejected options, no ticket history. Each part links the ticket that holds its detail.
- **Where two tickets disagree, the later one wins.** Later tickets amended earlier ones through the "From" notes at the end of each. A conflict those notes don't settle goes to the user.
- **Vocabulary is `CONTEXT.md`'s.** Rider copy says departed and departs.
- **The server's address and host name are never written.**

A starting order for the parts, to change freely:

1. What v1 is, and what is out of scope.
2. `data/`: the files and what the loader's check rejects.
3. The record: what the logger writes.
4. Derivation: the projection, starts and lines, stop passages, trips, the nightly run, the legacy import.
5. The predictor: profiles, the vehicle's own pace, ranges, the replay.
6. Live rules: expected vehicles, due and ghost buses, lost tracking, a start taken back, days with no timetable.
7. The two responses and the page: pins, sheets, rows, copy, what happens without a connection.
8. Processes, tables, deploys, Dokploy and Cloudflare.
9. Timetable edits and the ntfy reminders.
10. The switch.
11. After the switch.

Reading every ticket in full won't fit one session. Work from the map's gists and open a ticket when its part is being written. If it still doesn't fit, split this ticket by part.

## Comments

From [How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md):

- **"The switch"** is that ticket's six steps, in order.
- **"After the switch"** holds the list a Claude session works from a couple of weeks later:
  - legacy fixes missing from the new record, per service day;
  - whether redeploying the logger once leaves a blind spot;
  - how often blind spots start, how long each lasts and how many listings each closed, in case the 10 s has to be raised;
  - how often upstream dropped a bus and listed it again within 330 s, for information only.

  Then what follows: the Express app is deleted if the records agree, or the new record is started again if they don't. Postgres is closed from outside on the day the user first tells people about the map.
