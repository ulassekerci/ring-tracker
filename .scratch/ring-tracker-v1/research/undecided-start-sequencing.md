# Can a geometrically undecided start open a sequencing trip?

Ticket: `issues/19-undecided-start-sequencing.md`. The rule under question is ticket 18's step 3, per-vehicle sequencing. Every accepted start opens a trip that refuses the vehicle's later starts until it closes, including a start that step 4, the trajectory geometry, could not decide.

Data sources:

- Legacy `ring_history` and `ring_archive` and the 2026-01-18 restored backup: every row polled before 2026-09-14 06:00 local. They are read through `q.sh`, which opens a read-only session and runs SELECT only. `extract.sh` copies them to `extract/union/`, and `union.py` joins them on the legacy id, which is ticket 08's union.
- Ticket 18's own extract (`ring_history` + `ring_archive`, no backup), reused read-only by symlink as `extract/t18/rows.csv`.
- `data/schedule.json`, `data/semesters.json`, `data/lines.json`, `data/stops.json` and `data/geojson/`, through ticket 18's code. No web source.

Scripts and their saved outputs are in `research/undecided-start-sequencing/`. Paths below are relative to that folder.

- Ticket 18's `starts.py` and `paths.py` and expected-vehicle-accuracy's `build.py` are imported unchanged.
- `undecided.py` asserts that its `decide()` reproduces ticket 18's rules B and C exactly on every data variant, before it changes any policy.

**Status (handoff).** All four questions have an answer. The ticket's alternative changes nothing in the nightly rule on the import. In the live rule it tracks 1 more departure a year with 0 more invented trips. Recommended: **a Lacivert start does not open a sequencing trip**, live and nightly.

## Answers in brief

- **Ticket 18's baseline reproduces exactly, and ticket 08's union moves it** (`out/t18_repro.txt`, `out/union.txt`, `out/undecided.txt` §1).
  - Rule C (nightly and import): 5,898 starts / 1 invented trip / 5,897 of 10,061 departures tracked on ticket 18's extract. On the import: **6,387 / 0 / 6,387**.
  - Rule B (live): 5,902 / 5 / 5,897. On the import: **6,387 / 1 / 6,386**.
  - The backup adds 57,483 rows, all in 2025-09-25..2026-01-17, and 490 tracked departures.
  - Reading one observation per fix instead of rows moves 2 departures on 2025-11-21: brown 18:20 is tracked, and blue 18:00, which a false start claimed, is not. It also removes ticket 18's 1 invented trip.
- **Q1. 555 of the import's 6,387 rule-C starts are geometrically undecided, all Lacivert at `doguYurtlar`** (§2).
  - The other 5,832 are "the geometry never ran": no other group running that day has a route through `a2Metro` (4,415 starts) or `a1Kapisi` (1,417).
  - **0 starts are geometrically confirmed.** Lacivert's path lies on Mor's for its whole length (`out/routes.txt` §2), and Mor ran on the day of all 555. The geometry can only reject a Lacivert start.
  - 547 of the 555 have the Lacivert shape: the scan separated them from Sarı-Kırmızı, and they were back at `doguYurtlar` within 40 min, p50 20.5 min. 6 more were separated before their listing ended.
- **Q2. On the import, undecided starts suppress 0 later starts under rule C** (§3a).
  - The only rule-C suppressions in the year are 87 leave-events at `doguYurtlar` inside a Lacivert window, each refused by an open Sarı-Kırmızı trip. The geometry rejects 86 of them on its own, as Sarı→Kırmızı section switches. The 87th is a Lacivert trip after a Sarı section (2026-02-25).
  - **Live, Lacivert starts suppress 1** (§3b). The false Lacivert start on 2026-06-10 at 17:58:19 refused the same vehicle's Kahverengi start at 18:20:51, which matches brown 18:20.
  - No Kahverengi, Mor or gray open trip refuses anything, live or nightly.
