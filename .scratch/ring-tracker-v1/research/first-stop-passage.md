# What is a trip's stop passage at its first stop?

Research for [What is a trip's stop passage at its first stop?](../issues/26-first-stop-passage.md). Code and outputs are in [`first-stop-passage/`](first-stop-passage/). Each script's docstring says how to run it and what it reads, and each writes `out/<name>.txt`. [`fslib.py`](first-stop-passage/fslib.py) is shared code. The run order is `geometry.py`, `first.py`, `bracket.py`, `waits.py`, `replay.py`. The inputs are ticket 11's extract, copied unchanged from [`same-day-adjustment/`](same-day-adjustment/): the union of the 2026-01-18 backup, `ring_history` and `ring_archive`, the 6,387 tracked trips, their stop passages and ticket 06's profiles. `replay.py` reuses [`profile-tuning/`](profile-tuning/)'s `ptlib.py`, which brings [`own-vehicle-pace/`](own-vehicle-pace/)'s `trlib.py`.

Numbers are for 2026-02-08 on (3,771 trips), unless marked Sep 2025–Jan 2026 (2,616 trips).

## Answer

**The first stop's passage is a departed passage: the moment the bus gets 40 m from the stop's point.** It has no reached time. For one trip:

1. Take the vehicle's fixes within 150 m of the first stop right before the leave-event, the ones [Should a trip's start require a fix within 150 m of the first stop?](../issues/13-trip-start-near-first-stop.md) already looks at.
2. Pick the last one within **40 m** of the stop's point, straight-line, and the fix after it.
3. The departed passage is when the bus is 40 m out, linear in time between those two fixes. It is dropped when they are over 60 s apart, as at every other stop.
4. With no fix within 40 m, the trip has no first-stop passage. The trip's projection and its other passages don't change either way.

- **It is almost always there.** Bracketed within 60 s on 99.0% of trips: `a2Metro` 99.1%, `a1Kapisi` 99.1%, `doguYurtlar` 97.8%. Sep 2025–Jan 2026: 99.6%, 98.8%, 98.8%. The rest have no fix within 40 m (0.4%) or fixes over 60 s apart (0.6%).
- **Live, the nightly run and the import agree.** They run the same rule on the same fixes. On the 528 trips whose rows carry `fix_ts` (2026-08-03 on), live's fixes and the import's give the same time: p1–p99 0.0 s, 99.8% within 1 s, all within 3 s.
- **Live has it when the start commits.** The fix after the crossing is in by the leave-event on 100% of trips. Live only has to remember two fixes: the latest within 40 m and the one after it. The latest within 40 m is p50 44 s and p90 60 s before the leave-event.
- **The import reads the vehicle's rows before the trip's.** The research trips' rows start at their last fix within 150 m, and that fix is already past 40 m on 75–89% of trips per first stop. The vehicle's earlier rows hold the crossing.
- **It is about 40 s before the leave-event.** p50 38 s at `a2Metro`, 33 s at `a1Kapisi`, 43 s at `doguYurtlar`, and 21–30 s after the departure time.
- **What stays.** Profiles run from the departure time. "Departed" on the map is still the leave-event, as [How should the map show a waiting or continuing bus once its departure time has passed?](../issues/16-waiting-bus-after-departure-time.md) has it. The stored passage feeds the profile and the pace. Riders never see it.
- **Estimates get slightly better.** On test weeks, with the pace and the latest-fix anchor, tracked-bus arrival p90 changes by −0.7% up to 10 min ahead and −0.7% beyond, against the leave-event. On tuning weeks it is −0.4% and −1.3%. No line and semester status with 30 or more test-week trips gets worse by over 3%. On tuning weeks one does, Kahverengi in semester beyond 10 min (+5%), and it gains 3% on test weeks. Ghost-bus estimates are identical.
- **The pace's first step gets clean.** From the first stop to the second, a trip took 0.84–1.14 × its profile (p10–p90) under the departed passage, against 0.44–1.77 under the leave-event. On Lacivert it was −1.26 to 4.33, because the leave-event often comes after the bus has reached `isBank`.

### Why not the others

