# How is a start's line decided without upstream colors?

Type: research
Status: resolved

Findings: branch `research/start-line-without-colors`, file `.scratch/ring-tracker-v1/research/start-line-without-colors.md`

## Question

[Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md) settled which fixes count as being at a first stop. It does not settle which line the start belongs to, and the two rules that would are in conflict:

- [What should the new logger store?](05-logger-storage.md) says `clr`, `key` and `addr` are stored raw and **never** used to decide a line or a stop.
- [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md) groups starts by **color family**, and [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) records as a caveat that its start detection read upstream colors to drop mid-route passes and to tell Kahverengi from Mor at A1 Kapısı.

Colors cannot be the answer: they were wrong on summer weekends, on 2026-02-12, and for the temporary extra service all through Nov 2025–Jan 2026.

Measuring each line's `data/geojson/` path against `data/stops.json`, only `a2Metro` is clean. The other two first stops are crossed mid-route by lines that do not start there:

| first stop | starts there | other lines within 150 m | nearest foreign line |
|---|---|---|---|
| `a2Metro` | Sarı-Kırmızı, Gri Sabah, Gri Akşam | none | 1,229 m |
| `a1Kapisi` | Kahverengi, Mor | Gri Sabah, Gri Akşam | 1 m |
| `doguYurtlar` | Lacivert | Sarı-Kırmızı, Mor, Gri Sabah, Gri Akşam | 5 m |

`doguYurtlar` is the hard case. It is the Sarı section's last stop and the Kırmızı section's first, so **every** Sarı-Kırmızı trip passes through it, and Kırmızı then shares nine consecutive stops with Lacivert. Geometry alone cannot tell a Sarı-to-Kırmızı section switch from a Lacivert start.

- Does per-vehicle sequencing settle it: a vehicle already on an open trip cannot start another? `a2Metro` is geometrically clean, so grays and Sarı-Kırmızı always get an unambiguous start there, which would bootstrap the rest.
- What happens when a vehicle's earlier trip was never detected, so it has no open trip when it passes `doguYurtlar`? How often does that happen, and does it claim a Lacivert departure?
- Ticket 05's loader guard rejects a timetable whose departure windows overlap for lines sharing a first stop, which covers Kahverengi against Mor. Does anything cover a gray bus passing `a1Kapisi` mid-trip?
- Re-run the matching from [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md) over the legacy logs with colors switched off, under the 150 m start rule, and report how many trips change line or go unmatched.

## Answer

By schedule, then the vehicle's own open trip, then plain road geometry. No upstream color anywhere, and **not one start changes line group** against the color rule over the logged year.

At a leave-event — a fix over 150 m from a first stop whose previous fix in the same listing was within 150 m ([Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md)) — decide the line group in order, stopping at the first step that rules a start out. Across a blind spot, the previous fix is the last one in the vehicle's listing that the blind spot closed.

1. **Candidates**: the line groups with departures that service day whose first stop this is. None → not a start.
2. **Schedule window**: keep the candidates whose matching window contains the event ([−3, +10] Sarı-Kırmızı and Kahverengi, [−3, +15] Lacivert and Mor, [−3, +20] gray). None → not a start, **no fallback**. More than one → refuse and flag, because `schedule.json`'s loader guard should have rejected that timetable; this never happened in 354 days. Exactly one → continue. When two departures of that one group hold the event, it is the one whose departure time is nearest, and the earlier one on a tie; no timetable in the 354 days has departures that close.
3. **Per-vehicle sequencing**: a vehicle with an open trip cannot start another, so this is that trip passing through. A trip is open until the vehicle returns within 200 m of its own first stop, enters the garage, its listing ends, or **40 min** pass, whichever comes first. A trip that resumes is open again, with the 40 min still counted from its start.
4. **Trajectory geometry**, only where another running group's route comes within 150 m of this first stop: plain point-to-polyline distance from the following fixes to each running group's **continuation** sections at that stop — the sections it drives away from the stop, so Sarı does not count at `doguYurtlar` but Kırmızı does. The first fix within 80 m of exactly one group and over 150 m from every other decides. It may only **reject**; it never picks between two candidates, because Lacivert and Mor share their loop bar the last two stops. Stop scanning when the vehicle comes back within 200 m.
5. **Confirm**: ticket 01's unchanged 60%-of-farthest-stop check within 25 min.