- **Q3. The alternative changes 0 leave-events in rule C on the import: 6,387 / 0 / 6,387 either way. Live it gives 6,388 / 1 / 6,387: +1 departure tracked, 0 more invented** (§5).
- **Q4. The cascade does not recur in rule C. On the import it does not happen at all.** 2025-11-21 was an artifact of ticket 18's extract twice over (§1, §3a):
  - **Rows, not observations.** The geometry scan stops at the first later fix within 200 m of the first stop. On rows that is often the leave-event's own fix served again: 497 of 6,177 scans on ticket 18's extract stopped there, and 1 of 6,268 on the import. Read as observations, ticket 18's own rows let the geometry reject the 18:00:08 pass as Sarı-Kırmızı.
  - **No backup.** The backup holds 06 DF 8064's 17:35:45 Sarı-Kırmızı start, so sequencing refuses the 18:00:08 pass as well.
  - **Live, the same shape happens once in the imported year, on 2026-06-10.**
- **Ticket 18's 3 "undecided but wrong" Lacivert starts are 0 on the import.** 2025-11-05 17:57:00 and 2025-11-21 18:00:08 were Sarı-Kırmızı section switches, and the import refuses both. 2025-12-23 20:00:53 is a right start with a wrong color: the scan separated it from Sarı-Kırmızı, and it was back at `doguYurtlar` 24.7 min later.
- **Why the rule is safe.** Lacivert's route passes no other first stop: its path is 864 m from `a1Kapisi` and 1,229 m from `a2Metro` (`out/routes.txt` §1). A bus on a Lacivert trip cannot produce a leave-event where another start could be refused. So an open Lacivert trip refuses a start only once the vehicle is off the Lacivert route: after a wrong Lacivert start, or after it abandoned the loop.

## Definitions used

Ticket 18's rule and terms, unchanged: leave-event, candidates, in-window, open trip, the 40-min sequencing cap, trajectory fit, and the 60% confirm check. See `research/start-line-without-colors.md`, "Definitions used". In short:

- **Rule B** is the live rule: schedule window + sequencing + confirm.
- **Rule C** is the nightly and import rule: rule B + the trajectory geometry, which may only reject.
- **Garage**, for "enters the garage" in step 3: ticket 14's definition. A vehicle is in the garage from the first fix of a stay of at least 2 min inside the garage polygon (`load.py`).
- **Geometry class** of an accepted rule-C start:
  - **never ran**: no other group running that day has a route through this first stop (`starts.CROSSING`), so step 4 has nothing to compare.
  - **undecided**: it ran, and no fix was within 80 m of exactly one running group and over 150 m from every other.
  - **confirmed**: it ran, and the deciding fix fits the start's own group.
  - A start the geometry rejects is not a start.
- **Policies** for which starts open a sequencing trip (`undecided.py`, `opens()`):
  - **all**: every start. Ticket 18, rules B and C.
  - **alt**: every start except an undecided one. The ticket's alternative, rule C.
  - **live-alt**: rule B has no geometry, so a start is undecided when it is made if a running rival's route crosses its first stop. Such a start does not open a trip. On the imported year that is every Lacivert start and nothing else.
  - **confirmed**: only a confirmed start opens one. Since no start is confirmed on the imported year, this is rule C with no sequencing at all. Measured for comparison, not proposed by the ticket.
- **Data variants**, all over service days 2025-09-25..2026-09-13:
  - **t18**: ticket 18's extract read as rows, with any row inside the polygon counting as garage (ticket 18's code).
  - **t18+dwell**: the same, with the 2-min garage stay.
  - **t18 merged**: the same rows merged to one observation per fix.
  - **union**: ticket 08's union read as rows.
  - **import**: the union merged to one observation per fix, with the 2-min stay. This is what ticket 08's import derives trips from.
- **One observation per fix** (ticket 08): consecutive rows of a vehicle in the same listing are one fix when their `fix_ts` is equal, or, for rows without one, including every backup row, when their lat/lng strings are equal. Listings are inferred from rows first, with the 330 s split, so a merge never crosses a listing boundary.
- **Tracked departure**: a departure that ticket 01's order-preserving alignment gave a start. **Invented trip**: a start the alignment could give no departure.

## 1. The baseline, and what ticket 08's union changes