- **The leave-event is not at the stop.** It is the first fix over 150 m straight-line from the stop. That is 219 m along the route at `a2Metro`, 160 m at `a1Kapisi` and 168 m at `doguYurtlar`, and the fix itself lands p50 307 m, 224 m and 285 m along. `isBank` is reached at 294 m, so on Lacivert the leave-event comes after the second stop's reached passage on 45% of trips.
- **The stop's point is when the bus arrived, not when it departed.** Buses stand at it for minutes. Its crossing is p50 108 s before the leave-event at `a2Metro`, 74 s at `a1Kapisi` and 412 s at `doguYurtlar`. Fixes bracket it within 60 s on only 66% of `a1Kapisi` trips and 67% of `doguYurtlar` trips. On test weeks tracked-bus arrival p90 gets 21% worse up to 10 min and 31% beyond.
- **None changes little**, −0.3% and −0.4% on test weeks, within noise. But then no trip has a first-stop passage, and the pace loses its first step. Counted from the latest stop passage instead of the latest fix, it is 0.9% worse up to 10 min.

### Where buses wait

A wait here is standing still for at least a minute within 150 m of the stop before the leave-event (`waits.py`).

| first stop | trips | no wait | from the stop's point p10 / p50 / p90 | along the route p10 / p50 / p90 | wait p50 | wait's end to the leave-event p50 |
|---|---|---|---|---|---|---|
| `a2Metro` | 2,613 | 36.5% | 2 / 7 / 13 m | −4 / +5 / +12 m | 158 s | 48 s |
| `a1Kapisi` | 843 | 9.1% | 2 / 4 / 8 m | −4 / +2 / +6 m | 464 s | 44 s |
| `doguYurtlar` | 315 | 9.2% | 5 / 11 / 16 m | +3 / +10 / +15 m | 468 s | 50 s |

- **At the stop.** 96–98% of last waits are within 20 m of the stop's point along the route, p50 0–3 m right of the route line. The longest wait is the last one on 96–98% of trips.
- **`doguYurtlar`'s buses stand just past the point**, p50 10 m along. `a2Metro`'s and `a1Kapisi`'s stand at it.
- **The gray lines often don't stand a minute at `a2Metro`**: 59% of Gri Sabah and 64% of Gri Akşam trips, against 34% of Sarı-Kırmızı's. Kahverengi 6%, Mor 11%.
- **The rule works without a wait too.** Trips that didn't stand a minute get a departed passage on 98.7% (`a2Metro`), 98.7% (`a1Kapisi`) and 96.6% (`doguYurtlar`).

## Why a 40 m circle

The rule has to catch the bus moving off, from fixes 20–30 s apart. Share of trips with a departed passage bracketed within 60 s (`bracket.py`):

| rule | `a2Metro` | `a1Kapisi` | `doguYurtlar` |
|---|---|---|---|
| **40 m circle, straight-line** | **99.1%** | **99.1%** | **97.8%** |
| projection from the last fix within 15 m | 98.2% | 98.5% | 92.1% |
| projection from the last fix within 20 m | 98.9% | 98.9% | 97.8% |
| projection from the last fix within 30 m | 98.8% | 98.9% | 97.8% |
| projection from the last fix within 40 m | 88.3% | 98.9% | 97.8% |
| reference: the path with its approach | 99.1% | 98.9% | 97.8% |

