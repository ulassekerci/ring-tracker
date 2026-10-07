# Projecting fixes through out-and-backs

Measured on 2026-09-23 for [Should the projection follow a bus through an out-and-back?](../../issues/17-turnaround-projection.md).
Everything was read-only SELECTs against `ring_history`: 628,192 fixes (repeated rows merged) on 6,450 trips,
2025-09-25..2026-09-23. Stops are placed by the right-hand-side rule (section 2), with Gri Akşam's return
through `gidaGray`. Stop passages are as in the predictor rules: reached 40 m before the stop, departed 40 m
after, dropped when the fixes around the crossing are over 60 s apart.

## 1. The out-and-backs in `data/`

| out-and-back | lines | each way | how far apart the two directions are drawn |
|---|---|---|---|
| Havacılık: odtukentKavsak down to a teardrop u-turn ~150 m past the stop, and back | Sarı-Kırmızı, Lacivert, Mor, both Gri (twice each; Gri Sabah's first visit starts at teknokent) | ~630 m | 0.4–0.6 m for ~600 m |
| Doğu Yurtları: the road down from isBank, a loop round doguYurtlar, and back | Sarı-Kırmızı, Mor, both Gri | ~350 m | 0.1–0.9 m for ~150 m, then 8–32 m round the loop |
| A1 Kapısı: via rektorluk and iibf to a1Kapisi, and back | Gri Sabah, Gri Akşam | ~1.4 km | 6–7 m (two lanes) |

On the first two, a fix's position cannot tell the way out from the way back. Only the order of fixes in time can.
Lacivert starts and ends at doguYurtlar, so its two directions there are 8 km apart along the path and never compete.

## 2. Which pass a stop sits on

Most stops are drawn 2–8 m off the road line, on one side. Rule: a stop sits on the first pass after the previous
stop that has it on the right-hand side of travel; if none does, the first pass after the previous stop. A stop
drawn within 1.5 m of the road line counts as on neither side.

- It puts every Outbound/Inbound pair on opposite directions: İsa Demiray, ODTÜKENT Spor, Teknokent, Eğitim, BÖTE,
  Yüksel, İnşaat.
- **`havacilik` lands on the way back on every visit**: Sarı-Kırmızı s=3324, Lacivert 5373, Mor 7753, Gri Sabah
  3324 and 13617, Gri Akşam 3324 and 12516. `geometry.txt` had it on the way out for Sarı-Kırmızı, Lacivert and
  both Gri lines' second visit.
- The fallback fires only for stops drawn on the road line: `ydyo` (1.0–1.1 m), `garajlar` (0.1–0.5 m), `a1Kapisi`
  (0.6 m) and `egitimInbound` (0.1–0.4 m). Each has one pass after the previous stop.
- The buses agree. Of the stationary clusters (the same spot for 20 s or more) within 60 m of `havacilik`,
  **3,642 are on the way back and 437 on the way out.** 89% of the way-back ones sit right of travel (median
  2.5 m right); 30% of the way-out ones do (median 1.2 m left). That is too loose to pick a pass from one fix.

## 3. The rules replayed

All keep the position along the path (`s`) non-decreasing, and all use today's window: 50 m back to
max(400 m, 30 m/s × time since the last kept fix) ahead, 1,500 m for a trip's first fix, 3,000 m after 5 off-route
fixes in a row. A fix that matches nothing is off-route and doesn't move `s`.

| rule | picks |
|---|---|
| **R0** (today) | the nearest pass in the window, if within 80 m |
| **R1(T)** | the earliest pass within T m; else the nearest within 80 m |
| **R2(T)** | reference, needs later fixes: where R1(T) has two or more passes, the one nearest the `s` interpolated in time between the unambiguous fixes around it |
| **R3(M)** | the nearest, but passes within M m of as near go to the earliest |
| **R4(D)** | R1(15), but when the fix is at least D m from the previous fix, only passes heading within 90° of the move from that fix count |

R0's choice between two directions drawn on top of each other comes down to float rounding: in the traced trip both
came out at exactly 4.413048553258329 m.

## 4. Good fixes dropped

Good = within 80 m of the line's whole path.

| rule | all | havacilik | doguYurtlar | a1Kapisi | elsewhere |
|---|---|---|---|---|---|
| R0 | 14,793 | 5,889 | 8,187 | 8 | 709 |
| R1(15) | 929 | 53 | 205 | 1 | 670 |
| R1(25) | 889 | 52 | 205 | 1 | 631 |
| R3(5) | 937 | 52 | 207 | 8 | 670 |
| **R4(15)** | **929** | **53** | **205** | **1** | **670** |
| R2(25) | 891 | 54 | 205 | 1 | 631 |

What R1(25) still drops is not the out-and-backs: 579 fixes on 39 trips where the projection lost the bus, and 192
back at the first stop. Only 5 are single fixes in an out-and-back. R1(40) breaks the doguYurtlar loop: both sides
of it fall within 40 m, and 8,516 fixes there end up more than 50 m from the reference.

## 5. Against the reference

Passage times against R2(15): p99 / max in seconds, and trips more than 30 s off. First and last stops left out.

| stop | R1(15) | R4(15) | R4(30) |
|---|---|---|---|
| havacilik reached | 5 / 52; 3 | **0 / 10; 0** | 4 / 10; 0 |
| doguYurtlar departed | 0 / 32; 1 | 0 / 0; 0 | 0 / 0; 0 |
| a1Kapisi reached | 38 / 80; 10 | **15 / 22; 0** | 36 / 80; 9 |
| isaInbound, isBank | 0 / 0; 0 | 0 / 0; 0 | 0 / 0; 0 |

- Against R2(25), a1Kapisi reached is more than 30 s off on 174 trips for R1(25), 28 for R1(15), 25 for R3(5) and
  16 for R4(15). R2(25) is itself unreliable there, since both lanes fall within 25 m: on those 16 trips R2(15)
  agrees with R4.
- R3 jumps ahead round the doguYurtlar loop, where the far side is a few metres nearer: doguYurtlar departed is more
  than 30 s early on 69, 43 and 12 trips for M = 2, 3 and 5. R1 and R4 never are.

## 6. Waits placed on the wrong pass

The most direct check we have: a stationary cluster's pass is known from time order within the trip (before or
after the fix nearest the tip). Cells are wrong / dropped.

