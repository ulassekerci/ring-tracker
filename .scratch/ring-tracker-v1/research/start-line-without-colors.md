# How is a start's line decided without upstream colors?

Ticket: `issues/18-start-line-without-colors.md`. The code under question is `detect_starts()` in `research/expected-vehicle-accuracy/build.py`, which reads the upstream color family in three places: to drop a mid-route pass, to pick a line group inside a departure window, and to break a tie outside every window.

Data sources:

- Legacy `ring_history` and `ring_archive`, every row polled before 2026-09-14 06:00 local, read-only. The extract is the one ticket 10 took on 2026-09-17, reused by symlink; `extract/state.pkl` here is this ticket's own.
- `data/schedule.json`, `data/lines.json`, `data/stops.json`, `data/semesters.json`, `data/geojson/`.
- The 2026-01-18 restored backup was **not** used. Nothing here depends on the months it covers alone.

Scripts and their saved outputs are in `research/start-line-without-colors/`, and paths below are relative to that folder.

**Status (handoff).** All four questions have an answer. The recommended rule is stated below in a form that drops into ticket 05's logger spec and ticket 08's legacy import. It needs no upstream color anywhere, and it tracks **7 more departures over the logged year than the color rule does, with 4 fewer invented trips**.

## Answers in brief

- **The colors are not needed.** Over 354 logged service days (2025-09-25..2026-09-13), a rule of **schedule window + per-vehicle sequencing + trajectory geometry** decides every start without reading a color, and **no start changes line group** against the color baseline (`out/compare.txt` §1).
  - 5,898 starts against the baseline's 5,895; **5,897 departures tracked against 5,890**; **1 invented trip against the baseline's 5**.
  - Per line: Kahverengi +4, Lacivert +2, Mor +1, Sarı-Kırmızı and both gray rings unchanged (`out/compare.txt` §4).
  - The whole disagreement with the baseline is **15 leave-events in a year** (`out/compare.txt` §2).
- **The problem is one stop in one 2-hour window.** Of the three first stops, only `doguYurtlar` is genuinely contested, and only on a default weekday between 17:57 and 20:15 (`out/geo.txt` §4-6).
  - `a2Metro`: no group crosses it that does not also start there. Zero contested events (`out/starts.txt`, trajectory table).
  - `a1Kapisi`: gray crosses it at 1 m, but **gray and Kahverengi/Mor never have departures on the same service day — 0 days in 354** (`out/a1kapisi.txt` §1). Every one of the 527 gray passes is refused by the schedule alone.
  - `doguYurtlar`: 5,650 leave-events, of which **3,778 fall outside every Lacivert window** and are refused by the schedule alone. 620 remain (`out/starts.txt`).
- **Per-vehicle sequencing settles most of what is left, but not all** (`out/dogu.txt` §3).
  - Of the 620 events inside a Lacivert window, **77 are an open Sarı-Kırmızı trip's Sarı→Kırmızı section switch** and 543 have no open trip.
  - Of those 543, **538 are genuine Lacivert starts** (geometrically undecided, which is what a real Lacivert trip looks like) and **5 are Sarı-Kırmızı buses whose earlier trip was never detected**.
- **When sequencing fails it fails 5 times a year, always the same way** (`out/q2.txt`).
  - All 5 are the 17:35 Sarı-Kırmızı departure: the vehicle goes unlisted for 24-161 min through its own departure and its first fix back is already 157-484 m past `a2Metro`, so ticket 13's strict 150 m rule cannot open a trip for it. 25 min later it passes `doguYurtlar` inside the blue 18:00 window.
  - **2 of the 5 claimed a blue 18:00 departure** under sequencing alone. The geometry layer rejects all 5.
  - Neither logger blank (2026-01-18..02-07, 2026-07-06..12) holds a single `doguYurtlar` leave-event, and none of the 5 is on a zero-row day (`out/dogu.txt` §4).
- **Trajectory geometry is weak but usable, because it is only ever used to reject.** It decides 79.4% of the contested events, at p50 8.7 min (`out/live.txt` §2). At `doguYurtlar` it can only rule the Kırmızı section in or out: Lacivert and Mor share their whole loop bar the last two stops, so an undecided result is the signature of a genuine Lacivert trip.
- **It works live only with a delay.** Schedule and sequencing are instant. The geometry needs the bus to reach the fork past `mimarlik`, which arrives **3.7 min (p50) to 5.1 min (max) after Lacivert's 60% confirm point** (`out/live.txt` §3). Recommendation: **the live logger runs schedule + sequencing; the nightly derivation and the legacy import add the geometry.** The two agree on **5,897 starts and differ on 6 in a year**.
- **No fallback.** Taking an out-of-window leave-event as a start when only one group starts there adds 31 starts, **0 of which match any departure**, and costs 48 real starts through sequencing (`out/fallback.txt`).
- **The color-free rule does not do better on the mislabelled gray weekends — it ties, at 78 of 117 departures** (`out/compare.txt` §6). The reason is benign: on those days the rows carry Sarı-Kırmızı and Mor colors, which belong to no line running that day, so `build.py` never puts the color in a candidate set and silently falls through to the schedule. The colors are wrong and harmless there. They would only bite on a day where the wrong color *is* a running line.