Use plain distance-to-path, never the along-route projection of [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md): nothing here depends on it.

### Measured over 2025-09-25..2026-09-13, against the color rule

| rule | starts | invented trips | departures tracked (of 10,061) |
|---|---|---|---|
| color (baseline) | 5,895 | 5 (0.08%) | 5,890 |
| schedule only | 5,981 | 59 (0.99%) | 5,922 |
| + sequencing | 5,902 | 5 (0.08%) | 5,897 |
| **+ geometry** | **5,898** | **1 (0.02%)** | **5,897** |

- **0 starts change line group** under any of the three. The whole disagreement with the baseline is **15 leave-events in a year**, all about whether to accept at all.
- Departures gained and lost: **+8 −1**. Kahverengi +5 −1, Lacivert +2, Mor +1; Sarı-Kırmızı and both gray rings unchanged. Every difference is in the default block.
- Schedule alone looks better on departures tracked and is not: it takes 618 Lacivert starts against 830 departures, 59 of which match nothing and 77 of which are Sarı-Kırmızı buses passing through. A rider would see a blue bus that is a red one.

### `doguYurtlar`, the only hard stop

Lacivert's 60% threshold is 860 m, which a Kırmızı bus clears at `endustri`, 882 m out, so the confirm check cannot tell them apart. They part after `mimarlik` (1,292 m), and the first genuinely exclusive point is `boteInbound` at 2,030 m.

- 5,650 leave-events there on a day with a timetable. The schedule discards 5,030: 1,252 on days with no Lacivert, 3,778 outside every Lacivert window.
- Of the **620** left: **77 are an open Sarı-Kırmızı trip's Sarı→Kırmızı section switch**, and 543 have no open trip — **538 genuine Lacivert starts** (geometrically undecided, which is what a real Lacivert trip looks like) and **5 wrong**.
- Mor crosses the same stop 559 times a year, 20:22–00:00, and **never once inside a Lacivert window**: Lacivert's last window closes at 20:15 and Mor departs `a1Kapisi` at 20:30.
- **The sequencing cap earns its place.** A trip lost inside a listing that never closes stays open for days and blocks every later start by that vehicle. 40 min is the knee: invented trips fall 28 → 8 → 5 across 25/30/40 min and then flatten, and it is 1.5× the p90 time from a Sarı-Kırmızı start to that vehicle's own `doguYurtlar` pass (26.8 min). Every extra 15 min of cap costs about one real Kahverengi start.

### When sequencing fails: 5 times a year, one cause

All 5 are `doguYurtlar` events at 17:57–18:02 by a Sarı-Kırmızı bus (2025-10-08, 2025-12-10, 2025-12-19, 2025-12-29, 2026-06-10). The vehicle goes unlisted for 24–161 min through its own 17:35 departure and its first fix back is already 157–484 m past `a2Metro`, so the strict 150 m rule cannot open its trip; 25 min later it passes `doguYurtlar` inside the 18:00 Lacivert window. **2 of the 5 claimed the 18:00 departure** under sequencing alone. The geometry layer rejects all 5.

These are exactly the cases the dropped 350 m allowance used to cover: ticket 13's strict rule creates them, and the geometry recovers them. Neither logger blank (2026-01-18..02-07, 2026-07-06..12) holds a single `doguYurtlar` leave-event, and no zero-row day, deleted row or 60%-check rejection contributes one.

### `a1Kapisi`: nothing needs to cover a gray bus, and nothing does

