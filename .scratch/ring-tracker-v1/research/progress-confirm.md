# Should step 5 confirm by progress along the line's own route, and can that replace step 4?

Ticket: `issues/24-live-start-declined.md`. Today step 5 confirms at 60% of the group's farthest-stop distance, straight-line, within 25 min. This note measures a check on progress along the line's own route instead: ticket 17's along-route `s` passes the line's Nth stop. It also asks whether that check can do step 4's job at `doguYurtlar`, so that step 4 can go.

Data sources:

- Ticket 08's import, as in `research/live-start-declined`. It covers the legacy tables and the 2026-01-18 backup, one observation per fix, with listings split at 330 s and a 2-min garage stay.
  - It is read from ticket 19's extract through a symlink (`extract/union/`). No database was opened.
- Service days 2025-09-25..2026-09-13. 10,061 departures.
- `data/lines.json`, `data/stops.json`, `data/schedule.json`, `data/semesters.json` and the campus and garage polygons, read through ticket 17's, 18's and 19's code. No web source.
- The projection is ticket 17's `turnlib.py`, copied unchanged.

Scripts and saved outputs are in `research/progress-confirm/`, and paths below are relative to it.

- `§n` means section n of `out/progress.txt`.
- `dogu §n` means `out/dogu.txt`.
- `geometry §n` means `out/geometry.txt`.

**Status (handoff).** All 7 items are measured. **Recommended: every line's 3rd stop (uniform N = 3), plus a Lacivert-only take-back before `teknokent`.** With it, live and both nightly runs give the same numbers: **6,393 starts / 1 invented / 6,392 tracked**. Today it is 6,388 / 1 / 6,387. **Step 4 can go.** The 1 invented start is a real second bus on one departure.

## Answers in brief

- **Baseline reproduces** (§0, asserted).
  - Live: 6,388 / 1 / 6,387, with 28 step-5 failures.
  - Nightly: 6,387 / 0 / 6,387.
  - Adding Q3 to the 60% check changes no start. It only makes failures known sooner.
- **1. Uniform N = 3 without step 4: 6,394 / 2 / 6,392.** It does not keep out 2026-06-10: `s` passes `kkm` at 1.9 min (§1). Adding the Lacivert take-back gives 6,393 / 1 / 6,392 with or without step 4. Step 4 then has nothing left to do.
  - **2026-06-10 17:58:19, 06 DN 6789 is taken back 9.1 min after its leave-event.** Its `s` stalls at 3,406, just before the fork where Kırmızı leaves Lacivert (s 3,420). It never reaches `teknokent` (s 3,748) (dogu §1–2).
  - **The 87 section-switch leave-events:** the take-back fires on 86. The 87th is 2026-02-25 18:00:40, 06 DF 8064, which drove Lacivert's path to `teknokent` (dogu §3). Under the recommended rule, sequencing refuses all 87, so none of them becomes a start.
  - **Off-route fixes stall `s`; they don't move it** (dogu §2). The stall lasts only until the vehicle touches Lacivert's path again further on.
    - After that, 1,498 of 3,852 Sarı-Kırmızı-colored and 481 of 487 gray-colored `doguYurtlar` leave-events reach `teknokent` within 25 min.
    - So a target far out (`teknokent` alone) is not enough. The dropped fixes have to fail the check.
  - **The remaining invented start is a real Lacivert loop** by a second vehicle on 2026-06-01 18:00. Both vehicles drove it. The one-to-one alignment gives the departure to the earlier one (§1).
- **2. N = 3 against 60%: 7 gained, 1 lost, in every mode** (§2, every case in `out/changes.txt`).
  - Gained: 7 real trips that lost their listing before 60%. 5 are Sarı-Kırmızı or gray, 2 are Lacivert.
  - Lost: 1 Mor start, 2026-04-02 20:29:05. It drove off campus, up to 1.7 km from Mor's path, so it was a false start that 60% let through.
- **3. N = 3 with the take-back: 23 live failures, all known by 9.1 min** (§3).
  - 11 enter the garage, 2 come back within 200 m, 9 lose their listing, and 1 is taken back (2026-06-10).
  - Today's 60% without Q3: 28 failures, known p50 7.0 / p90 25.0 / max 25.0 min.