## Definitions used

- **Scope.** Service days 2025-09-25..2026-09-13, the whole logged year. 354 days have a timetable, of which 44 have no rows at all.
- **Service day.** 06:00 to 06:00 local, as `CONTEXT.md` defines it.
- **Line group.** The lines that share a first stop and a route family: `SK` (Sarı-Kırmızı, first stop `a2Metro`, sections Sarı then Kırmızı), `KAH` (Kahverengi, `a1Kapisi`), `LAC` (Lacivert, `doguYurtlar`), `MOR` (Mor, `a1Kapisi`), `GRAY` (Gri Ring Sabah and Gri Ring Akşam, both `a2Metro`). Matching splits a group into its lines afterwards, by departure time.
- **Leave-event.** A fix over 150 m from a first stop, immediately after a fix within 150 m of it, in the same listing. Ticket 13's strict rule; the 350 m first-poll allowance is gone.
- **Confirm (drove) check.** The vehicle reaches 60% of the line group's farthest-stop distance within 25 min without first returning within 150 m. Unchanged from ticket 01. Thresholds: SK and GRAY 1,735 m, MOR 1,521 m, KAH 1,321 m, **LAC 860 m** (`out/geo.txt` §2).
- **Candidates.** The line groups with departures on that service day whose first stop this is.
- **In-window.** A candidate whose ticket 01 departure window contains the leave-event: [−3, +10] min for Sarı-Kırmızı and Kahverengi, [−3, +15] for Lacivert and Mor, [−3, +20] for gray.
- **Open trip.** A start already accepted for this vehicle that has not yet arrived back within 200 m of its first stop, entered the garage, ended with its listing, or hit the sequencing cap.
- **Sequencing cap.** 40 min (see "The sequencing cap" below).
- **Trajectory fit.** Plain point-to-polyline distance from the fixes after a leave-event to each running group's *continuation* sections at that stop — the sections it drives **away** from the stop, so Sarı does not count at `doguYurtlar` but Kırmızı does. The first fix within 80 m of exactly one group and over 150 m from every other decides. The scan stops when the vehicle returns within 200 m of the stop, so it only ever sees the drive that departed.
  - **This is not an along-route projection.** Ticket 12/17's forward-only window leapfrogs turnarounds and then discards the fixes on the leg the bus is really driving; nothing here uses it (`paths.py`).
  - A fit computed against a single group is not a geometric decision — only one group could be on that road anyway, which the schedule already said. Those are reported separately (`out/starts.txt`, the "groups" column).
- **The rule ladder**, all run on the same leave-events so a difference is always a decision difference:
  - **color** — the baseline: `build.py`'s own logic with ticket 13's strict rule.
  - **A** — schedule only: the group whose first stop it is and whose departure window contains the event.
  - **B** — A + per-vehicle sequencing.
  - **C** — B + trajectory geometry.
  - **R** — C + a fallback for out-of-window events. Measured and rejected.
- **Tracked departure.** A timetable departure that ticket 01's order-preserving alignment gave a start. **Invented trip** (unmatched start): a start the alignment could not give to any departure.

## 1. The geography: where a color could possibly be needed

`out/geo.txt`, from `data/` only.

| first stop | starts there | other sections within 150 m |
| --- | --- | --- |
| `a2Metro` | Sarı-Kırmızı, Gri Sabah, Gri Akşam | Sarı-Kırmızı / Kırmızı at 3 m |
| `a1Kapisi` | Kahverengi, Mor | Gri Sabah 1 m, Gri Akşam 1 m |
| `doguYurtlar` | Lacivert | Sarı-Kırmızı / Sarı 5 m, Mor 5 m, Gri Sabah 5 m, Gri Akşam 5 m |