- **The calendar separates them, not the geometry.** Gray sits 1 m from `a1Kapisi`, but over 354 service days **gray never shares a day with Kahverengi or Mor**: gray alone on 91 days, Kahverengi with the weekday lines on 166, Mor with Sarı-Kırmızı on 64 temporary-schedule weekdays, no timetable on 33.
- All 527 gray passes the logs hold are on weekends, where no group starts at `a1Kapisi`, so the schedule alone refuses every one.
- Kahverengi against Mor is the loader guard's case, and it holds with room: the tightest same-stop window gap in the year is **17.0 min**, Kahverengi 20:00 against Mor 20:30.
- **The guard needs one fix**: compare windows by *service* time, not by clock string. Mor runs 20:30 → 00:30, which a naive sort renders as 00:30..23:50 and turns a 17-minute gap into a fake overlap.

### Live and nightly split on the geometry

- **Steps 1–3 and 5 are instant**; the schedule is static and the open-trip state is something the live logger already holds.
- **Step 4 cannot arrive in time.** The Lacivert confirm point comes p50 5.4 / max 8.0 min after the leave-event; the geometry answers p50 9.0 / max 12.2 min. In all 75 cases where both exist the geometry is later, by p50 3.7 / max 5.1 min. This is structural: the confirm threshold (860 m) sits behind the Kırmızı/Lacivert fork (1,292 m) by construction.
- **So the live logger runs 1–3 and 5; the nightly derivation and the legacy import run all five.** They agree on 5,897 starts and differ on 6 a year — the 5 false Lacivert starts above, plus one Kahverengi start the live rule suppresses behind one of them. The nightly run corrects all six the same night.
- A live geometry check would need a hold of about 5 min past the confirm point, delaying every Lacivert start 4.5 min to fix 5 a year. Rejected. Under steps 1–3 the line is always known at the leave-event.

### No fallback for out-of-window events

3,843 leave-events are refused because no window contains them, 3,778 of them at `doguYurtlar`. Taking them when exactly one group starts there and no rival crosses that day **adds 31 starts, 0 of which match a departure, and costs 48 real starts** (42 Kahverengi) suppressed behind the spurious open trips. Tracked departures fall to 5,849 and invented trips rise to 32. An out-of-window leave-event is not a start, and never makes a trip.

### What the colors were actually doing

- **On the mislabelled gray weekends they were inert.** The color-free rule ties there rather than winning — 78 of 117 departures either way — because the color rule only ever consulted a color whose family was a line running that day, and Sarı-Kırmızı and Mor do not run on those weekends.
- **Where they bit is a default weekday**, on 2026-05-08, 05-13 and 06-01: Lacivert-tagged buses starting at `a1Kapisi`, where Lacivert does run, so the color rule threw them out as mid-route passes. Those are 6 of the 8 gained departures.
- 14 service days carry over 10% of rows in a color no line runs that day: 13 Summer School weekends (up to 100%) and 2026-02-12 (25% of 1,582 rows, including 397 tagged Lacivert on a day with no Lacivert).

### Caveats

- **The truth here is the timetable, not a ground-truth log.** "Correct" means ticket 01's alignment could give the start a departure; a start that matches nothing may be a real off-timetable trip.
- **3 Lacivert starts the geometry could not rule out** (2025-11-05, 2025-11-21, 2025-12-23) are judged by circumstance. 2025-11-21 is near-certain — the same vehicle produced `a1Kapisi` leave-events 24, 41 and 61 min later, and `a1Kapisi` is not on the Lacivert route — but the other two rest on the colors the baseline saw, which is the thing under question. One of the three cost a real Kahverengi start through sequencing. That is 3 wrong starts in 354 days: 0.05% of starts, 0.36% of Lacivert's departures.
- **Listings are inferred from legacy rows** with a 330 s split. The new logger closes a listing much sooner, so a quiet tracker will re-list more often, which *increases* the failure mode above and makes the geometry layer more valuable, not less.
- **The 40-min cap and the 80 m / 150 m fit thresholds are tuned, not swept.** The cap is a knee, not a cliff: anything from 30 to 45 min lands within 2 tracked departures of the best. The thresholds were chosen so `egitimInbound` (55 m off the Lacivert path) cannot decide and `boteInbound` (372 m) can.
- Only 12 plates appear in the whole year and four of them dominate the `doguYurtlar` disagreements, so none of these counts should be read as a per-vehicle rate.
- The 2026-01-18 restored backup was not used, so its months are measured on what the live tables still hold.

