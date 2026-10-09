# Can a geometrically undecided start open a sequencing trip?

Type: research
Status: resolved
Blocked by: 08

Findings: branch `research/undecided-start-sequencing` (commit `fd8e2f9`), file `.scratch/ring-tracker-v1/research/undecided-start-sequencing.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/undecided-start-sequencing/` on that branch.

## Question

[How is a start's line decided without upstream colors?](18-start-line-without-colors.md) left this open and said it only matters if [How do the legacy logs get into the new schema?](08-legacy-import.md) sees the same cascade. The import now exists to measure it on.

Its step 4 geometry may only **reject** a start, never pick between candidates, because Lacivert and Mor share their loop. A start it cannot decide is accepted, and step 3 sequencing then treats it as an open trip, which blocks every later start by that vehicle until the trip closes or the 40-min cap expires.

That is how a wrong start costs a right one. Of the 3 Lacivert starts the geometry could not rule out (2025-11-05, 2025-11-21, 2025-12-23), the 2025-11-21 one suppressed a real Kahverengi start behind it. Forbidding an undecided start from opening a sequencing trip would have saved that one, at a cost nobody has measured.

- Over the imported year, how many starts are geometrically undecided? Break down by line group and first stop, separating "no rival group's route comes near this first stop, so the geometry never ran" from "it ran and could not separate them".
- How many later starts does each undecided start suppress, and how many of those would have matched a departure?
- Under the alternative rule — an undecided start is accepted but does **not** open a sequencing trip — what happens to invented trips and departures tracked? Ticket 18's baseline over 2025-09-25..2026-09-13 is 5,898 starts, 1 invented trip, 5,897 of 10,061 departures tracked.
- Does the cascade recur, or is 2025-11-21 the only instance in the year?

**Adopt only if** it cuts invented trips or raises departures tracked without worsening the other.

Not in scope: whether the 40-min sequencing cap should be per line group, and what it becomes under the new logger's real listings. Ticket 18 raised both, and they need the new logger's listings rather than inferred ones.

## Answer

**No. A Lacivert start opens no sequencing trip, live or nightly.** Over the imported year the undecided starts and the Lacivert starts are the same 555. Lacivert's path lies on Mor's for its whole length, so the geometry can reject a Lacivert start but never confirm one. Live runs no geometry, so it applies the rule by line group.

- **Nightly: no change.** 6,387 starts, 0 invented trips, 6,387 of 10,061 departures tracked, with or without the rule. No leave-event is decided differently.
- **Live: 1 more departure tracked a year, no more invented trips.** It goes from 6,387 starts, 1 invented, 6,386 tracked to 6,388, 1, 6,387.

### The baseline on the import

Ticket 18's numbers reproduce exactly on its own extract (`out/t18_repro.txt`). That extract read `ring_history` and `ring_archive` as rows. The import of [How do the legacy logs get into the new schema?](08-legacy-import.md) adds the 2026-01-18 backup and keeps one observation per fix. The 2-min garage stay from [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md) closes open trips (`out/union.txt`, `out/undecided.txt`).

Starts / invented trips / departures tracked:

| data | live (steps 1–3, 5) | nightly (all five steps) |
|---|---|---|
| ticket 18's extract, as rows | 5,902 / 5 / 5,897 | 5,898 / 1 / 5,897 |
| **the import** | **6,387 / 1 / 6,386** | **6,387 / 0 / 6,387** |

- **The backup** adds 57,483 rows, all in 2025-09-25..2026-01-17, and 490 tracked departures. It loses none.
- **The geometry has to read observations, not rows.** The scan stops at the first later fix within 200 m of the first stop. On rows, 497 of 6,177 scans stopped at the leave-event's own fix served again. On observations, 1 does. The import and the new logger both keep one observation per fix, so this holds as long as nothing runs the geometry on raw legacy rows.
- The 2-min garage stay changes nothing.

### Which starts are undecided

| line group | first stop | starts | geometry never ran | undecided | confirmed |
|---|---|---|---|---|---|
| Sarı-Kırmızı | `a2Metro` | 3,845 | 3,845 | 0 | 0 |
| gray | `a2Metro` | 570 | 570 | 0 | 0 |
| Kahverengi | `a1Kapisi` | 636 | 636 | 0 | 0 |
| Mor | `a1Kapisi` | 781 | 781 | 0 | 0 |
| Lacivert | `doguYurtlar` | 555 | 0 | 555 | 0 |

- **Never ran**: no rival running that day passes `a2Metro` or `a1Kapisi`.
- **Undecided**: Mor ran on the day of every Lacivert start, and Lacivert's path is 0 m off Mor's (`out/routes.txt`).
- **The 555 look like real Lacivert trips.** 547 were told apart from Sarı-Kırmızı and came back to `doguYurtlar` within 40 min, p50 20.5 min. The other 8 lost their listing mid-loop.
- **None of the three doubtful Lacivert starts from ticket 18 is a wrong start on the import.** 2025-11-05 and 2025-11-21 are Sarı-Kırmızı section switches, which sequencing refuses. 2025-12-23 is a real Lacivert start that carried the wrong upstream color.

### What their open trips suppress

- **Nightly: nothing.** Every refusal by an open trip in the year is one of 87 leave-events at `doguYurtlar`, each refused by an open Sarı-Kırmızı trip. The geometry rejects 86 of them on its own. The 87th is a real Lacivert trip driven straight after a Sarı section, on 2026-02-25. Its blue 18:00 departure goes untracked, live and nightly. That is the only such switch in the year.
- **Live: 1 start a year.** On 2026-06-10, 06 DN 6789 was unlisted through its 17:35 Sarı-Kırmızı departure. At 17:58:19 it passed `doguYurtlar` and was taken as a Lacivert start. That open trip refused the vehicle's brown 18:20 start at `a1Kapisi`, at 18:20:51. Under the rule, brown 18:20 is tracked.
- No Kahverengi, Mor or gray open trip refuses anything.

### The cascade

- **2025-11-21 doesn't happen on the import.** The backup holds 06 DF 8064's 17:35:45 Sarı-Kırmızı start, so sequencing refuses the 18:00:08 pass at `doguYurtlar`. Reading observations also lets the geometry reject that pass. Either one alone is enough, and brown 18:20 is tracked.
- **Live, it happens once in the year**, on 2026-06-10, and the rule removes the loss.
- **Live sequencing fails once a year, on 2026-06-10.** On the other four dates ticket 18 listed (2025-10-08, 12-10, 12-19 and 12-29) the backup holds the vehicle's 17:35 start.
- Live and nightly now differ on 1 leave-event a year instead of 2. The nightly run corrects 1 live start a year, and that start claims no departure.

### Why it is safe

A leave-event needs a fix within 150 m of a first stop. Lacivert's path is 1,229 m from `a2Metro` and 864 m from `a1Kapisi`. At `doguYurtlar` a vehicle has to come back before it can depart again, and coming back ends its trip. So an open Lacivert trip can only refuse a start after the vehicle has left the Lacivert route: either the Lacivert start was wrong, or the vehicle gave up the loop.

The same result follows from a more general rule: an open trip refuses a start only at a first stop its own route passes. Sarı-Kırmızı and Mor pass `doguYurtlar`, gray passes all three first stops, and Lacivert and Kahverengi pass only their own. The two rules differ only if the lines change.

### Caveats

- The truth is the timetable, not a ground-truth log.
- Listings are inferred from rows with the 330 s split.
- Backup rows have no `fix_ts`, so they merge on identical position.
- The live gain is one vehicle-day. The case rests as much on the route geometry as on the count.

## Comments

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **In the garage now means a stay of at least 2 min** inside the garage polygon, from the first fix of that stay. Step 3's "enters the garage" close uses it, so measure the cascade with that definition.

On 2026-10-10 the rule this ticket recommended was taken out of the start rule. With step 4 run live as well, it changes no departure in the imported range, and no leave-event there is of a vehicle with a Lacivert trip underway. See [49's comments](49-rejecting-and-confirming-a-start.md).