- **`a2Metro` is clean.** The only foreign section touching it is Kırmızı, which belongs to Sarı-Kırmızı, which starts there. Gri Sabah and Gri Akşam are one line group and their windows are 37 min apart (08:30..18:30+20 against 19:30−3..23:30+20), so matching separates them on time. `out/starts.txt` finds **zero** `a2Metro` events with a rival crossing.
- **`a1Kapisi` is separated by the calendar, not by geometry.** Gray sits 1 m from it, but gray runs weekends and Kahverengi/Mor weekdays: **0 of 354 service days have gray together with either** (`out/a1kapisi.txt` §1). Kahverengi and Mor both start there, and their windows never overlap — the tightest pair in the year is Kahverengi 20:00 against Mor 20:30, **17.0 min apart** (`out/a1kapisi.txt` §2). Ticket 05's loader guard holds in practice.
- **`doguYurtlar` is the real problem.** It is Sarı's last stop, Kırmızı's first, and it sits 5 m from Mor and both gray paths. Only Lacivert starts there, and only on default weekdays, 17:57-20:15.
  - Lacivert's 60% threshold is **860 m**, which a Kırmızı bus clears at `endustri`, 882 m out. **The confirm check cannot tell them apart.**
  - Kırmızı and Lacivert share **9 consecutive stops** and part after `mimarlik` (1,292 m out): Kırmızı to `egitimInbound`, Lacivert to `teknokent`, 373 m apart. `egitimInbound` is still only 55 m from the Lacivert path, so the first genuinely exclusive point is `boteInbound`, 372 m off it and 2,030 m out.

## 2. Question 1: does per-vehicle sequencing settle `doguYurtlar`?

`out/dogu.txt`. 5,650 leave-events at `doguYurtlar` on a day with a timetable; 4,869 on default days, the only block where Lacivert runs.

**The schedule alone throws most of them away.** 1,252 are on days with no Lacivert at all (weekends, Semester Break, Summer School) and 3,778 fall outside every Lacivert window (`out/starts.txt`). **620 remain.**

Of those 620:

- **77 are explained as an open Sarı-Kırmızı trip's Sarı→Kırmızı section switch.** All 77 have an open SK trip; 70 of them also fit the Kırmızı geometry, 7 are geometrically undecided.
- **543 have no open trip.** 538 are geometrically undecided — the signature of a genuine Lacivert trip — and **5 fit the Kırmızı section**. Those 5 are question 2.

Lacivert starts finally accepted: **rule A 618, rule B 541, rule C 536**, against the color baseline's 533 and 830 scheduled departures.

**Does sequencing see every Sarı-Kırmızı bus passing through?** Almost. Of the 2,806 default-day events whose trajectory fits the Kırmızı section, 2,580 had an open SK trip, none had an open trip of another group, and 226 had no open trip — but **only 5 of those 226 fall inside a Lacivert window**, because the other 221 are outside 17:57-20:15 and the schedule drops them anyway.

**Mor also crosses `doguYurtlar`, and never collides.** 559 default-day events fit Mor, from 20:22 to 00:00, p50 22:36. **Zero** fall inside a Lacivert window: Lacivert's last window closes at 20:15 and Mor's first departure is 20:30 from `a1Kapisi`.

### The sequencing cap

A trip that is never closed blocks every later start by that vehicle, potentially for days: a parked tracker reporting every 300 s never splits its listing, so "lost" trips would otherwise stay open indefinitely. The cap is the fix. `out/starts.txt` sweeps it for both rules:

| cap | B starts | B invented | B tracked | C starts | C invented | C tracked |
| --- | --- | --- | --- | --- | --- | --- |
| 25 min | 5,927 | 28 | 5,899 | 5,898 | 1 | 5,897 |
| 30 min | 5,906 | 8 | 5,898 | 5,898 | 1 | 5,897 |
| **40 min** | **5,902** | **5** | **5,897** | **5,898** | **1** | **5,897** |
| 60 min | 5,899 | 5 | 5,894 | 5,896 | 1 | 5,895 |
| 75 min | 5,897 | 5 | 5,892 | 5,895 | 1 | 5,894 |
| none | 5,888 | 5 | 5,883 | 5,889 | 1 | 5,888 |

**40 min is the knee.** It is where rule B's invented trips stop falling (28 → 8 → 5, then flat), where both rules track the most departures, and it is 1.5× the p90 time from a Sarı-Kırmızı start to that vehicle's own `doguYurtlar` pass (26.8 min; p50 21.9, `out/dogu.txt` §3). Longer caps cost about one real Kahverengi start per 15 min of cap, because a stale open trip suppresses a genuine later start.

The cap can never cover everything: the same measurement has a long tail (p99 182.6 min) of passes whose previous Sarı-Kırmızı start is hours earlier because the trips in between were never detected. That tail is what the geometry layer is for, not the cap.

## 3. Question 2: when sequencing fails

`out/q2.txt` and `out/dogu.txt` §4. **5 cases over the logged year, on 5 service days.** All are `doguYurtlar` leave-events at 17:57-18:02, all Sarı-Kırmızı buses, and under rule B all 5 become Lacivert starts.