- **4. N = 3 confirms p50 1.6 / p90 2.4 / max 12.5 min after the leave-event.** Today's 60%: 3.9 / 5.1 / 15.3 (§4). Lacivert gains the most: 1.5 min against 5.4.
- **5. N = 3 loses no real trip to gaps, dropped fixes or the projection** (§5).
  - 0 of 6,384 real starts have a dropped fix before their confirm.
  - Seeding the projection with the fix before the leave-event saves 2 real starts that come after a gap.
  - It confirms 7 of the 11 lost-listing trips. The other 4 lost their listing before stop 3.
- **6. The garage hole does not close by itself for Sarı-Kırmızı and gray** (§6).
  - Without the explicit garage rule, N = 3 confirms 2 Sarı-Kırmızı garage runs, at 12.6 and 17.1 min. A parked fix snaps onto the path's return pass beside the garage.
  - Keep the garage rule.
  - Kahverengi's straight-line hole (live-start-declined) does close. The garage is at least 822 m from its path.
- **7. Step 4 can go.** The trigger is 3 dropped fixes in a row, before `s` reaches `teknokent` (dogu §3).
  - On 2026-06-10 it fires at 9.1 min.
  - On 86 of the 87 plus 2026-06-10 it fires at p50 9.6 / p90 11.0 / max 12.9 min.
  - It costs 0 of 555 real Lacivert starts.
- **Rule C (the first stop past the fork) does not generalise** (geometry §4, section C below).
  - "The first stop not on any other line's path" is stop 13 for Sarı-Kırmızı, 20 for Gri Sabah, 11 for Kahverengi, 4 for Mor and 20 for Lacivert. Gri Akşam has none.
  - That collapses to a far N, where rule B already loses real trips.
  - Only Lacivert against Kırmızı has a usable fork. There it works best as the take-back above, not as the confirm point.

## Definitions used

- **Progress, `s`.** The metres along the line's own path from its first stop. Sarı-Kırmızı's path is Sarı then Kırmızı. It comes from ticket 17's projection: R4(15), heading variant B, D = 15 m.
  - `s` never goes back.
  - A fix beyond 80 m from every pass of the path inside the window is **dropped** (off-route). It doesn't move `s`.
  - The window runs from 50 m behind to max(400 m, 30 m/s × time since the last kept fix) ahead.
- **Seeded.** The projection starts at the fix before the leave-event, which is within 150 m of the first stop. This is new here.
  - Without the seed, the leave-event fix is the projection's first fix and gets ticket 17's 1,500 m window. A leave-event fix after a gap can be farther out than that, and is dropped.
- **Nth stop (rule A).** The check confirms at the first fix with `s` at or past the line's Nth stop, counting the first stop as 1.
  - N = 3 is `boteOutbound` (s 987) for Sarı-Kırmızı and gray, `rektorluk` (s 1,268) for Kahverengi and Mor, and `kkm` (s 740) for Lacivert.
- **f (rule B).** The target is f × the line's path length.
- **Before the confirm, the check fails at the first of:**
  - garage entry (the first fix of a stay of at least 2 min, ticket 14);
  - back within 200 m (Q3: a later fix within 150 m, or within 200 m after being over 200 m out);
  - the listing closing;
  - 25 min after the leave-event.
- **Take-back (Lacivert only).** After the confirm and before `s` reaches `teknokent` (s 3,748), 3 dropped fixes in a row take the start back.
  - Garage entry, arrival, the listing closing or 25 min before `teknokent` keep the start.
  - `teknokent` is Lacivert's first stop past the fork where Kırmızı leaves its path (s 3,420–3,490).
- **Live, nightly with step 4, nightly without step 4.** The same as in `research/live-start-declined`, with step 5 swapped for the rule under test.
  - Live: steps 1–3 publish "departed" at the leave-event. The sequencing trip opens there, except for Lacivert. A failure or take-back closes the trip when it becomes known.
  - With step 4: ticket 19's C/alt. Without step 4: ticket 19's B/live-alt.
- **Tracked / invented.** Ticket 01's one-to-one alignment: departures that get a start, and starts that get no departure.
- **Real trip.** A start that nightly C/alt tracks today (6,387), or one of live-start-declined's 11 lost-listing real trips.
- **Percentiles.** p50 and p90 are nearest-rank, as in the earlier notes.

## 0. Baseline

All of these are asserted before anything else runs:

- Ticket 19: B/live-alt 6,388 / 1 / 6,387 and C/alt 6,387 / 0 / 6,387.
- The 60% rule run through this code:
  - Nightly equals C/alt and B/live-alt start for start.
  - Live publishes 6,416 starts, with 28 failures.
  - Live gives the same outcomes as live-start-declined's model.
- 60% with Q3 splits its 28 failures as 11 garage, 2 back within 200 m and 15 listing closes.

## 1. Starts, invented and tracked of 10,061

Totals (§1):

| rule | live | fails | nightly, step 4 | nightly, no step 4 |
|---|---|---:|---|---|
| 60% (today) | 6,388 / 1 / 6,387 | 28 | 6,387 / 0 / 6,387 | 6,388 / 1 / 6,387 |
| 60% + Q3 | 6,388 / 1 / 6,387 | 28 | 6,387 / 0 / 6,387 | 6,388 / 1 / 6,387 |
| N = 2 | 6,400 / 2 / 6,398 | 16 | 6,399 / 1 / 6,398 | 6,400 / 2 / 6,398 |
| **N = 3** | 6,394 / 2 / 6,392 | 22 | 6,393 / 1 / 6,392 | 6,394 / 2 / 6,392 |
| N = 4 | 6,394 / 2 / 6,392 | 22 | 6,393 / 1 / 6,392 | 6,394 / 2 / 6,392 |
| N = 5 | 6,384 / 2 / 6,382 | 32 | 6,384 / 1 / 6,383 | 6,385 / 2 / 6,383 |
| N = 3, unseeded | 6,392 / 2 / 6,390 | 24 | 6,391 / 1 / 6,390 | 6,392 / 2 / 6,390 |
| f = 0.2 | 6,381 / 2 / 6,379 | 35 | 6,381 / 1 / 6,380 | 6,382 / 2 / 6,380 |
| **N = 3 + Lacivert take-back (k = 3)** | **6,393 / 1 / 6,392** | 23 | **6,393 / 1 / 6,392** | **6,393 / 1 / 6,392** |
| N = 3, Lacivert N = 10 | 6,389 / 0 / 6,389 | 27 | 6,389 / 0 / 6,389 | 6,389 / 0 / 6,389 |
| N = 3, Lacivert N = 10, fail at 3 dropped | 6,389 / 0 / 6,389 | 27 | 6,389 / 0 / 6,389 | 6,389 / 0 / 6,389 |
| N = 3, take-back on every line to arrival | 6,368 / 1 / 6,367 | 49 | 6,368 / 1 / 6,367 | 6,368 / 1 / 6,367 |

- The take-back with k = 2 or k = 5 gives the same totals as k = 3.
- Lacivert at stops 5, 7, 9 and 11: 6,393 / 2 / 6,391, 6,392 / 1 / 6,391, 6,390 / 1 / 6,389 and 6,388 / 0 / 6,388, live.
  - Only a target at `teknokent` or later keeps out 2026-06-10 without a trigger.
- f ≥ 0.3 loses 30 to 441 real trips (§5). Its targets sit kilometres out, some past `ydyo` or `a1Kapisi`.

Per line, starts / invented / tracked. Live and nightly without step 4 are identical except where noted (§1):

| line (departures) | 60% (today) | N = 3 + Lacivert take-back | N = 3, Lacivert N = 10 |
|---|---|---|---|
| Sarı-Kırmızı (5,404) | 3,845 / 0 / 3,845 | 3,848 / 0 / 3,848 | 3,848 / 0 / 3,848 |
| Gri Sabah (884) | 386 / 0 / 386 | 386 / 0 / 386 | 386 / 0 / 386 |
| Gri Akşam (405) | 184 / 0 / 184 | 186 / 0 / 186 | 186 / 0 / 186 |
| Kahverengi (996) | 636 / 0 / 636 | 636 / 0 / 636 | 636 / 0 / 636 |
| Mor (1,542) | 781 / 0 / 781 | 780 / 0 / 780 | 780 / 0 / 780 |
| Lacivert (830) | 556 / 1 / 555 (with step 4: 555 / 0 / 555) | 557 / 1 / 556 | 553 / 0 / 553 |

Invented starts (§1):

