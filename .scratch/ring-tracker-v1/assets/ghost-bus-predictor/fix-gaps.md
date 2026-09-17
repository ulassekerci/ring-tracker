# Fix gaps in the legacy logs, and the threshold they support

Measured on 2026-09-14 for [Which ghost-bus predictor, and what accuracy is good enough?](../../issues/06-ghost-bus-predictor.md). Everything was read-only SELECTs against `ring_history`.

The numbers support dropping a passage when the gap between its two fixes is over **60 s**, measured after merging repeated rows (see below). The last stop needs its own rule.

**Trips and dates.** The analysis used 5,757 trips and 312K passages. Of 6,264 trips, it dropped 147 with a poor route fit, 72 on holidays, 30 in the unknown-schedule summer break, and 258 outside the periods below.

| period | dates | trips | service days | cadence |
|---|---|---|---|---|
| fall-early | 2025-09-29..11-02 | 820 | 33 | normal |
| fall-fast | 2025-11-03..2026-01-17 | 1,613 | 71 | "fast" (switched on 2025-11-03) |
| spring | 2026-02-16..06-19 | 2,605 | 96 | normal |
| summer | 2026-07-13..09-13 | 719 | 57 | normal |

**How it was measured.**
- **Route position:** `geom.py` and `project.py` from the `research/timetable-baseline-accuracy` branch, unchanged. The rebuilt stop positions match that branch's `geometry.txt` exactly.
- **Fixes dropped:** any more than 80 m off the route, and everything after a trip reaches its last stop.
- **Passage:** "reached" is the interpolated moment the bus passes stop − 40 m, "left" is stop + 40 m.
- **Moved:** position along the route grew by more than 50 m between the two fixes.

**The rows are not one per fix.** 27% of rows repeat the previous row's position. Using `fix_ts`, 99.8% of those repeats are the same fix served again, with its age growing up to 300 s.
- The "fast" Nov–Jan cadence is this artifact: the same fix was rewritten every 11 s.
- After merging repeated rows into one fix (timed at its first row), the gaps look alike in every period. All tables below use merged fixes.

## 1. Gap between consecutive fixes (s)

| period | between fixes | n | p50 | p90 | p95 | p99 | p99.9 | max |
|---|---|---|---|---|---|---|---|---|
| fall-early | moved | 53,292 | 21 | 31 | 31 | 32 | 111 | 360 |
| fall-early | still | 27,422 | 10 | 29 | 42 | 122 | 264 | 329 |
| fall-fast | moved | 104,364 | 21 | 31 | 31 | 32 | 69 | 312 |
| fall-fast | still | 49,950 | 10 | 24 | 30 | 46 | 83 | 296 |
| spring | moved | 162,542 | 20 | 31 | 31 | 34 | 156 | 602 |
| spring | still | 81,535 | 10 | 24 | 33 | 106 | 232 | 407 |
| summer | moved | 49,193 | 19 | 30 | 31 | 32 | 44 | 166 |
| summer | still | 18,509 | 8 | 19 | 27 | 82 | 121 | 256 |

With raw rows instead, Nov–Jan would show moved p50 6 s and still p50 11 s, which is wrong.

## 2. Gap around each passage

Gap distribution (s):

| scope | n | p50 | p90 | p95 | p99 | p99.9 | max |
|---|---|---|---|---|---|---|---|
| fall-early, all | 45,003 | 21 | 31 | 31 | 40 | 148 | 360 |
| fall-fast, all | 86,201 | 21 | 31 | 31 | 35 | 96 | 312 |
| spring, all | 138,183 | 21 | 31 | 31 | 44 | 252 | 602 |
| summer, all | 42,599 | 19 | 31 | 31 | 32 | 101 | 166 |
| spring+summer, reached, moved | 89,532 | 20 | 31 | 31 | 44 | 249 | 602 |
| spring+summer, reached, still | 1,681 | 9 | 14 | 17 | 140 | 292 | 306 |
| spring+summer, left, moved | 88,867 | 22 | 31 | 31 | 37 | 160 | 602 |
| spring+summer, left, still | 702 | 10 | 16 | 19 | 30 | 67 | 69 |

Share of passages over each threshold (spring+summer unless labelled):