| day | time | plate | claimed a departure? |
| --- | --- | --- | --- |
| 2025-10-08 | 18:01:38 | 06 DN 6789 | no |
| 2025-12-10 | 17:58:20 | 06 DF 8064 | **blue 18:00** |
| 2025-12-19 | 17:59:33 | 06 DN 6789 | **blue 18:00** |
| 2025-12-29 | 17:57:59 | 06 DV 5326 | no |
| 2026-06-10 | 17:58:19 | 06 DN 6789 | no |

**Cause: all 5 the same.** The vehicle's rows stop for 24-161 min and resume at 17:35-17:37 — during its own 17:35 Sarı-Kırmızı departure — with the first fix back already **157, 158, 186, 206 and 484 m** past `a2Metro`. Ticket 13's strict 150 m rule needs a fix within 150 m before it will call a start, so no trip opens; 25 min later the same bus passes `doguYurtlar` inside the blue 18:00 window.

So the breakdown the ticket asked for collapses to one bucket:

| cause | cases |
| --- | --- |
| unlisted through its own Sarı-Kırmızı departure; first fix back already past `a2Metro` | 5 |
| listing gap with fixes near `a2Metro` but no crossing | 0 |
| start rejected by the 60% check | 0 |
| inside the 2026-01-18..02-07 or 2026-07-06..12 blanks | 0 |
| zero-row service day | 0 |
| deleted rows | 0 |

These 5 are exactly the cases the dropped 350 m first-poll allowance used to cover. **Ticket 13's strict rule creates them and the geometry layer recovers them:** rule C rejects all 5, because by `boteInbound` the bus is over 150 m from the Lacivert path.

For the record: 44 service days with a timetable have no rows at all, 12 coverage outages were found inside listings, and **the two logger blanks hold zero `doguYurtlar` leave-events** — they cost tracked departures, not wrong ones.

## 4. Question 3: `a1Kapisi` and the gray buses

`out/a1kapisi.txt`. Nothing needs to cover a gray bus passing `a1Kapisi` mid-trip, because it can never be confused with a Kahverengi or Mor start.

- **The timetables never put them on the same service day.** Over 354 days: gray alone on 91 days (66 default weekends, 8 Semester Break weekends, 17 Summer School weekends), Kahverengi+Lacivert+Mor+Sarı-Kırmızı on 166 default weekdays, Mor+Sarı-Kırmızı on 64 temporary-schedule weekdays, no timetable on 33. **Gray with Kahverengi or Mor: 0 days.**
- **The logs agree.** No row tagged `#737373` ever falls on a day whose timetable has Kahverengi or Mor (`out/a1kapisi.txt` §4a) — they appear only on gray-only days and on days with no timetable.
- **A colorblind check agrees too.** For every rule-C start on a day with Kahverengi or Mor departures, the share of its fixes that sit within 80 m of a gray ring **and** over 150 m from every section its own group drives: the highest any trip reaches is **41.3%**, and **none exceeds half** (`out/a1kapisi.txt` §4b). The gray rings share most of their tarmac with the other lines, so "on a gray path" alone means nothing; this test only counts fixes that are on gray and off the bus's own route.
- **The 527 gray passes the logs do hold** are all on weekends (274 Sat, 253 Sun), all fit the gray geometry, and **all 527 are refused by the schedule alone** — no group starts at `a1Kapisi` on a weekend.
- **Holidays and the unknown temporary schedules** (`July 2026`, `September 2026`) have no timetable, so no departures and no matching. 329 leave-events fall on those 12 days and none can claim anything.

## 5. Question 4: the re-run over the logged year

`out/starts.txt` and `out/compare.txt`. Every rule ran over the same 11,622 leave-events and through ticket 01's `align()`/`match()`.

| rule | starts | invented trips | departures tracked (of 10,061) |
| --- | --- | --- | --- |
| color (baseline) | 5,895 | 5 (0.08%) | 5,890 |
| A — schedule only | 5,981 | 59 (0.99%) | 5,922 |
| B — A + sequencing | 5,902 | 5 (0.08%) | 5,897 |
| **C — B + geometry** | **5,898** | **1 (0.02%)** | **5,897** |
| R — C + fallback | 5,881 | 32 (0.54%) | 5,849 |

**Rule A's higher "tracked" count is false coverage, not better coverage.** It takes 618 Lacivert starts against 830 scheduled departures; 59 match nothing at all, and 77 of the ones it does match are Sarı-Kırmızı buses passing through (§2). A rider would see a blue bus that is a red one.

**Starts that change line group: 0.** Not one leave-event is accepted by both the baseline and a color-free rule as a *different* group (`out/compare.txt` §1). The disagreement is entirely about whether to accept at all:

| rule | same | changed group | only baseline took it | only this rule took it |
| --- | --- | --- | --- | --- |
| A | 5,890 | 0 | 5 | 91 |
| B | 5,888 | 0 | 7 | 14 |
| C | 5,889 | 0 | 6 | 9 |

**Departures gained and lost, C against the baseline** (`out/compare.txt` §4):

| line | departures | color | A | B | C | C vs baseline |
| --- | --- | --- | --- | --- | --- | --- |
| Sarı-Kırmızı | 5,404 | 3,532 | 3,532 | 3,532 | 3,532 | ±0 |
| Kahverengi | 996 | 618 | 623 | 621 | 622 | +5 −1 |
| Lacivert | 830 | 533 | 559 | 536 | 535 | +2 −0 |
| Mor | 1,542 | 733 | 734 | 734 | 734 | +1 −0 |
| Gri Sabah | 884 | 322 | 322 | 322 | 322 | ±0 |
| Gri Akşam | 405 | 152 | 152 | 152 | 152 | ±0 |
| **all** | **10,061** | **5,890** | 5,922 | 5,897 | **5,897** | **+8 −1** |

Per schedule block, every difference is in the **default** block (`out/compare.txt` §5). Semester Break 2026 and Summer School 2026 are identical under all four rules: Sarı-Kırmızı 549, Mor 155+4, Gri Sabah 55, Gri Akşam 23+1. There is no Lacivert in a temporary schedule, so there is nothing to contest.

**The 15 leave-events where C and the baseline disagree** (`out/compare.txt` §2), in full:

- **5 the baseline takes and C refuses, all "outside every departure window"** — 4 Sarı-Kırmızı and 1 Mor. These are exactly the baseline's 5 invented trips: it fell back on the color when no window contained the event, and matching then had nothing to give them. C drops all 5 and loses nothing.
- **6 C takes and the baseline refuses because the row color disagreed with the timetable** — 5 Kahverengi and 1 Mor on 2026-05-08, 05-13 and 06-01, all tagged `#0000FF` (Lacivert) on buses starting at `a1Kapisi` where Lacivert does not run. All 6 matched a departure. **This is the color rule being wrong and the color-free rule being right.**
- **3 C takes as Lacivert that the baseline refused as a mid-route pass** (2025-11-05, 2025-11-21, 2025-12-23), all geometrically undecided. 2 of them matched a departure.
- **1 Kahverengi start C then loses** (2025-11-21 18:24), suppressed by the Lacivert trip C had opened at 18:00 on the same vehicle. This is the one cascade in the year, and the 40-min cap already cut it from 3 lost starts to 1.

**Rule C's single invented trip** is 2025-11-05 18:03:55, plate 06 GE 5351: C had already given the blue 18:00 departure to another vehicle that departed `doguYurtlar` at 17:57, so the real one had no departure left to match.

### The mislabelled gray weekends

`out/compare.txt` §6-7. The ticket expected the color-free rule to do **better** on the weekends where a gray ring carried Sarı-Kırmızı or Mor colors. **It does not — it ties exactly.**

- 91 gray-only service days hold 1,289 departures; **baseline 474, B 474, C 474**, identical.
- On the 13 of them whose majority row color is not gray (2026-07-19 through 2026-09-13, Summer School weekends, rows tagged 65-100% Sarı-Kırmızı and the rest Mor): **117 departures, baseline 78, B 78, C 78.**
- The reason is that `build.py` only consults the color when the color's family is a group **running that day**. Sarı-Kırmızı and Mor do not run on those weekends, so the color never enters a candidate set and the baseline silently falls through to "only group in window" — the schedule rule. The colors are wrong and inert.
- 14 service days in the year have over 10% of their rows carrying a color no line running that day uses. Thirteen are those Summer School weekends; the fourteenth is **2026-02-12**, a Semester Break weekday where 25% of 1,582 rows are wrong, including **397 rows tagged Lacivert on a day with no Lacivert at all**.
- The colors *would* bite on a day where the wrong color is a running line — which is what the 6 gained Kahverengi/Mor departures of 2026-05-08, 05-13 and 06-01 are: Lacivert-tagged buses on a default weekday, where Lacivert does run, so the baseline dropped them as mid-route passes.

## 6. The recommended color-free rule

For ticket 05's logger spec and ticket 08's legacy import. `clr`, `key` and `addr` stay stored raw and are never read here.

When a fix is over 150 m from a first stop and the previous fix in the same listing was within 150 m, that is a **leave-event**. Decide its line group in this order, stopping at the first step that answers:

1. **Candidates.** The line groups with departures on this service day whose first stop this is. If there are none, it is not a start — record a positioning run.
2. **Schedule window.** Keep the candidates whose departure window contains the leave-event ([−3, +10] Sarı-Kırmızı and Kahverengi, [−3, +15] Lacivert and Mor, [−3, +20] gray).
   - **None** — not a start; record a positioning run. **No fallback.**
   - **More than one** — ambiguous; refuse, and flag it, because ticket 05's loader guard should have rejected that timetable. *This never happened in 354 days: 0 events (`out/starts.txt`).*
   - **Exactly one** — that is the candidate group; continue.
3. **Per-vehicle sequencing.** If this vehicle already has an open trip, this is not a start — it is that trip passing through. A trip is open from its start until the vehicle comes back within 200 m of its own first stop, enters the garage, its listing ends, or **40 minutes** have passed, whichever is first.
4. **Trajectory geometry** (skip when no other group running today has a route within 150 m of this first stop; at `a2Metro` and on a weekend that is always). Take the minimum plain point-to-polyline distance from each following fix to each running group's **continuation** sections at this stop — the sections it drives away from the stop. The first fix within 80 m of exactly one group and over 150 m from every other decides. Stop scanning when the vehicle returns within 200 m of the stop, or after 40 minutes.
   - If it decides a group **other than** the candidate, this is not a start.
   - If it decides the candidate, or decides nothing, keep the candidate.
   - **The geometry only ever rejects.** It never picks between two candidates, because Lacivert and Mor share their loop and cannot be told apart this way.
5. **Confirm.** Ticket 01's unchanged 60%-of-farthest-stop check within 25 min. Only then is it a start.

Use **plain distance-to-path**, never the along-route projection: ticket 12/17's forward-only window leapfrogs turnarounds and drops the fixes on the leg the bus is actually driving, and ticket 17 is still open.

**Measured against the color baseline over 2025-09-25..2026-09-13:**

- **0 starts change line group.**
- **5,898 starts against 5,895; 1 invented trip against 5; 5,897 departures tracked against 5,890 (+8 gained, −1 lost).**
- **Failure rate: 1 start in 5,898 (0.02%) could not be matched to any departure**, against the baseline's 5 in 5,895 (0.08%).
- The residual known-wrong decisions are **3 Lacivert starts the geometry could not rule out** (2025-11-05, 2025-11-21, 2025-12-23), one of which cost a Kahverengi start through sequencing. That is **3 wrong starts in 354 days, 0.05% of starts and 0.36% of Lacivert's 830 departures.**

### Live versus import

`out/live.txt`.

- **Steps 1-3 are instant.** The schedule is static and the open-trip state is something the live logger already holds. **Rule B works live with no delay at all.**
- **Step 4 is not available in time.** The Lacivert 60% confirm point is reached p50 5.4 / p90 6.3 / max 8.0 min after the leave-event. The geometry answers p50 9.0 / p90 10.4 / max 12.2 min. **In all 75 cases where both exist, the geometry is later — by p50 3.7, p90 4.4, max 5.1 min.**
  - This is structural, not a tuning problem: Kırmızı and Lacivert share the road until `mimarlik` at 1,292 m, and Lacivert's 60% threshold is 860 m. The confirm point is *behind* the fork by construction.
- **Recommendation: the live logger runs steps 1-3 and 5; the nightly derivation and the legacy import run all five.** They agree on 5,897 starts and differ on 6 in a year: the 5 false Lacivert starts of §3 (2 of which claimed a blue 18:00 departure), plus one Kahverengi start on 2026-06-10 that the live rule suppresses because the false Lacivert trip of that evening was still open. The nightly derivation corrects all six the same night.
- **If a live geometry check is wanted anyway**, it needs a hold of **about 5 minutes past the Lacivert confirm point** — roughly 4.5 min of extra delay on every Lacivert start, to fix 5 a year. Not worth it; showing a blue bus 4.5 min late every trip is worse than showing the wrong line twice a year.
- **Between the leave-event and the confirm point nothing is published anyway.** The confirm check is what makes a start public, so the only question is whether the line is known by then, and under steps 1-3 it always is.

### What rule C's rejections actually cost

Over the 11,622 in-scope leave-events (`out/live.txt` §5): 5,898 accepted, 5,622 refused by the schedule, 78 by sequencing, 19 by the confirm check, **5 by the geometry**. The geometry layer is a correction of 5 events a year, not a workhorse. Its value is that those 5 are all wrong in the same rider-visible way — a red bus shown as blue at the top of the hour.

### Why no fallback

`out/fallback.txt`. 3,843 leave-events are refused because no window contains them (3,778 of them at `doguYurtlar`, i.e. Sarı-Kırmızı, Mor and gray passing through). A fallback that takes them when exactly one group starts there and no rival crosses that day:

- **adds 31 starts, 0 of which match a departure;**
- **costs 48 real starts** (42 Kahverengi, 3 Mor, 2 Lacivert, 1 Sarı-Kırmızı), all suppressed by sequencing behind a spurious open trip;
- drops tracked departures from 5,897 to 5,849 and invented trips from 1 to 32.

An out-of-window leave-event should be recorded as a **positioning run**, never a trip.

## For other tickets

- **Ticket 05 (logger spec).** The rule above replaces the three color reads in `detect_starts`. Its loader guard is confirmed necessary and sufficient: 0 ambiguous events in 354 days, tightest same-stop window gap 17.0 min (Kahverengi 20:00 against Mor 20:30). The guard should also refuse a timetable where two groups sharing a first stop have overlapping windows **across the 06:00 service-day boundary** — Mor's span runs 20:30 to 00:30, which is the case a naive string sort gets backwards.
- **Ticket 08 (legacy import).** Run all five steps. The import can see whole trips, so the geometry costs nothing there.
- **Ticket 13 (start rule).** The strict 150 m rule is what produces the 5 sequencing failures of §3 — a vehicle whose first fix back is 157-484 m past its first stop. That is the intended trade: the strict rule costs 5 undetected Sarı-Kırmızı starts a year and the geometry layer stops them from becoming wrong Lacivert ones.
- **Ticket 17 (along-route projection).** Nothing here depends on it. If it is ever fixed, it would not help: the discriminator needed is "is this bus on the Kırmızı road or the Lacivert road", which plain distance-to-path answers directly.
- **The map's Notes on upstream colors** can be firmer: over the logged year the colors decide **nothing** that the schedule, the vehicle's own open trip and the road geometry do not decide better. On 14 service days over 10% of rows carry a color belonging to no line running that day, peaking at 100% on 13 Summer School weekends and 397 Lacivert-tagged rows on 2026-02-12.

## Caveats

- **The truth here is the timetable, not a ground-truth log.** "Correct" means ticket 01's alignment could give the start a departure. A start that matches nothing may be a real off-timetable trip; a departure with no start may be one nobody drove. The logs cannot tell these apart.
- **The 3 undecided Lacivert starts are judged by circumstance, not proof.** 2025-11-21 is near-certain (the same vehicle produced `a1Kapisi` leave-events 24, 41 and 61 min later, and `a1Kapisi` is not on the Lacivert route), but 2025-11-05 and 2025-12-23 rest on the color the baseline saw, which is the thing under question.
- **Listings are inferred from legacy rows** with a 330 s split, as in ticket 10. The new logger closes a listing after 10 s without the vehicle, so a quiet tracker will re-list more often. Since a leave-event needs both fixes in the same listing, a noisier listing inference **increases** the §3 failure mode, and the geometry layer becomes more valuable rather than less.
- **The sequencing cap is tuned on one year of one logger.** 40 min is a knee, not a cliff: anything in 30-45 min gives within 2 tracked departures of the best. Re-check it once the new logger's listings are real.
- **The trajectory fit's 80 m / 150 m thresholds were not swept.** They were chosen so that `egitimInbound` (55 m from the Lacivert path) cannot decide and `boteInbound` (372 m) can. A sweep would be cheap and has not been done.
- **The geometry decides only 79.4% of contested events** (4,048 of 5,098). The undecided rest are almost all `doguYurtlar` events where Lacivert and Mor are both plausible — which is harmless, because the geometry is only used to reject.
- **`out/starts.txt`'s trajectory table lists 527 `a1Kapisi` and 552 `doguYurtlar` events as "1 group fits" at 0.0 min.** Those are not geometric decisions: only one running group has a continuation there, so the schedule had already answered. They are reported separately for exactly that reason.
- **The extract is the ticket 10 one, reused by symlink.** `extract/state.pkl` is this ticket's own. The 2026-01-18 restored backup is not used anywhere, so the months it covers are measured with whatever the live tables still hold — 44 zero-row service days and 2 logger blanks are counted as coverage loss, not as rule failures.
- **Four plates dominate the `doguYurtlar` disagreements** (06 DF 8064, 06 DN 6789, 06 DV 5326, 06 DF 8063). With 12 plates in the whole year, per-vehicle counts are small and none of the §3 numbers should be read as a per-vehicle rate.

## Open questions

- **Should the live logger publish a line it may revise?** The recommendation is that it publishes under steps 1-3 and the nightly derivation corrects — 5 corrections a year, 2 of them rider-visible as a blue departure that was really red. Ticket 07's call whether a silent overnight correction is acceptable.
- **2025-11-21: should a geometrically undecided start be allowed to open a sequencing trip?** Preventing that would have saved the one lost Kahverengi start, at unknown cost elsewhere. Not measured.
- **Should the sequencing cap be per line group?** Lacivert's loop is much shorter than gray's. One cap of 40 min is what was measured; a per-group cap was not.
- **What happens at a first stop that a *future* line crosses?** Every conclusion here is conditional on today's five line groups and three first stops. A new line starting at `doguYurtlar`, or a Lacivert timetable extended past 20:30, would put two groups in one window and the rule would have to refuse — the loader guard is the only thing standing there.