### What it does not settle

- Whether a geometrically undecided start may open a sequencing trip. Forbidding it would have saved the one lost Kahverengi start on 2025-11-21, at an unmeasured cost elsewhere. It only matters if [How do the legacy logs get into the new schema?](08-legacy-import.md) sees the same cascade.
- Whether the sequencing cap should be per line group — Lacivert's loop is far shorter than gray's — and what the cap becomes under the new logger's real listings.
- Every conclusion is conditional on today's five line groups and three first stops. A new line starting at `doguYurtlar`, or a Lacivert timetable extended past 20:30, would put two groups in one window and the rule would have to refuse. The loader guard is the only thing standing there.

## Comments

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **"Enters the garage" means a stay of at least 2 min.** A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon. That definition closes an open trip in step 3.
  - Without it, a stray fix by the road near `garajlar` and `kolej`, which runs 4 m from the polygon, closes a Sarı-Kırmızı trip about a minute before it gets back to `a2Metro`. 51 of the 60 garage endings in Spring and Summer School were such strays.
  - The dwell changed no start in the expected-vehicle replay. This ticket's cascade wasn't rerun with it. A stray closes a trip at most about a minute before arrival would have closed it anyway.

From [Can a geometrically undecided start open a sequencing trip?](19-undecided-start-sequencing.md):

- **A Lacivert start opens no sequencing trip**, live and nightly. It is the only kind of start the geometry can't confirm, because Lacivert's path lies on Mor's. This answers the first item under "What it does not settle".
- **On the import the same rules give different counts.** The import adds the 2026-01-18 backup and keeps one observation per fix. The rules themselves don't change:
  - Nightly: 6,387 starts, 0 invented trips, 6,387 of 10,061 departures tracked. Live: 6,387, 1, 6,386, and 6,388, 1, 6,387 once a Lacivert start opens no trip.
  - Open Sarı-Kırmızı trips refuse 87 leave-events at `doguYurtlar` a year. 86 are section switches, and the geometry also rejects them on its own. One is a real Lacivert trip driven straight after a Sarı section, on 2026-02-25.
  - Live sequencing fails once a year, on 2026-06-10. On 2025-10-08, 12-10, 12-19 and 12-29 the backup holds the vehicle's 17:35 start.
  - None of the three doubtful Lacivert starts is wrong. 2025-11-05 and 2025-11-21 are section switches that sequencing refuses. 2025-12-23 is a real Lacivert start that carried the wrong color.
  - Live and nightly differ on 2 leave-events a year, not 6. With a Lacivert start opening no trip, they differ on 1.
- **Step 4 has to read observations, not rows.** On rows, 497 of 6,177 scans stop at the leave-event's own fix served again, because it counts as coming back within 200 m.
- The comparison against the color rule wasn't rerun on the import.

From [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md):

- **Step 5 now confirms at the line's 3rd stop, along the route.** A start confirms when the bus's progress along its line's route passes the 3rd stop, within 25 min, and before it enters the garage or comes back within 200 m of the first stop.
  - The progress starts at the bus's last fix within 150 m of the first stop, and follows a trip across a resume.
  - Over the year: 6,393 starts, 1 invented trip, 6,392 departures tracked, against 6,387, 0 and 6,387 under the 60% check.
- **Live runs all five steps, including the geometry.** It says "departed" at the leave-event and takes the start back if the geometry rejects it, about 9 min in, or if the bus enters the garage or comes back within 200 m before confirming. Live and nightly now differ only on a start that never confirms and that live had no evidence to take back: live keeps it, and the nightly run declines it.
- **A departure that already has a start isn't a candidate**, unless that start was taken back.
- **The geometry stays.** Dropping it would take a Lacivert-only rule that leans on where drivers go.