**Ticket 18's numbers reproduce.** Running ticket 18's `starts.py` on its own extract gives its `out/starts.txt` line for line, bar the two lines naming the extract path (`out/t18_repro.txt`). Rule C: 5,898 starts, 1 unmatched, 5,897 of 10,061 tracked. Rule B: 5,902, 5, 5,897.

**Ticket 18's extract did not cover ticket 08's union** (`out/union.txt`):

- The two tables today hold exactly ticket 18's 940,700 rows for this window. 0 ids moved between them and 0 rows differ in plate, time or position.
- The backup spans 2025-09-25 14:01 .. 2026-01-17 23:33. It shares 453,606 ids with the tables, 0 of which differ, and adds **57,483 rows** the tables no longer hold: 519 in September, 4,042 in October, 21,572 in November, 22,332 in December and 9,018 in January. No table row in its span is missing from it.
- Ticket 18 also read rows, not one observation per fix. Its own caveats say so.

The ladder (`out/undecided.txt` §1), starts / invented / tracked of 10,061:

| variant | reads | listings | rule B (live) | rule C (nightly) | C: never ran / undecided / confirmed |
|---|---|---|---|---|---|
| t18 | 940,700 rows | 4,230 | 5,902 / 5 / 5,897 | 5,898 / 1 / 5,897 | 5,362 / 536 / 0 |
| t18+dwell | 940,700 rows | 4,230 | 5,902 / 5 / 5,897 | 5,898 / 1 / 5,897 | 5,362 / 536 / 0 |
| t18 merged | 673,809 obs | 4,230 | 5,902 / 5 / 5,897 | 5,897 / 0 / 5,897 | 5,363 / 534 / 0 |
| union | 998,183 rows | 4,016 | 6,387 / 1 / 6,386 | 6,387 / 0 / 6,387 | 5,832 / 555 / 0 |
| **import** | **691,586 obs** | **4,016** | **6,387 / 1 / 6,386** | **6,387 / 0 / 6,387** | **5,832 / 555 / 0** |

- **The 2-min garage stay changes nothing.** Ticket 18's extract has 1,762 stays of at least 2 min and 276 shorter runs inside the polygon. The union has 1,890 and 325.
- **The backup alone** (t18 merged → import) tracks **490 more departures and loses none**: 12 in September, 108 in October, 156 in November, 139 in December and 75 in January. By line: Sarı-Kırmızı 313, Gri Sabah 64, Mor 47, Gri Akşam 32, Lacivert 21 and Kahverengi 13. The union has 214 fewer listings: backup rows fill gaps where the 330 s split cut a listing on ticket 18's extract. 1 day with a timetable and no row gains rows.
- **The merge alone** (t18 → t18 merged) changes 3 departures on two days:
  - 2025-11-21: the 18:00:08 `doguYurtlar` pass by 06 DF 8064 is rejected ("the fixes after it fit SK"). Brown 18:20 is now tracked by the same bus at 18:24:24, and blue 18:00 is no longer claimed.
  - 2025-11-05: 06 DN 6789's 17:57:00 pass is no longer a start, so blue 18:00 goes to 06 GE 5351's 18:03:55 start.
  - That 18:03:55 start was ticket 18's 1 invented trip. It was a real Lacivert start pushed off its departure by a false one.
- **Why the merge matters: the geometry scan was cut at a repeated row.** `starts.trajectory_fit` stops at the first later fix within 200 m of the first stop, so that it never reads the vehicle's next trip. A leave-event's fix is over 150 m out. When it is 150–200 m out and upstream serves it again, the next row is that same fix, still within 200 m, and the scan ends after 1 fix, undecided.

  | variant | leave-events with a rival | scan stopped at the next row | of which the same fix served again |
  |---|---|---|---|
  | t18 | 6,177 | 513 | 497 |
  | t18 merged | 6,177 | 17 | 1 |
  | union | 6,268 | 528 | 512 |
  | import | 6,268 | 17 | 1 |

  On ticket 18's extract, 41 of the 536 undecided starts came back without the scan separating them from anything: their scans were cut this way (§2, t18). On the import no undecided start is.

## 2. Q1: how many starts are geometrically undecided

`out/undecided.txt` §2 (import), rule C:

| group | first stop | starts | never ran | undecided | confirmed |
|---|---|---|---|---|---|
| Sarı-Kırmızı | `a2Metro` | 3,845 | 3,845 | 0 | 0 |
| gray | `a2Metro` | 570 | 570 | 0 | 0 |
| Kahverengi | `a1Kapisi` | 636 | 636 | 0 | 0 |
| Mor | `a1Kapisi` | 781 | 781 | 0 | 0 |
| Lacivert | `doguYurtlar` | 555 | 0 | 555 | 0 |
| **all** | | **6,387** | **5,832** | **555** | **0** |

- **Never ran, 5,832.** No group that does not start at `a2Metro` passes it: brown, blue and purple stay 1,229 m or more away (`out/routes.txt` §1). Gray crosses `a1Kapisi`, but gray never runs on a day Kahverengi or Mor does, which ticket 18 found and the import repeats: every never-ran start at `a1Kapisi` had no crossing group running.
- **Undecided, 555, all Lacivert, all in the default schedule.** Mor and Sarı-Kırmızı ran on the day of every one, and gray on none.
- **Why none is confirmed.** Lacivert's path lies on Mor's everywhere: 0 m off at every 10 m sample. Mor strays 895 m from Lacivert, but only on its own stretches to and from `a1Kapisi` (`out/routes.txt` §2). No fix on a Lacivert trip is ever over 150 m from Mor, so on a Mor day the geometry cannot confirm a Lacivert start. It can only reject one that turns off toward `a2Metro` or `a1Kapisi`.

How the 555 scans ended, and what they saw:

| scan ended | starts | minutes scanned, p50 / max |
|---|---|---|
| back within 200 m of `doguYurtlar` | 547 | 20.5 / 39.6 |
| listing ended | 8 | 11.9 / 16.2 |

- 553 of the 555 had a fix within 80 m of Lacivert and over 150 m from Sarı-Kırmızı: the scan did separate them from Sarı-Kırmızı, just never from Mor. The other 2 lost their listing before the scan separated them from anything.
- **547 are separated and back at `doguYurtlar` inside 40 min. That is the Lacivert shape.** A Sarı-Kırmızı bus parts from Lacivert after `mimarlik`, and ticket 18 found its first exclusive point at `boteInbound`. A Mor bus turns for `kkmKavsak` and `a1Kapisi` after `insaatInbound` and does not come back to `doguYurtlar` (`data/lines.json`).
- 28 of the 555 show some sign worth a look (§4). None of them looks like a wrong start:
  - 19 are Lacivert 19:30 or 20:00 trips whose bus later has a leave-event at `a1Kapisi`, 27–59 min after the start. Each first came back to `doguYurtlar` 18–26 min after its start, so the Lacivert trip was over.
  - 8 lost their listing mid-loop, 6 of them after the scan had separated them from Sarı-Kırmızı. All 8 match a blue departure.
  - 1 has only an off color: 2025-12-23 20:00:53 by 06 DF 8064, tagged Kahverengi since 19:58:24. The scan separated it from Sarı-Kırmızı, it was back 24.7 min later, and it matches blue 20:00. The brown route never comes within 544 m of `doguYurtlar`. The start is right and the color is wrong.
- **Ticket 18's extract** gives 536 undecided, also all Lacivert. 41 of them came back without being separated from anything, because their scan was cut at the repeated row (§1).

## 3. Q2: what an undecided start's open trip suppresses

A leave-event is **suppressed** when it is inside a departure window but its vehicle has an open trip. "Matches once freed" means that, re-decided under the policy that keeps that kind of start from opening a trip, it becomes a start that matching gives a departure.

**Rule C, import** (`out/undecided.txt` §3a):

| blocker | starts | leave-events suppressed | matches once freed |
|---|---|---|---|
| never ran | 5,832 | 87 | 1 (with no sequencing) |
| **undecided** | **555** | **0** | **0** |
| confirmed | 0 | 0 | – |