## Scripts and outputs

Run in order, all from `research/start-line-without-colors/` with `RING_EXTRACT_DIR=./extract`:

- `paths.py`: section polylines from `data/geojson/` and plain point-to-polyline distance with a 300 m grid index. Deliberately not an along-route projection. No output of its own.
- `geo.py` → `out/geo.txt`: the static geography — which sections come within 150 m of which first stop, the 60% thresholds, where Kırmızı and Lacivert part, which groups share a service day, the per-block window spans. Reads `data/` only, no logs. ~2 s.
- `starts.py` → `extract/state.pkl` and `out/starts.txt`: every leave-event with its candidates, windows, rivals and trajectory fit; the sequencing-cap sweep; the five rules run through ticket 01's matching. ~4 min.
- `dogu.py` → `out/dogu.txt`: questions 1 and 2 at `doguYurtlar`. ~10 s.
- `q2.py` → `out/q2.txt`: each sequencing failure traced back through the vehicle's own rows to its cause. ~5 s.
- `a1kapisi.py` → `out/a1kapisi.txt`: question 3 — timetable separation, the loader-guard window gaps, the gray passes the logs hold, and two colorblind tests for a gray bus on a Kahverengi/Mor day. ~3 min.
- `compare.py` → `out/compare.txt`: question 4 — per-event and per-departure comparison against the color baseline, per line and per schedule block, and the mislabelled gray weekends. ~30 s.
- `live.py` → `out/live.txt`: when each layer's answer is available against the 60% confirm point. ~20 s.
- `fallback.py` → `out/fallback.txt`: what an out-of-window fallback would buy and cost. ~2 s.

**Reuse.** `common.py` and `build.py` come from `research/expected-vehicle-accuracy/` via `sys.path`; `build.py` supplies row loading, outage finding, listing splitting, `window_contains`, `align` and `match`, so the only thing that differs between rules is how a leave-event gets its line group. `extract/` is gitignored — `extract/rows.csv` is a symlink to ticket 10's extract and `extract/state.pkl` is rebuilt by `starts.py`. A fresh checkout needs ticket 10's `extract.sh` first.

**Tuning knobs** (`starts.py`): `NEAR=150`, `ARRIVE=200`, `DROVE=0.6`, `CONFIRM_WITHIN=25 min`, `FIT_NEAR=80`, `FIT_FAR=150`, `FIT_WINDOW=40 min`, `OPEN_CAP=40 min` (override with `RING_OPEN_CAP`).

## Next steps

None blocks the ticket's resolution.

1. **Sweep the trajectory thresholds** (`FIT_NEAR`, `FIT_FAR`). They were reasoned from stop geometry, not measured. A sweep in `starts.py` is a few lines.
2. **Re-measure the sequencing cap once the new logger's listings are real.** The 40 min knee is inferred from 330 s listing splits.
3. **Decide the 2025-11-21 question** — whether an undecided start may open a sequencing trip — if ticket 08 sees the same cascade in the import.

**Pitfalls and dead ends already tried:**

- **The out-of-window fallback in every form tried.** A broad version (any single candidate) blocked 87-128 Kahverengi starts through sequencing; narrowing it to "and no rival crosses here today" still costs 48 real starts for 31 that match nothing.
- **No sequencing cap at all.** A trip lost inside a listing that never closes stayed open for days (start→end p99 up to 64,522 min) and blocked every later start by that vehicle.
- **Comparing sections instead of line groups, and counting a section that terminates at the stop.** Sarı is not a continuation at `doguYurtlar`; Kırmızı is. Fixed with `CONT[(group, first stop)]`.
- **A 40-minute trajectory window with no arrival cutoff** reached into the vehicle's *next* trip and produced 8 spurious "fits Mor" results inside Lacivert windows (a Lacivert 20:00 trip ending ~20:20, then driving to `a1Kapisi` for Mor 20:30). Fixed by stopping the scan at the first fix back within 200 m.
- **Reading a "1 group fits" trajectory result as a geometric decision.** It is the schedule's answer wearing a geometry hat.
- **Sorting a line's departure times as strings** to get its span. Mor runs 20:30 to 00:30, which string order renders as "00:30 .. 23:50" and turns a 17-minute gap into a fake overlap. Sort by service time.
- **The worktree guard refuses compound Bash commands** that mix `cd`, heredocs and git, as ticket 10 also found. Write files with the editor tool and run them as separate plain commands.
