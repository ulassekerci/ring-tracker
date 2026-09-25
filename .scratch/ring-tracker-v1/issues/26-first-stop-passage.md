# What is a trip's stop passage at its first stop?

Type: research
Status: resolved

Findings: branch `research/first-stop-passage` (commit `411a459`), file `.scratch/ring-tracker-v1/research/first-stop-passage.md`. Scripts and outputs are in `.scratch/ring-tracker-v1/research/first-stop-passage/` on that branch.

## Question

A trip has one stop passage per stop in its line's order ([What should the new logger store?](05-logger-storage.md)). At the first stop only "left" means anything. Nothing has said how to place it.

- **The research replays used the leave-event**, the first fix over 150 m from the first stop. A trip's rows started at its last fix within 150 m of the first stop, and on 92–100% of trips per line that fix is already past the stop ([Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md)). The pace ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)) and the profile tuning ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)) were measured that way.
- **The approach is now in the record.** The import holds the union of the 2026-01-18 backup, `ring_history` and `ring_archive`, so the fixes before a start (leaving the garage, waiting at the stop) are observations too ([How do the legacy logs get into the new schema?](08-legacy-import.md)). The new logger polls every second, as the legacy logger did, and fixes come as often as trackers produce them: about 16–30 s apart while driving and up to 300 s apart standing. So import and live should see the same fixes.
- **What to measure**, on observations from 2026-02-08 on:
  - How often fixes bracket the stop's point within 60 s, and how far the time interpolated there falls from the leave-event.
  - Where buses wait before departing, relative to the stop's point, per first stop.
  - Whether using the interpolated time instead of the leave-event changes the pace and tracked-bus arrival p90 at the next stops.
- **Which one should the first stop's passage be**: the leave-event, the time interpolated at the stop, or none, with the profile anchored at the departure time? Do the import and the live side then agree on it?
- Profiles run from the departure time, and "departed" on the map is the leave-event ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). Whatever the answer, those stay.

## Answer

**The first stop's passage is a departed passage: the moment the bus gets 40 m from the stop's point, straight-line.** It has no reached time. Live, the nightly run and the import place it the same way. For one trip:

1. Take the vehicle's fixes within 150 m of the first stop right before the leave-event, the ones [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md) already looks at.
2. Pick the last one within 40 m of the stop's point and the fix after it.
3. The departed passage is when the bus is 40 m out, linear in time between those two fixes. It is dropped when they are over 60 s apart, as at every other stop.
4. With no fix within 40 m, the trip has no first-stop passage. The trip's projection and its other passages don't change either way.

- **It is almost always there.** Bracketed within 60 s on 99.1% of `a2Metro` trips, 99.1% of `a1Kapisi` and 97.8% of `doguYurtlar`, from 2026-02-08. Sep 2025–Jan 2026 looks the same.
- **Live and the import agree.** On the 528 trips whose rows carry `fix_ts`, live's fixes and the import's give the same time, all within 3 s. Live has it when the start commits: the fix after the crossing is in by the leave-event on every trip, so live only remembers the latest fix within 40 m and the one after it.
- **The import reads the vehicle's rows before the trip's.** A research trip's rows start at its last fix within 150 m, and that fix is already past 40 m on 75–89% of trips per first stop. The vehicle's earlier rows hold the crossing.
- **It is about 40 s before the leave-event**, p50 33–43 s per first stop, and 21–30 s after the departure time.
- **Estimates get slightly better, through the pace.** Tracked-bus arrival p90 changes by −0.7% up to 10 min ahead and −0.7% beyond on test weeks, −0.4% and −1.3% on tuning weeks, against the leave-event. The pace's first step runs 0.84–1.14 × the profile (p10–p90) instead of 0.44–1.77. No line and semester status with 30 or more test-week trips gets worse by over 3%. Ghost-bus estimates don't change.
- **What stays.** Profiles run from the departure time. "Departed" on the map is still the leave-event ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). The stored passage feeds the profile and the pace; riders never see it.

### Why not the others

- **The leave-event is not at the stop.** It is the first fix over 150 m straight-line from the stop, p50 224–307 m along the route. On Lacivert it comes after `isBank`'s reached passage on 45% of trips.
- **The stop's point is when the bus arrived.** Buses stand at it for minutes, and fixes bracket it within 60 s on only 66–67% of `a1Kapisi` and `doguYurtlar` trips. Its first pace step includes the wait, and tracked-bus arrival p90 gets 21% worse up to 10 min and 31% beyond.
- **None** is within noise (−0.3% and −0.4%), but the pace loses its first step, and an estimate counted from the latest stop passage gets 0.9% worse up to 10 min.
- **A projection from the stop** needs a path, and every line's path starts and ends at its first stop. A fix after a long wait can snap to the road in: one Lacivert trip on 2026-03-10 lost all 38 of its other passages that way. The circle needs no path.

### Where buses wait

| first stop | no wait of 60 s | last wait from the stop's point p50 / p90 | wait p50 |
|---|---|---|---|
| `a2Metro` | 36.5% | 7 / 13 m | 158 s |
| `a1Kapisi` | 9.1% | 4 / 8 m | 464 s |
| `doguYurtlar` | 9.2% | 11 / 16 m | 468 s |

**The 40 m leans on driver habit**: where buses stand before departing. Today they stand within 16 m (p90), so there are about 24 m to spare. A bus that stood over 40 m past the point would get the time it reached its spot; one that drove through the circle with no fix inside would get no passage. `waits.py` and `bracket.py` on the research branch re-measure it.