- **The circle needs no path.** Every line's path starts and ends at its first stop, and `a2Metro`'s is also an out-and-back through it. A projection started at the stop can snap to the path's end. On a Lacivert trip on 2026-03-10, the bus stood 5 min, and its next fix, 25 m from the stop, snapped to the road in. That trip lost all 38 of its other passages.
- **Projecting the whole trip from the stop gains nothing.** Started from the last fix within 20 m instead of the last within 150 m, 38 of 197,738 other passages differ by over 1 s, 35 of them Lacivert's `isBank` reached. And 4 trips lose 45 passages, 38 on that one Lacivert trip. So the trip's projection keeps its start, and the circle stands apart from it.
- **A projection from further out breaks `a2Metro`.** 40 m along its out-and-back path is only about 32 m from the stop, so the last fix within 40 m is often already past the mark, and 10.9% of trips lose it.
- **The circle's time matches the reference.** It differs by p50 1.4 s at `a2Metro`, 0.1 s at `a1Kapisi` and 0.4 s at `doguYurtlar`, p90 at most 2.3 s. At `a2Metro` it is later, p10–p90 0.8–2.3 s, because the road out bends back past the stop: 40 m straight-line is a few metres further along the route.
- **The reference** is the line's path with its last kilometre put in front, the drive into the stop at the end of the previous round (`fslib.Ext`). The projection runs on it from the first fix within 150 m and sees the road in and the road out as two passes. It doesn't depend on where buses stand, but it needs a second path per line and 3–9 min of fixes.
- **40 m leans on driver habit**: where buses stand before departing. Today they stand p90 13 m, 8 m and 16 m from the point, so there are about 24 m to spare. A bus that stood more than 40 m past the point would get the time it reached its spot, before its wait. One that drove through the circle with no fix inside would get no passage, and estimates would fall back to what "none" gives. Today the passage is over 90 s before the leave-event on at most 0.24% of trips. `waits.py` and `bracket.py` re-measure it.

## Fixes around the first stop

Per first stop and line (`bracket.py`). The stop's point is a crossing on the reference path, the departed passage is the circle's.

| first stop, line | trips | stop's point bracketed | its time − leave-event p50 | departed passage bracketed | its time − leave-event p10 / p50 / p90 | − departure time p50 |
|---|---|---|---|---|---|---|
| `a2Metro` | 2,613 | 93.0% | −108 s | 99.1% | −52 / −38 / −24 s | +21 s |
| Sarı-Kırmızı | 2,347 | 92.7% | −114 s | 99.0% | −52 / −38 / −24 s | +20 s |
| Gri Sabah | 182 | 95.6% | −72 s | 100% | −51 / −38 / −23 s | +31 s |
| Gri Akşam | 84 | 96.4% | −68 s | 100% | −51 / −39 / −24 s | +41 s |
| `a1Kapisi` | 843 | 66.0% | −74 s | 99.1% | −47 / −33 / −23 s | +29 s |
| Kahverengi | 358 | 84.1% | −134 s | 98.9% | −50 / −35 / −23 s | +29 s |
| Mor | 485 | 52.6% | −65 s | 99.2% | −42 / −32 / −23 s | +28 s |
| `doguYurtlar`, Lacivert | 315 | 67.3% | −412 s | 97.8% | −53 / −43 / −25 s | +30 s |

- **The stop's point is crossed when the bus pulls in**, p50 49 s before the departure time at `a2Metro` and 338 s before at `doguYurtlar`. Where buses stand at the point for minutes, as at `a1Kapisi` (Mor 53%) and `doguYurtlar`, the fixes around it are up to 5 min apart: p90 260 s and 162 s.
- **The departed passage is crossed as the bus moves off.** The fixes around it are p50 23–29 s apart and p90 31 s, the ordinary driving cadence. It is over 90 s before the leave-event on at most 0.24% of trips.
- **Sep 2025–Jan 2026 looks the same**: the stop's point bracketed on 92.1%, 61.1% and 87.1%, the departed passage on 99.6%, 98.8% and 98.8%.
- **The research trips' rows started past the departed passage** on 88.6% of `a2Metro` trips, 75.0% of `a1Kapisi` and 82.2% of `doguYurtlar` (per line 72.6–91.7%). Over the whole year that is 74.5–90.8% per line, and 92–100% started past the stop's point itself. Those trips began at their last fix within 150 m, p50 154 m, 99 m and 107 m along the route.
- **On Lacivert the departed passage always comes before `isBank`'s reached passage**, p50 45 s before. The leave-event comes after it on 45.4% of trips.

### Live against the import

- On rows with `fix_ts`, live tells fixes apart by position and by the fix's age dropping, and times them at `fix_ts`. The import merges identical positions and times them at the first row.
- On the 421 `a2Metro` and 107 `a1Kapisi` trips from 2026-08-03 on, both give the same departed passage: p1–p99 0.0 s, 99.8% and 100% within 1 s, all within 3 s. There are no `doguYurtlar` trips in that range.

## Estimates