- **All 87 are Sarı-Kırmızı → Lacivert at `doguYurtlar`**: an open Sarı-Kırmızı trip meets a leave-event inside a Lacivert window. With no sequencing, the geometry rejects 86 of them on its own. They are the Sarı→Kırmızı section switch.
- **The 87th looks like a right Lacivert start**: 2026-02-25, 06 DF 8064. It started Sarı-Kırmızı at `a2Metro` at 17:41:16 and reached `doguYurtlar` at 17:47:58. It stood there until 18:00, then departed at 18:00:40 inside the blue 18:00 window. It drove the loop 150–400 m clear of Kırmızı and was back at `doguYurtlar` 19.8 min later. The Sarı-Kırmızı trip, open until its 40-min cap, refused it, and blue 18:00 went untracked.
- **Undecided starts suppress nothing.** No Kahverengi, Mor or gray open trip suppresses anything either. No leave-event is refused by the same-stop rule ("already started here on this trip").

**Rule B, import, live** (`out/undecided.txt` §3b). Live there is no geometry, so the 556 Lacivert starts are all undecided when they are made. That is the 555 plus the false one below.

| blocker | starts | leave-events suppressed | matches once freed |
|---|---|---|---|
| no rival crosses its first stop | 5,831 | 87 (Sarı-Kırmızı → Lacivert) | – |
| **a rival crosses (Lacivert)** | **556** | **1** | **1** |

- The one is **2026-06-10, 06 DN 6789**. Its listing ended at 17:10:54. It was listed again at 17:36:58, already 484 m out of `a2Metro`, so its 17:35 Sarı-Kırmızı departure produced no leave-event and no open trip. Ticket 18 found this failure 5 times a year on its extract, 2025-10-08, 2025-12-10, 2025-12-19, 2025-12-29 and 2026-06-10. The first four fall in the backup's span. The backup holds those buses' 17:35 starts (17:35:49–17:36:36), so on the import sequencing refuses all four and the failure happens once.
  - At 17:58:19 it departed `doguYurtlar` inside the blue 18:00 window, and live took it for a Lacivert start. The nightly geometry rejects it after 8.5 min: the fixes fit Sarı-Kırmızı.
  - The false Lacivert trip stays open until its 40-min cap. It refused the same bus's leave-event at `a1Kapisi` at 18:20:51, inside brown 18:20's window. Once freed, that is a Kahverengi start that matches brown 18:20.

**Ticket 18's extract**: rule C, 1 undecided start suppresses 1, the 2025-11-21 cascade. Rule B: 2, 2025-11-21 and 2026-06-10. The never-ran suppressions there are 77. With no sequencing, 7 of them become starts: 5 match a departure and 2 match nothing. 6 of the 7 had their scan cut at the repeated row, 0.2 min after the leave-event. The 7th is 2026-02-25 (§3a, t18).

## 4. Q3: the alternative against the baseline

`out/undecided.txt` §5 and the diffs after it. Starts / invented / tracked of 10,061:

| variant | rule | baseline (all) | alternative | change |
|---|---|---|---|---|
| **import** | **C, alt** | 6,387 / 0 / 6,387 | 6,387 / 0 / 6,387 | **0 leave-events decided differently** |
| **import** | **B, live-alt** | 6,387 / 1 / 6,386 | 6,388 / 1 / 6,387 | **+1 tracked: 2026-06-10 brown 18:20. Invented unchanged** |
| import | C, no sequencing (confirmed) | 6,387 / 0 / 6,387 | 6,388 / 0 / 6,388 | +1 tracked: 2026-02-25 blue 18:00 |
| t18 | C, alt | 5,898 / 1 / 5,897 | 5,899 / 1 / 5,898 | +1 tracked: 2025-11-21 brown 18:20 |
| t18 | B, live-alt | 5,902 / 5 / 5,897 | 5,904 / 5 / 5,899 | +2 tracked: 2025-11-21 and 2026-06-10 brown 18:20 |
| t18 | C, no sequencing | 5,898 / 1 / 5,897 | 5,906 / 6 / 5,900 | +8 starts, +5 invented, +3 tracked |
| t18 merged | C, alt | 5,897 / 0 / 5,897 | 5,897 / 0 / 5,897 | 0 |
| union | C, no sequencing | 6,387 / 0 / 6,387 | 6,396 / 6 / 6,390 | +9 starts, +6 invented, +3 tracked |