| scope | >30 | >45 | >60 | >90 | >120 | >180 | >300 |
|---|---|---|---|---|---|---|---|
| reached, moved | 10.4% | 0.9% | 0.7% | 0.5% | 0.4% | 0.2% | 0.1% |
| reached, still | 2.1% | 1.8% | 1.7% | 1.6% | 1.3% | 0.5% | 0.1% |
| left, moved | 15.0% | 0.6% | 0.4% | 0.2% | 0.2% | 0.1% | 0.0% |
| left, still | 1.0% | 0.4% | 0.3% | 0% | 0% | 0% | 0% |
| intermediate stops only | 12.4% | 0.60% | 0.38% | 0.26% | 0.19% | 0.08% | 0.03% |
| last stop, reached | 29.5% | 19.1% | 16.8% | 12.8% | 10.2% | 6.1% | 0.95% |
| fall-fast, all | 12.4% | 0.6% | 0.2% | 0.1% | 0.1% | 0% | 0% |

Share of trips with at least one passage over each threshold:

| scope | trips | >30 | >45 | >60 | >90 | >120 | >180 | >300 |
|---|---|---|---|---|---|---|---|---|
| spring, any passage | 2,605 | 98.3% | 20.1% | 15.2% | 11.4% | 9.1% | 4.6% | 0.8% |
| summer, any passage | 719 | 98.1% | 4.5% | 2.2% | 1.9% | 0.4% | 0% | 0% |
| spring+summer, moved gap | 3,324 | 98.3% | 15.8% | 11.5% | 8.6% | 6.6% | 3.3% | 0.6% |
| spring+summer, still gap | 3,324 | 1.3% | 1.0% | 0.9% | 0.8% | 0.7% | 0.3% | 0% |
| spring+summer, intermediate stops only | 3,324 | 97.8% | 7.9% | 4.3% | 3.1% | 2.1% | 0.5% | 0.1% |
| fall-fast, any passage | 1,613 | 98.5% | 19.0% | 7.5% | 4.0% | 1.9% | 0.2% | 0.1% |

The "left" passage at a line's first stop can never be derived: `ring_history` trips start already past that stop.

## 3. Leaving after a long still gap

| event | n | distance p50 / p90 | time p50 / p90 | share over 60 s |
|---|---|---|---|---|
| still gap >60 s, then first moving fix | 2,432 | 131 / 202 m | 29 / 31 s | 0.2% |
| short stop, then a >60 s gap that already moved | 122 | 606 / 925 m | 98 / 182 s | 100% |
| reference: all moving fix pairs | – | 169 / 243 m | 20 / 31 s | – |

Distance and time are from the last still fix to the first fix that moved. Every period gives about the same answer.

- The tracker reports within one normal interval of starting to move.
- "Left" passages that follow a still gap over 60 s have gaps of p50 30 s, p99 34 s, with only 0.4% over 60 s.
- So a "left" time after a long dwell is trustworthy and needs no rule of its own.

## 4. Bound on interpolation error

- **Trivial bound:** the gap itself.
- **Speed bound** (27 m/s top speed, the p99.9 observed; the bus may stand still for any part of the gap), moved gaps, p50 / p90:

| gap | 45–60 s | 60–90 s | 90–120 s | 120–180 s |
|---|---|---|---|---|
| worst-case error | 27 / 37 s | 40 / 55 s | 61 / 83 s | 86 / 114 s |

- **Empirical:** passages with dense fixes (≤ 20 s apart) were re-interpolated from sparser fix pairs, 2.4M pairs in all. The error follows the dwell time hidden inside the gap, not the gap length.
  - With no dwell inside, the p99 error is 6 s for 30–60 s gaps, 10 s for 60–120 s and 22–25 s for 180–300 s.
  - With up to 30 s of dwell, p99 is 20–29 s; with 60–120 s of dwell, 50–67 s.
  - In 99.8% of pairs the error stayed within the dwell time plus 10 s.
  - "Reached" times come out late and "left" times early.
  - These pairs come from normal driving. For real silences, where the dwell is unknown, use the speed bound.

## 5. Poll time vs fix time (2026-08-03..09-13, 489 trips)

| between fixes | n | poll gap p50 / p99 / max | fix gap p50 / p99 / max | poll − fix p1 / p50 / p99 | share off by >5 / >10 / >30 s |
|---|---|---|---|---|---|
| moved | 33,327 | 19 / 31 / 166 | 19 / 32 / 154 | 0 / 0 / 0 | 0.2% / 0.1% / 0% |
| still | 12,242 | 8 / 79 / 174 | 8 / 79 / 174 | 0 / 0 / 0 | 0.3% / 0.1% / 0% |