Tracked-bus arrival p90 under four first-stop passages: the leave-event (what tickets 11, 20 and 21 measured with), the departed passage, the stop's point, and none. The profile and the pace are rebuilt under each, and estimates count from the latest fix (`replay.py`, `out/replay.txt`). Trips from 2026-02-08.

### Tuning weeks

Odd ISO weeks, where the definition is chosen. Change against the leave-event, with 90% intervals from resampling service days:

| first-stop passage | up to 10 min | beyond 10 min | lines and statuses worse by over 3% |
|---|---|---|---|
| leave-event | 0.91 min | 2.39 min | – |
| **departed passage** | **−0.4%** (−0.6 to −0.1) | **−1.3%** (−1.9 to −0.7) | Kahverengi in semester beyond 10 min, +5% |
| stop's point | +25.0% (+21.9 to +28.3) | +40.2% (+33.3 to +47.4) | 7 up to 10 min, 7 beyond |
| none | +0.0% (−0.2 to +0.3) | −0.6% (−1.1 to −0.1) | Kahverengi in semester, +8% up to 10 min and +12% beyond; Mor out of semester beyond 10 min, +3% |

Only lines and statuses with 30 or more tuning-week trips count. Kahverengi in semester gains under the departed passage on test weeks, −1% and −3%.

### Test weeks

Even ISO weeks. p90 under the leave-event, then each definition's change, up to 10 min ahead / beyond:

| line | status | trips | leave-event | departed passage | stop's point | none |
|---|---|---|---|---|---|---|
| Sarı-Kırmızı | in | 774 | 0.98 / 2.64 min | −1% / −1% | +21% / +40% | −1% / −1% |
| Sarı-Kırmızı | out | 330 | 0.79 / 1.82 min | −1% / −2% | +17% / +28% | 0% / −1% |
| Kahverengi | in | 174 | 0.78 / 1.67 min | −1% / −3% | +131% / +173% | +4% / +9% |
| Kahverengi | out | 6 | 0.76 / 1.34 min | +5% / +10% | +224% / +196% | +10% / +26% |
| Lacivert | in | 122 | 0.93 / 2.14 min | −1% / −2% | +17% / +24% | 0% / 0% |
| Lacivert | out | 12 | 0.82 / 1.52 min | +1% / +4% | +6% / −15% | +1% / +3% |
| Mor | in | 146 | 0.96 / 2.45 min | −1% / −1% | +24% / +28% | 0% / 0% |
| Mor | out | 79 | 0.75 / 1.67 min | −1% / −1% | +36% / +64% | +2% / +5% |
| Gri Sabah | in | 101 | 0.92 / 2.66 min | 0% / 0% | +5% / +11% | +1% / 0% |
| Gri Sabah | out | 25 | 1.19 / 4.52 min | −2% / +1% | +5% / −8% | −2% / +2% |
| Gri Akşam | in | 49 | 0.90 / 2.46 min | 0% / −1% | +2% / +10% | 0% / −1% |
| Gri Akşam | out | 17 | 1.16 / 5.94 min | 0% / −3% | +17% / +1% | 0% / −3% |
| **all** | | **1,835** | **0.91 / 2.51 min** | **−0.7% / −0.7%** | **+21.1% / +31.1%** | **−0.3% / −0.4%** |

The pooled changes' 90% intervals:

| first-stop passage | up to 10 min | beyond 10 min |
|---|---|---|
| departed passage | −0.9 to −0.4% | −1.0 to −0.2% |
| stop's point | +18.5 to +23.7% | +26.0 to +36.8% |
| none | −0.5 to +0.1% | −0.7 to +0.1% |

