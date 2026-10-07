# Assemble the v1 spec from the decisions

Type: task
Status: resolved
Blocked by: 34

## Question

Write `.scratch/ring-tracker-v1/spec.md`, the destination of the map: a spec for v1, ready to build from. Nothing is left to decide. Every decision sits in a resolved ticket, and the map's Decisions so far is the index.

- **The spec states what v1 is, not how it was decided.** No research numbers beyond the ones the code needs (thresholds, windows, minimums), no rejected options, no ticket history. Each part links the ticket that holds its detail.
- **Where two tickets disagree, the later one wins.** Later tickets amended earlier ones through the "From" notes at the end of each. A conflict those notes don't settle goes to the user.
- **Vocabulary is `GLOSSARY.md`'s.** Rider copy says departed and departs.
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

- **"The switch"** is that ticket's seven steps, in order.
- **"After the switch"** holds the list a Claude session works from a couple of weeks later:
  - legacy fixes missing from the new record, per service day;
  - whether redeploying the logger once leaves a blind spot;
  - how often blind spots start, how long each lasts and how many listings each closed, in case the 10 s has to be raised;
  - how often upstream dropped a bus and listed it again within 330 s, for information only.

  Then what follows: the Express app is deleted if the records agree, or the new record is started again if they don't. Postgres is closed from outside on the day the user first tells people about the map.

## Answer

**[`spec.md`](../spec.md) is written: eleven parts in the order above, each ending with the tickets that hold its detail.** Part 8 is "Processes, tables and deploys" and carries Dokploy and Cloudflare.

- **Rules that several tickets amended are stated once**, as they stand after the last amendment:
  - the start rule, as five steps: candidates, window, the vehicle's open trip, road geometry, confirm at the 3rd stop;
  - "in the garage", as the first fix of a stay of at least 2 min inside the polygon;
  - how an expected vehicle loses a departure: 3 min after the departure time, another vehicle starting it, upstream unlisting it unless it is a continuing bus still on its trip, or its start being taken back because it went into the garage or step 4 rejected it;
  - when an unstarted departure is due and when it is a ghost bus.
- **Two words the spec adds to `GLOSSARY.md`'s**: leave-event and scored trip, both defined at its top.
- **Settled with the user while assembling**:
  - **The find pill sits at the bottom of the map**, on a day with no timetable too.
  - **On a line whose estimates don't show, a departure that hasn't started keeps its row, without minutes**: "departs Doğu Yurtlar at 19:00", naming the line's first stop, and "Estimates for Lacivert Ring aren't reliable enough to show."
  - **The import writes no blind spots.** In the imported range a departure no vehicle started is stored as a ghost bus, also where legacy rows are missing, and nothing in v1 reads the difference ([How do the legacy logs get into the new schema?](08-legacy-import.md)).
  - **`data/` holds facts about the ring service only.**
- **Not linked from the spec**, since they hold measurements and no rule: [How common are ghost buses, and are they whole days or scattered trips?](02-ghost-bus-frequency.md), [How accurately does the timetable alone place a bus?](03-timetable-baseline-accuracy.md) and [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md).
- **The server's address and host name appear nowhere in it.**