| cluster | R0 | R1(15) | R1(25) | R3(5) | **R4(15)** | R2(15) | R2(25) |
|---|---|---|---|---|---|---|---|
| havacilik, way out (437) | 107 / 50 | 0 / 0 | 0 / 0 | 0 / 0 | **0 / 0** | 0 / 0 | 0 / 0 |
| havacilik, way back (3,642) | 1 / 637 | 2 / 0 | 2 / 0 | 2 / 0 | **0 / 0** | 0 / 0 | 0 / 0 |
| doguYurtlar, way out (47) | 3 / 19 | 0 / 0 | 0 / 0 | 0 / 0 | **0 / 0** | 0 / 0 | 0 / 0 |
| doguYurtlar, way back (3,979) | 1 / 1,541 | 1 / 0 | 1 / 0 | 1 / 0 | **1 / 0** | 1 / 0 | 1 / 0 |
| a1Kapisi, way back (473) | 6 / 1 | 18 / 0 | 414 / 0 | 16 / 1 | **1 / 0** | 9 / 0 | 101 / 0 |

The 4 a1Kapisi clusters on the way out are right under every rule.

## 7. The derived heading

- A heading exists (the fix moved at least 15 m) on 6,209 of 7,886 ambiguous fixes at havacilik, 6,572 of 6,673 at
  doguYurtlar and 109 of 121 at a1Kapisi.
- It changes R1(15)'s pick on 51, 1 and 24 of them. R2(25) agrees with every change at havacilik and doguYurtlar,
  and with 18 of 24 at a1Kapisi. The 6 it disagrees with sit at the a1Kapisi tip, where R2(25) put 101 of the 473
  way-back waits on the wrong pass. 8 more changes sit at the end of the path, back at the first stop, and move `s`
  about 70 m forward; no stop passage is timed there.