- The shares in section 2 come out identical under both clocks.
- A position change is first seen 0 s after its fix at p99 (6 s at p99.9).
- Once repeated rows are merged, poll-time gaps don't misstate fix gaps.
- `fix_ts` does step back by exactly 5 s on repeated rows 874 times, but that disappears after merging.

## Surprises

- **One gap can swallow many stops.** There are 709 fix pairs over 60 s, and 43% of their passages sit in gaps that span two or more stops.
  - Trip `lNtbu1otf4F0OKoC4mmNk` (Sarı-Kırmızı, 2026-06-08) has back-to-back gaps of 577 s and 462 s covering 18 and 16 passages.
  - Trip `1ipRNld4StfkTB93xJl42` (2026-02-23) has one 602 s gap covering 17 passages.
  - Four Gri Ring Sabah trips each have a 171–199 s gap over the same stops, odtukentSporInbound to rektorluk (about 2.6 km).
- **What is inside gaps over 60 s:**
  - 67% have no rows at all. In 173 of these, other vehicles were logging at the time, so the tracker was silent. In 292 no other trip was listed, so poller and tracker can't be told apart.
  - 16% (spring+summer: 20%) come from the 80 m filter dropping fixes it measured as off-route. Those fixes are good: they sit p50 2 m from the path, and the filter was measuring distance inside the projection's forward search window, which leapfrogs the isBank→doguYurtlar spur and the havacilik out-and-back. See [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](../../issues/12-sari-kirmizi-geometry.md). Keeping them drops gaps over 60 s by 38%, so the costs quoted below are overstated.
  - 17% contain only repeats of the fix before the gap.
- **The last stop is different.** 16.8% of "reached last stop" passages have gaps over 60 s (Mor 205 and Lacivert 110 of 405). The fix before sits p50 112 m short of the end, apparently the bus waiting before the terminal. This, not the tracker, is most of why spring looks worse than summer.
- **One vehicle stands out.** 06 DV 5326 accounts for 55 of the 142 spring+summer trips with a gap over 60 s at an intermediate stop.

## Recommended threshold: 60 s

- **The cutoff.** While driving, fixes never arrive more than about 31–34 s apart: moving gaps are p99 31–34 s in every period, confirmed against `fix_ts`. A gap over about 45 s means at least one missed report, and one over 60 s is almost always a silence, a poller outage, or dropped off-route fixes.
- **What it costs.** At intermediate stops, 60 s drops 0.38% of passages and touches 4.3% of trips. 45 s would drop 0.60% and touch 7.9%.
- **What you keep.** Gaps up to 60 s have a worst-case error of 37 s (p90) and an empirical p99 around 20 s, unless the gap hides more than 30 s of dwell.
- **No special case for leaving after a long dwell.** Those passages behave normally.
- **The last stop needs its own rule.** The bus waits short of the terminal, so a gap threshold alone would throw away about 17% of those passages.
- **Merge repeated rows first.** Apply the threshold to merged fixes, not raw rows.
- **If precision matters more than coverage,** 45 s keeps the worst case under about 30 s.

## Files

The scripts were recovered from the measuring agent's transcript after its scratch directory was cleaned up. They expect that directory's layout (`$D`, a `venv`, `lib/`, `data/`, `out/`), so treat them as a record of the method, not something that runs as-is.

- [extract.sh](extract.sh) pulls `ring_history` with a read-only transaction, using `$LEGACY_DATABASE_URL`.
- [make_ringdata.py](make_ringdata.py) rebuilds the stop data.
- `lib/` held `geom.py` and `project.py`, copied unchanged from the `research/timetable-baseline-accuracy` branch.
- [gaps.py](gaps.py) does the main analysis (sections 1–5).
- [followup.py](followup.py) and [q4b_dwell.py](q4b_dwell.py) produce the surprises and the error split by dwell.
- [check_fix_identity.py](check_fix_identity.py) checks the repeated rows against `fix_ts`.

The per-row outputs (`passages.csv.gz`, `intervals.csv.gz`, `dwell_events.csv.gz`) and the text outputs were lost with the scratch directory. The tables above are the complete results.