- **The departed passage gains a little, and the gain holds.** Its intervals stay below zero on both halves. On test weeks every line and status with 30 or more trips moves by 0 to −3%. Over the whole year's test weeks it is −0.4% and −0.6%.
- **It gains in the first minutes.** p90 over both horizons is 2.29 → 2.27 min 0–2 min after the leave-event and 2.14 → 2.10 min 2–5 min after, then the same as the leave-event's. In the first 5 min Gri Akşam goes 2.63 → 2.56 min and Lacivert 1.65 → 1.63.
- **It works through the pace.** Without the pace every definition but the stop's point is within 0.3%. The pace's first item runs 0.84–1.14 × the profile (p10–p90) under the departed passage, against 0.44–1.77 under the leave-event. Per line it is 0.76–1.20 at worst (Kahverengi). The pace at the first issue time stays p50 0.99.
- **The profile's first key moves to where the bus departs.** Its p50 is 19–46 s after the departure time under the departed passage, against 60–89 s under the leave-event, and 278 s before it on Lacivert under the stop's point. The stop's point puts it before the departure time on 80% of trips.
- **The stop's point fails on the pace.** Its first item includes the wait, so it runs up to 2.43 × the profile (p90). Without the pace it is only 2.6% and 0.9% worse.
- **None needs a fallback.** With no first-stop passage, an estimate before the second stop is counted from the departure time. From the latest stop passage that costs 0.9% up to 10 min (+0.6 to +1.3%). From the latest fix it doesn't show.
- **Ghost buses don't move.** They count from the departure time. Arrival p90 is 3.01 min and position p90 1,145 m under all four.

## How it was measured

- **Trips.** Ticket 11's 6,387 tracked trips, 2025-09-25..2026-09-13, with starts from ticket 18's rule under ticket 13's 150 m rule. The leave-event is each trip's first fix over 150 m from its first stop.
- **Fixes** (`first.py`). The vehicle's rows within 150 m of the first stop right before the leave-event, in one listing, plus the row just before them. Repeated rows at the same position are one fix, timed at its first row, as the import merges them ([How do the legacy logs get into the new schema?](../issues/08-legacy-import.md)).
- **The circle** (`first.py`). Straight-line distance from each fix to the stop's point. The last fix within 40 m before the leave-event and the next fix bracket the crossing.
- **The reference path** (`fslib.Ext`, `geometry.py`). The line's last 1,000 m in front of its path, so positions before the stop are negative. Ticket 17's projection (R4, 15 m, heading from the previous fix) runs on it from the first of those fixes until 1.5 km past the stop. It gives the stop's point and the check on the circle.
- **Crossings.** Linear in time between the two fixes around the mark, dropped over 60 s, as at every other stop ([Which ghost-bus predictor, and what accuracy is good enough?](../issues/06-ghost-bus-predictor.md)).
- **Waits** (`waits.py`). Runs of fixes each under 5 m from the previous one, ticket 17's dwell rule, lasting at least 60 s. One fix repeated over an ordinary fix interval already lasts 20–30 s, so ticket 17's 20 s would count the bus's last fix before it moved off. In Sep 2025–Jan 2026, 66–80% of those 20 s runs past the departed mark were a single fix.
- **Live** (`first.py`). Rows with `fix_ts` are split into fixes the way live would, and the circle reads only the fixes live had seen before the leave-event's row.
- **Replay** (`replay.py`). Ticket 21's profile (±30 min, 8 trips, then widen, last 182 days) and ticket 20's pace, both rebuilt under each definition, counted from the latest fix. Estimates are issued every minute from the leave-event and scored on ticket 06's trips at every usable reached stop ahead. The horizon comes from ticket 06's estimate under the leave-event, so all four are scored on the same estimates. Intervals resample service days. On the route, the departed passage sits at 40 m, the stop's point and "none" at 0, and the leave-event at its median position per line, 222–352 m.

## Caveats

- **Where buses stand is a habit.** The 40 m circle holds today at all three first stops. See [Why a 40 m circle](#why-a-40-m-circle).
- **Live was checked on legacy rows only**, 528 trips at two first stops, none at `doguYurtlar`. The new logger's own fixes weren't available.
- **The rule was chosen on all weeks,** for how often it is bracketed, not for accuracy. The odd/even split applies to the replay, and its tuning weeks come first.
- **Thin cells.** Out of semester, test weeks from 2026-02-08 hold 6 Kahverengi trips, 12 Lacivert, 17 Gri Akşam and 25 Gri Sabah. Kahverengi's +5% and +10% under the departed passage rest on 6 trips. Kahverengi, Lacivert and Gri Akşam out of semester show no estimates anyway, under [Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](../issues/22-split-ghost-bus-bar.md).
- **Only the median was measured.** Ticket 06's p10–p90 range wasn't replayed under the four definitions.