- It never removed every pass. 28 of the 84 changes fall inside a stationary cluster; none made a placement worse.
- With D = 30 m it loses most of the a1Kapisi gain.
- Measuring the move from the previous fix or from the previous kept fix gives identical results.
- **Straddles.** On 20 of 3,820 Sarı-Kırmızı havacilik visits no fix lands within 60 m of the tip. The first fix
  after the u-turn lands on the way back on 1 of 20 under R1(15), 8 under R4(15) and 6 under R4(30). Of the other 12,
  the bus moved under 15 m on 3; on 9 its net move over the ~30 s gap spanning the u-turn still pointed outward. Every
  rule catches up one fix later ([out/trace_havacilik.txt](out/trace_havacilik.txt)).

## 8. What R0 got wrong in the passages it kept

The 60 s gap rule can't catch these, because the fixes around them are close in time. Against R2(25):

- havacilik reached more than 5 s early on **2,786 trips, median 52 s early**; departed on 2,369, median 87 s.
- doguYurtlar reached early on 2,108 trips (median 44 s) and departed on 2,107 (median 87 s).
- isaInbound reached early on **720 trips, median 152 s**.
- isaOutbound → isaInbound for Lacivert and Mor: R0 is 147–153 s off at p90.

## 9. Fix gaps

Intermediate stops, spring + summer. Share of passages whose surrounding fix gap is over 30 / 45 / 60 s, and share of
trips with at least one such passage.

| rule | passages >30 / >45 / >60 s | trips >45 / >60 s |
|---|---|---|
| fix-gaps.md | 12.4 / 0.60 / 0.38% | 7.9 / 4.3% |
| R0 (this replay) | 12.40 / 0.49 / 0.25% | 7.3 / 3.4% |
| **R1(15)** | **11.38 / 0.33 / 0.20%** | **5.0 / 2.4%** |
| R1(15), inside out-and-backs only | 17.19 / 0.43 / 0.22% | 1.8 / 0.7% |
| R1(15), all four periods | 11.71 / 0.31 / 0.18% | 6.1 / 2.8% |

R0 comes out below fix-gaps.md here; fix-gaps used other stop positions and an older database. R1(25) and R3 are
within 0.1 point of R1(15). R4 wasn't run through this table; it changes 84 fixes. Outside the out-and-backs every
rule gives the same share. Per period in [out/gap_tables.txt](out/gap_tables.txt).

## 10. Stop-to-stop times and route fit

Reached to reached, p50 / p90 in seconds. R1 and R2 give the same times on every pair.

| pair | line | R0 | R1 |
|---|---|---|---|
| isaOutbound → isaInbound | Sarı-Kırmızı | 162 / 199 | 167 / 209 |
| | Lacivert | 167 / 199 | 175 / 210 |
| | Mor | 167 / 203 | 182 / 214 |
| doguYurtlar → isBank | Sarı-Kırmızı | 99 / 146 | 85 / 113 |
| | Mor | 113 / 160 | 93 / 121 |
| | Gri Sabah | 96 / 143 | 84 / 105 |
| | Gri Akşam | 106 / 148 | 92 / 110 |

Pairs that span a whole out-and-back (ziraat → isBank, for example) move by 1 s at most. All pairs are in
[out/segment_times.txt](out/segment_times.txt).