- **Nightly (rule C): the alternative is neutral on the import.** No undecided start holds an open trip that meets a later leave-event, so nothing changes. By the ticket's criterion it is not needed there. It does no harm either.
- **Live (rule B): it meets the criterion.** +1 departure tracked a year and 0 more invented trips. The one invented trip live, 2026-06-10's false Lacivert start, stays in both.
- **Live and nightly then differ on 1 leave-event a year on the import instead of 2.** Ticket 18 measured 6 on its extract. Today they differ on 2026-06-10's false Lacivert start and the Kahverengi start it suppresses. Under live-alt only the false start remains, and the nightly run removes it (`out/undecided.txt`, "import: C/all -> B/all" and "C/all -> B/live-alt").
- **On ticket 18's extract the alternative would have looked like a win** (+1 tracked in rule C). That gain is the 2025-11-21 cascade, which the import does not have.
- **No sequencing at all in rule C** is outside this ticket, but it falls out of the same run: +1 tracked and 0 invented on the import, and **+5 or +6 invented** on rows, where the geometry's scan is cut at repeated rows. See "Newly surfaced".

## 5. Q4: does the cascade recur?

**Rule C: no.** On the import, 0 of 555 undecided starts suppress a later start.

- On ticket 18's extract, 2025-11-21 is the only instance, and each of the two changes to the data removes it on its own:
  - read as observations, the geometry rejects the 18:00:08 pass (`t18 merged`);
  - with the backup, sequencing refuses it: 06 DF 8064's Sarı-Kırmızı trip opened at 17:35:45 (`union`).
- The Kahverengi start at 18:24:24 is a start on the import, and brown 18:20 is tracked.

**Rule B, live: once in the imported year, 2026-06-10** (§3). Ticket 18's extract adds 2025-11-21, which the backup removes. Both have the same anatomy:

1. A Sarı-Kırmızı bus is not seen departing `a2Metro` for its 17:35 departure. On 2026-06-10 it was unlisted until 484 m out. On 2025-11-21 ticket 18's extract lacked the rows; the backup holds them.
2. It passes `doguYurtlar` at about 18:00, inside the blue 18:00 window, with no open trip.
3. Live takes it as a Lacivert start, and its open trip lasts until the 40-min cap.
4. The bus runs Kırmızı back to `a2Metro` and positions to `a1Kapisi`, where its brown 18:20 leave-event is refused.

The alternative keeps step 3's false start and removes step 4's loss.

## 6. Why the rule can be "a Lacivert start", and why it is safe

- **On the imported year, three sets are the same 555 or 556 starts**:
  - the ticket's "undecided start" in rule C;
  - live-alt's "a rival crosses its first stop" in rule B;
  - "a Lacivert start".

  Lacivert is the only group whose first stop another running group crosses: gray never runs with Kahverengi or Mor. And Lacivert can never be confirmed while Mor runs.
- **The Lacivert form needs no geometry**, so live and nightly can apply the same rule. The live logger cannot know "undecided" in rule C's sense when it makes the start.
- **It is safe by the routes, not by the data.** A leave-event needs a fix within 150 m of a first stop. Lacivert's path is 1,229 m from `a2Metro` and 864 m from `a1Kapisi` (`out/routes.txt` §1), so a vehicle driving a Lacivert trip cannot produce one there. At `doguYurtlar` itself, a vehicle must come back within 150 m before it can depart again, and coming back within 200 m of its own first stop already ends its trip. Measured: 0 leave-events at `doguYurtlar` refused by a Lacivert trip, live or nightly. So an open Lacivert trip refuses a start only when the vehicle is off the Lacivert route. That can mean the start was wrong, as on 2026-06-10, or the vehicle abandoned the loop.
- **What it gives up: nothing measured.** In rule B on the import, Lacivert open trips refused exactly one leave-event in the year, the brown 18:20 above.

## Caveats