- **2026-06-10 17:58:19, 06 DN 6789, Lacivert** (today's one). Upstream colors it Sarı-Kırmızı. It drove Lacivert's path to the Kırmızı fork, then left it.
  - 60% confirms it at 5.2 min, and N = 3 at 1.9 min (`kkm`). Step 4 rejects it nightly.
  - The take-back removes it at 18:07:26, 9.1 min after the leave-event. Lacivert N = 10 fails it at 25 min, or at 9.1 min with the 3-dropped-fix rule.
- **2026-06-01 18:07:56, 06 DF 8064, Lacivert** (every N ≤ 5 rule, with or without step 4).
  - It drove a full Lacivert loop on the path: `s` 8,050 of 8,202 at 18:26:26, back at `doguYurtlar`. It then took the 18:30.
  - 06 DN 6789 had left `doguYurtlar` for the same 18:00 at 17:57:17. 60% missed that start because its listing closed at 9.4 min, before 860 m. N = 3 confirms it at 1.7 min (`kkm`).
  - Both are real. The alignment gives 18:00 to the earlier one, so the later one counts as invented. Today, 60% had given 18:00 to 06 DF 8064.

## 2. Starts gained and lost against 60%

Counted by start, in the same mode (§2). Every case is in `out/changes.txt` with its date, time, plate, line, departure and why.

| rule | live | nightly, step 4 | nightly, no step 4 |
|---|---|---|---|
| N = 2 | +13 −1 | +13 −1 | +13 −1 |
| N = 3 | +7 −1 | +7 −1 | +7 −1 |
| N = 3 + Lacivert take-back | +7 −2 | +7 −1 | +7 −2 |
| N = 3, Lacivert N = 10 | +5 −4 | +5 −3 | +5 −4 |
| N = 3, take-back on every line | +8 −28 | +8 −27 | +8 −28 |

N = 3 gains 7. All are real trips that lost their listing before 60%.

| date | leave-event | plate | departure | 60% | N = 3 |
|---|---|---|---|---|---|
| 2025-11-27 | 11:01:03 | 06 DV 5326 | Sarı-Kırmızı 11:00 | listing closes at 7.0 min, 1,182 m | 1.2 min |
| 2026-01-09 | 11:44:00 | 06 DF 8063 | Sarı-Kırmızı 11:40 | listing closes at 0.7 min, 1,324 m | 0.0 min |
| 2026-01-09 | 13:02:30 | 06 DF 8063 | Sarı-Kırmızı 13:00 | listing closes at 2.8 min, 1,346 m | 0.0 min |
| 2026-01-17 | 23:31:08 | 06 DN 6789 | Gri Akşam 23:30 | listing closes at 1.9 min, 1,284 m | 1.1 min |
| 2026-02-08 | 20:33:36 | 06 DF 8063 | Gri Akşam 20:30 | listing closes at 0.9 min, 1,181 m | 0.0 min |
| 2026-04-03 | 18:02:01 | 06 DV 5326 | Lacivert 18:00 | listing closes at 2.9 min, 689 m | 1.2 min |
| 2026-06-01 | 17:57:17 | 06 DN 6789 | Lacivert 18:00 | listing closes at 9.4 min, 808 m | 1.7 min |

- A confirm at 0.0 min means the leave-event fix is already past stop 3. These come after a gap.
- **N = 3 loses 1: 2026-04-02 20:29:05, 06 DF 8063, Mor 20:30.**
  - It left `a1Kapisi` eastward, off campus, up to 1,741 m from Mor's path. It parked about 940 m from the path. Its listing closed at 20:34:44, and it was next seen at `a1Kapisi` at 22:08.
  - Every fix was dropped (s 0). 60% confirmed it at 2.8 min on straight-line distance alone. Nightly counts it as tracked today.
- The take-back's extra loss is 2026-06-10, the invented start.
- **Lacivert N = 10 loses 2 real Lacivert trips.** Their listings closed at stop 7, at 10.5 and 11.0 min: 2025-12-18 18:02:02 and 2026-06-16 19:01:16. It also doesn't gain the 2 Lacivert trips above.

## 3. Live failures: what ends the check, and when it is known

Counts, then minutes from the leave-event to when the failure is known, p50 / p90 / max (§3):

| rule | fails | garage | back | listing closes | 25 min | take-back | all |
|---|---:|---|---|---|---|---|---|
| 60% (today, no Q3) | 28 | – | 3 (150 m): 1.5 / 17.5 / 17.5 | 18: 4.4 / 15.3 / 18.4 | 7: 25.0 | – | 7.0 / 25.0 / 25.0 |
| 60% + Q3 | 28 | 11: 2.5 / 3.6 / 3.8 | 2: 1.5 / 1.5 / 1.5 | 15: 2.9 / 7.0 / 9.4 | 0 | – | 2.8 / 7.0 / 9.4 |
| N = 3 | 22 | 11: 2.5 / 3.6 / 3.8 | 2: 1.5 | 9: 4.4 / 7.0 / 7.0 | 0 | – | 3.0 / 4.7 / 7.0 |
| **N = 3 + Lacivert take-back** | 23 | 11: 2.5 / 3.6 / 3.8 | 2: 1.5 | 9: 4.4 / 7.0 / 7.0 | 0 | 1: 9.1 | 3.0 / 5.7 / 9.1 |
| N = 3, Lacivert N = 10 | 27 | 11 | 2 | 13: 4.6 / 10.5 / 11.0 | 1: 25.0 | – | 3.1 / 10.5 / 25.0 |
| same, fail at 3 dropped | 27 | 11 | 2 | 13 | 0 | 1 (before the confirm): 9.1 | 3.1 / 9.4 / 11.0 |

- By line, N = 3 + take-back: Sarı-Kırmızı 10, Gri Sabah 0, Gri Akşam 2, Kahverengi 2, Mor 8, Lacivert 1.
- The garage and back failures are the same 13 starts under 60% + Q3 and every N = 3 rule. Only the listing-close ones differ, by which trips confirm before their listing closes.
- With the take-back, one failure (2026-06-10) was confirmed first, at 1.9 min. Live showed "departed" from the leave-event either way, and the take-back ends it like any other failure.

## 4. Minutes from the leave-event to the confirm point

p50 / p90 / max (§4):

| line | 60% (today) | N = 3 | Lacivert N = 10 |
|---|---|---|---|
| Sarı-Kırmızı | 4.2 / 4.9 / 15.3 | 1.6 / 2.2 / 12.5 | – |
| Gri Sabah | 3.3 / 3.9 / 4.8 | 1.4 / 1.8 / 3.0 | – |
| Gri Akşam | 3.2 / 3.8 / 5.2 | 1.4 / 1.7 / 2.5 | – |
| Kahverengi | 2.7 / 3.4 / 4.4 | 2.3 / 3.1 / 4.3 | – |
| Mor | 2.9 / 3.5 / 4.7 | 1.9 / 2.6 / 3.6 | – |
| Lacivert | 5.4 / 6.3 / 8.0 | 1.5 / 2.2 / 3.0 | 9.3 / 11.0 / 13.2 |
| all | 3.9 / 5.1 / 15.3 | 1.6 / 2.4 / 12.5 | – |

- The take-back doesn't move the confirm. A Lacivert start stays open to take-back until `teknokent`, about the N = 10 times above.
- N = 4 is slower (p50 2.6) for the same totals as N = 3. Mor's 4th stop (`ziraat`) is 600 m past its 3rd.

## 5. Robustness: real trips lost to gaps, dropped fixes or the projection

Real trips each rule fails live that 60% confirms, and the other way (§5):

| rule | real lost | why | real gained |
|---|---:|---|---:|
| N = 2 | 1 | Mor 2026-04-02, off campus | 11 |
| **N = 3** | 1 | the same | 7 |
| N = 3, unseeded | 3 | the same, plus 2 after a gap | 7 |
| N = 5 | 5 | listing closes 4 (2 of them physically past), 25 min 1 | 1 |
| f = 0.2 | 8 | listing closes 7 (5 of them physically past), 25 min 1 | 1 |
| N = 3 + Lacivert take-back | 1 | Mor 2026-04-02 | 7 |
| N = 3, Lacivert N = 10 | 3 | Mor 2026-04-02, plus 2 Lacivert listings closed before `teknokent` | 5 |
| N = 3, take-back on every line | 27 | 26 taken back on a detour | 7 |

- **Dropped fixes before the confirm: 0 on all 6,384 real starts** (§5). Lacivert is counted to `teknokent`, the rest to stop 3.
  - Real Lacivert fixes come every p50 16 / p90 30 / max 218 s up to `teknokent` (dogu §4).
- **Gaps.** Unseeded, 2 real starts fail because their leave-event fix is dropped. It comes after a gap, farther out than the 1,500 m first-fix window:
  - Kahverengi 2026-01-06 18:23:43, 1,593 m out after 228 s;
  - Sarı-Kırmızı 2026-01-07 09:06:47, 2,366 m out after 373 s.
  - Seeding fixes both.
- **The projection doesn't lose N = 3 trips.** "Past but not credited" appears only at targets of 1.6 km or more (N ≥ 5, f). "Physically past" is a loose test (a fix within 80 m of the path up to 1 km beyond the target). On roads driven both ways it can count a fix that is really before the target.
- **The 11 lost-listing real trips:** N = 3 confirms 7, and N = 2 confirms all 11. The other 4 reached only `kolej` (stop 2) before their listing closed at 0.3–7.0 min:
  - 2025-10-05 23:32:06;
  - 2025-12-09 15:41:14;
  - 2026-01-16 15:41:01;
  - 2026-07-27 11:30:50.
- **A take-back on every line is not safe.** Until arrival or 25 min, 3 dropped fixes take back 26 real trips (`out/changes.txt`, "N=3, veto all 3").
  - By line: 11 Gri Sabah (10 of them near `isaInbound`, s ≈ 3,820), 8 Mor, 5 Sarı-Kırmızı, 1 Kahverengi, 1 Gri Akşam.
  - All are drivers leaving the path.
  - That depends on driver habits. The Lacivert take-back depends on where Kırmızı's path forks.

## 6. The garage hole without the explicit garage rule

Starts whose outcome changes when garage entry no longer fails the check, live (§6):

| rule | without the garage rule | changes |
|---|---|---|
| 60% + Q3 | 6,388 / 1 / 6,387 | 0 |
| N = 2 | 6,400 / 2 / 6,398 | 0 (it already confirms 2 garage runs before entry) |
| N = 3 | 6,396 / 2 / 6,394 | 2 garage runs confirm |
| N = 3, Lacivert N = 10 | 6,391 / 0 / 6,391 | the same 2 |

- **The 2 garage runs are Sarı-Kırmızı:**
  - 2026-06-10 11:41:02, 06 DF 8063: in the garage at 2.0 min, confirms at 12.6 min at s 12,132.
  - 2026-06-29 11:26:35, 06 FZ 9974: in the garage at 0.7 min, confirms at 17.1 min at s 12,137.
  - The bus parks, fixes come minutes apart, and the window grows 30 m/s off the path. A garage fix then snaps onto the path's return pass, which runs within 80 m of the garage at s 11,830–12,395 (geometry §3).
- **N = 2 is unsafe for Sarı-Kırmızı and gray, even with the garage rule.** Their path passes within 80 m of the garage at s 225–795, and `kolej` (s 548) is inside that stretch.
  - N = 2 confirms the same 2 garage runs at 0.4–0.5 min, before they enter.
  - N = 3 (`boteOutbound`, s 987) is the first stop past the garage's reach.
- **Kahverengi, Mor and Lacivert:** their paths never come within 588 m of the garage, so the rule never fires for them.
  - Progress closes live-start-declined's Kahverengi hole. The garage's far corner is 1,344 m from `a1Kapisi`, 23 m past the 60% point. It is also at least 822 m from Kahverengi's path, so a fix there is dropped and moves nothing.
- **Keep the explicit garage rule.**

## 7. Doing step 4's job at `doguYurtlar`

The Lacivert check alone, run on every `doguYurtlar` leave-event on a day with a timetable (5,719), as if steps 1–3 had passed (dogu §1). Colors are upstream's and only a reference.

| rule | 2026-06-10 | the 87 | real Lacivert (555) | Sarı-Kırmızı-colored (3,852) | gray-colored (487) | Mor-colored (821) |
|---|---|---:|---:|---:|---:|---:|
| 60% | confirms 5.2 min | 87 | 555 | 3,824 | 486 | 816 |
| N = 3 (`kkm`) | confirms 1.9 min | 87 | 555 | 3,848 | 487 | 813 |
| N = 9 (`mimarlik`) | confirms 6.5 min | 87 | 553 | 3,815 | 482 | 772 |
| N = 10 (`teknokent`) | fails at 25 min | 1 | 553 | 1,498 | 481 | 771 |
| N = 10, fail at 3 dropped | fails at 9.1 min | 1 | 553 | 2 | 0 | 767 |
| **N = 3 + take-back, k = 3** | **taken back at 9.1 min** | **1** | **555** | **35** | **1** | **773** |

- **Steps 1–3 keep out every `doguYurtlar` confirm that isn't Lacivert.** The table counts confirms of the check alone.
  - Under the recommended rule without step 4, not one of them becomes a start. Its starts differ from today's only by the cases in §2.
  - The leave-event is outside every Lacivert window, or sequencing refuses it because the vehicle's Sarı-Kırmızı or Mor trip is still open.
  - What the check has to do is catch the 1 start a year that sequencing lets through: 2026-06-10.
- **Mor can't be told apart from Lacivert by progress.** Mor's path runs on Lacivert's from `doguYurtlar` to s 7,545 (geometry §4). Sequencing and the timetable keep the two apart.
- **The 87th confirm is 2026-02-25 18:00:40, 06 DF 8064.** It drove Lacivert's path past `teknokent` (dogu §2). Its Sarı-Kırmızı trip from 17:41:16 never arrived (live-start-declined §8).
- **The Sarı-Kırmızı-colored confirms kept by the take-back (35):**
  - 33 lost their listing before `teknokent`;
  - 2 drove Lacivert's path to `teknokent`.
  - With k = 4–5, 14–56 gray-colored runs jump past `teknokent` before the trigger fires. So k must be at most 3.

When the trigger fires, and what it costs (dogu §3):

| trigger | 2026-06-10 | the 87 + 2026-06-10: fires on, minutes | real Lacivert lost |
|---|---|---|---:|
| take-back, k = 2 | 8.7 min | 87 of 88: 9.2 / 10.7 / 12.7 | 0 of 555 |
| **take-back, k = 3** | **9.1 min** | **87 of 88: 9.6 / 11.0 / 12.9** | **0 of 555** |
| take-back, k = 5 | 10.0 min | 87 of 88: 10.3 / 11.8 / 13.9 | 0 of 555 |
| N = 10, fail at 3 dropped | 9.1 min (never confirmed) | 87 of 88: 9.6 / 11.0 / 12.9 | 2 of 555 (listing closes before `teknokent`) |

- **Step 4's geometry answers 2026-06-10 at 8.5 min** (live-start-declined §9). The take-back answers it at 9.1 min.
- **The take-back and "N = 10, fail at 3 dropped" differ in one thing:** what happens when the evidence runs out before `teknokent`. The listing closing or 25 min keeps the start under the take-back and fails it under N = 10.
  - The take-back's way keeps 4 more real Lacivert trips a year: 2 whose listing closed at stop 7, and the 2 in §2. Nightly, that is 3 more tracked departures.
  - It lets no false start through. Its 1 invented start is the second bus of 2026-06-01.
- **Cost to riders:** 2026-06-10 shows as departed from 17:58:19 until the take-back 9.1 min later. Today live never takes it back.

## C. The first stop past a fork

Where another line's path from the same first stop leaves this line's path (over 80 m), and this line's first stop past that point (geometry §4):

| line | other line | leaves at s | first stop past it (N) |
|---|---|---:|---|
| Sarı-Kırmızı | Gri Sabah, Gri Akşam | 4,615 | `makine` (13) |
| Gri Sabah | Gri Akşam | 5,055 | `ydyo` (13) |
| Gri Sabah | Sarı-Kırmızı | 8,965 | `a1Kapisi` (20) |
| Gri Akşam | Sarı-Kırmızı | 7,865 | `a1Kapisi` (19) |
| Gri Akşam | Gri Sabah | never | – |
| Kahverengi | gray (passing `a1Kapisi`) | 2,510 | `makine` (7) |
| Kahverengi | Mor | 3,900 | `ydyo` (11) |
| Mor | Kahverengi, gray | 1,660 | `ziraat` (4) |
| Lacivert | gray (passing `doguYurtlar`) | 1,745 | `makine` (6) |
| Lacivert | Sarı-Kırmızı (passing `doguYurtlar`) | 3,490 | `teknokent` (10) |
| Lacivert | Mor (passing `doguYurtlar`) | 7,545 | `ziraat` (20) |

- **Lines that share a first stop share their first kilometres.** A fork-based target lands at stop 11–20, or nowhere, for every line but Mor.
- **Windows and sequencing already separate lines at the same first stop.** Step 5 only has to tell that the vehicle drove away along the route, and a near stop does that.
- **Only Lacivert against Kırmızı is worth using.** The one false start that gets past sequencing, 2026-06-10, is a Sarı-Kırmızı-colored bus that left Lacivert's path at that fork.
  - Against Mor there is no fork before s 7,545, near the end of the loop. Only sequencing and the timetable keep Mor out.

## Recommendation

- **Rule A, uniform N = 3:** `boteOutbound` for Sarı-Kırmızı and gray, `rektorluk` for Kahverengi and Mor, `kkm` for Lacivert.
  - Progress is ticket 17's `s`, seeded with the fix before the leave-event.
  - Within 25 min, in the same listing.
  - It fails at garage entry or back within 200 m (the Q3 fix).
  - **Keep the explicit garage rule.**
- **For Lacivert only, add the take-back.** After the confirm and before `s` reaches `teknokent`, 3 dropped fixes in a row take the start back.
  - k = 2 gives the same totals with less margin for a stray fix.
  - With k ≥ 4, gray-colored runs jump past `teknokent` first.
- **Remove step 4.**
  - Live, nightly with step 4 and nightly without it then all give 6,393 / 1 / 6,392. Today: live 6,388 / 1 / 6,387, nightly 6,387 / 0 / 6,387.
  - The 1 invented start is a real second vehicle on 2026-06-01's 18:00.
  - Every failure is known by 9.1 min.
  - The check confirms at p50 1.6 min instead of 3.9.
- **The stricter option:** confirm Lacivert at `teknokent` and fail at 3 dropped fixes. It gives 6,389 / 0 / 6,389 in all runs. It costs 3 real Lacivert departures a year, and Lacivert confirms at p50 9.3 min.
- **Don't use:**
  - N = 2: it confirms garage runs at `kolej`.
  - f: its targets sit kilometres out and lose real trips.
  - A take-back on every line: it takes back real trips on driver detours.

## Caveats

- **Listings are inferred with a 330 s split.** The new logger closes a listing about 10 s after the plate disappears, so live listings will be shorter.
  - More checks will end with "listing closes", before stop 3 or before `teknokent`.
  - The 7 gains in §2 are trips whose listing closed early. They may differ live.
  - The take-back counts fixes. Its 9.1 min assumes this year's fix spacing (p50 16 s).
- **One false start a year.** The take-back is tested on 1 real case (2026-06-10) and on 87 runs that sequencing already refuses. The 87 are the same shape: a Sarı to Kırmızı switch at `doguYurtlar`.
- **It relies on real Lacivert buses keeping to the path until `teknokent`.** All 555 did this year. A Lacivert detour there would take back a real start, as Gri Sabah's detour near `isaInbound` shows can happen on other lines.
- **"Real" is nightly C/alt's view.** It counts the off-campus Mor start of 2026-04-02 as real.
- **The upstream colors in `dogu.txt` are a reference only.** Ticket 18 found them mostly right, not always.
- **Ring schedule facts were not checked on the web.** Departures come from `data/schedule.json` and `data/semesters.json`.
- **This branch's `data/` predates main's gray stops fix (`bb59188`).** It moves only Gri Akşam's stops 24 onwards (geometry §5), and no target here.

## Scripts and outputs

- `pclib.py`: paths, stop positions and the projection. It wraps ticket 17's `turnlib.py` (copied unchanged, blob 868948e).
- `model.py`: the start rule with step 5 as a parameter, live and nightly.
  - It reuses `research/live-start-declined/base.py` and `declined.py`, and ticket 19's `decide()`.
  - With the 60% rule it asserts their numbers.
- `geometry.py` → `out/geometry.txt`: stop positions along each path, f targets, garage reach and forks.
- `progress.py` → `out/progress.txt`, `out/changes.txt` (every gained or lost start per rule and mode) and `out/failures.txt` (every live failure per rule). It takes about 3 min.
- `dogu.py` → `out/dogu.txt`: the Lacivert check at `doguYurtlar`, and the triggers.
- Run with numpy: `python3 progress.py > out/progress.txt`, and the same for the other two.
- `extract/union` is a symlink to ticket 19's extract, never written. `extract/cache.pkl` is gitignored.