**Route fit** (`project.py`'s checks: last `s` at least 0.9 of the path, at most 10% of fixes dropped): 57 trips fail
under R0 and pass under R1 (Mor 34, Sarı-Kırmızı 11, Gri Sabah 6, Lacivert 4, Gri Akşam 2), and none go the other
way. Poor fits fall from 164 to 107.

## 11. Long gaps

3,808 fixes arrive more than 120 s after the last kept fix. 21 have two or more passes within 15 m. The earliest pass
is more than 300 m from the pass a steady speed would predict on only 4 fixes, all at havacilik after the bus had
stood still, and R2 agrees with the earliest pass on all 4. Sarı-Kırmızı drives makine..mimarlik twice, ~5 km apart
along the path; both passes were in the window on 2 fixes, and the earliest was right both times.

## 12. A bus behind `s`

Measured on 2026-10-07 on the record to 2026-10-01: 656,175 fixes on 6,749 trips, 655,198 kept by R4(15).

The window opens 50 m behind `s`, and `s` never goes back. A fix counts as behind when it is on the route (a pass
within 15 m somewhere on the path) and every pass within 80 m is more than 50 m behind `s`, so the rule can only
drop it. Trips already back within 200 m of the path's end are left out.

- **280 fixes are behind**, in 39 runs on 37 trips.
- **18 runs are short**: under 5 fixes and under 60 s, 34 fixes in all.
- **21 runs on 20 trips are longer.** 5 are on poor-fit trips. The other 16 are on 15 trips: `s` moved on again in
  15 runs, 83–649 s after the run began, and never in one (Gri Akşam, 2026-07-04, where the record ends in the run).
- **On 4 of those 15 trips, all Mor, `s` was ahead by mistake.** On 2026-04-01 and 2026-04-08 a fix on a detour sat
  within 15 m of a later stretch and moved `s` about 3 km ahead; 12 stops read as passed until `s` moved on 11 min later. On
  2026-03-18 and 2026-06-04 the bus drove Mor's loop in another order; 3 and 5 stops read as passed, for 4 and 7 min.
- **On the rest the bus re-drove a road from earlier in the route and came back to where `s` waited.** On
  2025-11-05 Mor's 23:10 was at 9,807 m of 11,455 at 23:36:59, the fixes then sat 6.8–7.9 km behind, and `s` moved
  on 243 s later. Following the bus back would have put 19 passed stops ahead of it again.
- **Five trips were read fix by fix**, at the end of [out/behind.txt](out/behind.txt). The others were sorted by
  where the run sits and how far behind it is, so the split between the last two bullets is approximate.

## 13. Not measured

- **Which pass the bus was really on.** Nothing records it. R2 and the waits are proxies.
- **Upstream's `dir`.** The legacy logs don't have it.
- **Lacivert's doguYurtlar passages.** Its `ring_history` trips start 110–320 m past that stop. The legacy import's
  union with the 2026-01-18 backup restores the approach.
- **The geometry ticket's exact figures.** Its 14,742 dropped good fixes came from `project.py`'s line choice on the
  log to 2026-09-13; this replay's R0 on the same trips drops 14,457. The database has changed since.

## Files

Scripts need `TP_DATA` pointing at a scratch directory with `history.csv` from [extract.sh](extract.sh). The replay
writes `replay.pkl` and `passages.pkl` there. Treat them as a record of the method.

- [turnlib.py](turnlib.py): paths, stop placement, the rules, stop passages
- [replay_all.py](replay_all.py), [passages_all.py](passages_all.py): replay R0, R1 and R2, derive passages
- [dropped.py](dropped.py) → [out/dropped.txt](out/dropped.txt): section 4
- [ambiguous.py](ambiguous.py) → [out/ambiguous.txt](out/ambiguous.txt): ambiguous fixes, R1(40)
- [passage_times.py](passage_times.py) → [out/passage_times.txt](out/passage_times.txt): section 8
- [dwell.py](dwell.py) → [out/dwell.txt](out/dwell.txt): sections 2 and 6
- [gap_tables.py](gap_tables.py) → [out/gap_tables.txt](out/gap_tables.txt): section 9
- [segment_times.py](segment_times.py) → [out/segment_times.txt](out/segment_times.txt): section 10
- [long_gaps.py](long_gaps.py) → [out/long_gaps.txt](out/long_gaps.txt): section 11
- [behind.py](behind.py) → [out/behind.txt](out/behind.txt): section 12
- [traces.py](traces.py) → [out/trace_havacilik.txt](out/trace_havacilik.txt), [out/trace_doguyurtlar.txt](out/trace_doguyurtlar.txt)
- [r3_replay.py](r3_replay.py), [r3_report.py](r3_report.py) → [out/r3.txt](out/r3.txt): R3, sections 5 and 6
- [r4_replay.py](r4_replay.py), [r4_report.py](r4_report.py) → [out/r4.txt](out/r4.txt): R4, sections 5–7