- **The truth is the timetable, not a ground-truth log.** "Tracked" means ticket 01's alignment could give the start a departure. A false start that claims a departure counts as tracked, which is why §2 checks the shape of every undecided start.
- **Listings are inferred from legacy rows**, with a 330 s split. The new logger's real listings will differ. That is also why the 40-min cap is out of scope here.
- **The backup has no `fix_ts`.** Its rows are merged to one observation per fix by identical lat/lng strings, as ticket 08 does. A vehicle standing still on the same reported position across two fixes becomes one observation. That can shorten a stay, never lengthen it, and the 2-min garage stay changed nothing anyway.
- **One vehicle-day decides the live gain.** +1 departure a year is small. The case for the rule rests as much on §6's structural argument as on the count.
- Only 12 plates appear in the year, so no count here is a per-vehicle rate.

## Newly surfaced

- **Does the nightly rule need sequencing at all?** On the import no rule-C start is geometrically confirmed, so the "confirmed" policy is rule C with no sequencing trip ever opened. It gives 6,388 / 0 / 6,388: +1 tracked, 0 invented.
  - Of the 87 leave-events nightly sequencing refuses, the geometry refuses 86 anyway. The 87th is 2026-02-25's Lacivert-shaped start after a Sarı section.
  - Live still needs sequencing: without geometry, 86 of those 87 would be false Lacivert starts.
  - This needs its own ticket. It touches the 40-min cap, and it only holds if the nightly geometry reads observations.
- **A vehicle can switch from Sarı-Kırmızı to Lacivert at `doguYurtlar`** (2026-02-25, once in the year). Live and nightly, the open Sarı-Kırmızı trip refuses the Lacivert start, so that departure is not tracked at all.
- **The general form of today's rule**: an open trip should refuse a leave-event only at a first stop its own route passes. Besides its own, Sarı-Kırmızı passes `doguYurtlar`, Mor passes `doguYurtlar`, and gray passes both others. Lacivert and Kahverengi pass none. On the imported year it gives the same starts as the Lacivert rule: Kahverengi open trips refused 0 starts, and no open trip refused one at a first stop its route does not pass. It is fog for "Not yet specified" if a line ever changes.
- **The geometry must read observations, not rows.** On rows, 497 to 512 scans a year end at the leave-event's own fix served again. Ticket 08's import and the new logger both keep one observation per fix, so v1 is fine. Anything that replays legacy rows directly, as ticket 18 did, is not.
- **Ticket 18's measured numbers are rows without the backup.** Its baseline and its "undecided but wrong" count move as §1 and §2 show. Its live-failure count moves too: sequencing fails 1 time on the import, not 5. Its 77 section switches at `doguYurtlar` are 87, and live and nightly differ on 2 leave-events, not 6. Its open question on a live line the nightly run revises counts 5 corrections a year, 2 of them claiming the 18:00 departure. On the import that is 1 correction, 2026-06-10, and it claims no departure.

## Scripts and outputs

Run in order, from `research/undecided-start-sequencing/`:

- `q.sh`: read-only `psql` against `LEGACY_DATABASE_URL` or `RESTORED_DATABASE_URL` from the repo's `.env`. The session is read-only and every query is a SELECT.
- `extract.sh` → `extract/union/{history,archive,backup}.csv`: the three sources, every row polled before 2026-09-14 06:00 local.
- `union.py` → `extract/union/rows.csv` and `out/union.txt`: ticket 08's union on the legacy id, and what it adds over ticket 18's extract.
- `extract/t18/rows.csv`: a symlink to ticket 10's extract, `research/expected-vehicle-accuracy/extract/rows.csv`, the file ticket 18 read. A fresh checkout needs ticket 10's `extract.sh` first.
- `out/t18_repro.txt`: ticket 18's `starts.py`, unchanged, run from `research/start-line-without-colors/` with `RING_EXTRACT_DIR=../undecided-start-sequencing/extract/t18`. About 4 min.
- `routes.py` → `out/routes.txt`: first stops against section paths, and how far Lacivert strays from Mor. Reads `data/` only. About 2 s.
- `load.py`: rows to per-vehicle observations the way ticket 08's import does, with ticket 14's 2-min garage stay. Imported by `undecided.py`.
- `undecided.py` → `out/undecided.txt`: the five data variants, rules B and C under each policy, the geometry census, the suppressions, and the diffs. About 7 min.

`extract/` and `__pycache__/` are gitignored.
