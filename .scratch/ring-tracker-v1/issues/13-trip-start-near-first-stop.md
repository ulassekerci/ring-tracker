# Should a trip's start require a fix within 150 m of the first stop?

Type: grilling
Status: resolved

## Question

[What should the new logger store?](05-logger-storage.md) derives trip starts with the rule from [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md). That rule accepts a vehicle's first poll as its start when the poll is already 150–350 m from the first stop, because legacy rows from before the pull-out are often missing.

[Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md) found that this allowance lets in runs that aren't trips of the line. In Nov 2025–Jan 2026 it counted 17 runs of a temporary extra service with its own route as Sarı-Kırmızı starts, and on 2025-12-12 it matched one to the 17:05, hiding that day's ghost bus. Figures are in `out/10_start_allowance.txt` on branch `research/winter-1705-ring`.

- The new logger sees vehicles in the garage, so a real start should have a fix near the first stop. Should starts require one within 150 m?
  - That rejects all 17 runs. On Feb 2026 onward rows it rejects 4 of 2,352 real Sarı-Kırmızı trips (first fix 161–323 m out) and 0 of 1,411 trips on other lines.
  - Those 4 trips would become ghost buses. Is that cost acceptable?
- Is a softer rule better? Keeping the allowance only when the plate had no fix in the previous 15 min keeps 3 of the 4 trips, but it lets a run through if its vehicle isn't seen in the garage first.
- The legacy import: on Sep 2025–Jan 2026 the strict rule rejects 334 real trips in the legacy tables, whose rows from before those pull-outs were deleted. With the 2026-01-18 backup's rows added it rejects 3 ([start_allowance.py](../assets/jan-18-backup/start_allowance.py) → [output](../assets/jan-18-backup/out/start_allowance.txt)). Import those dates with the backup's rows and use the strict rule? This feeds [How do the legacy logs get into the new schema?](08-legacy-import.md).
- Does the live side use the same rule to decide when a departure has started?

## Comments

From checking what legacy rows hold before a trip leaves its first stop, with the 2026-01-18 backup's rows added ([pre_departure.py](../assets/pre-departure-rows/pre_departure.py) → [output](../assets/pre-departure-rows/out/pre_departure.txt), [garage_and_fragments.py](../assets/pre-departure-rows/garage_and_fragments.py) → [output](../assets/pre-departure-rows/out/garage_and_fragments.txt)):

- **Before Feb 2026 a vehicle is seen a few minutes before its pull-out, only in the backup.** Counted over driven `ring_history` trips from `a2Metro` that don't follow another trip by the same vehicle within 20 min (899 in Sep 2025–Jan 2026):
  - 97–100% have an approach fragment before them, in the backup. Rows before leaving cover a median 2.5–3.8 min, and 8–18% of trips have a garage fix.
  - 97–100% have a poll within 150 m of `a2Metro` before leaving, 61–84% in their own `trip_id`.
  - So on those rows the softer rule drops the allowance for nearly all of these trips, and they pass the strict rule anyway.
- **From 2026-02-08 the approach is logged, but in `ring_archive`.** About 99.5% of 1,667 such trips in Feb–Aug 2026 have an approach fragment before them, usually from the garage. 99–100% have a poll within 150 m of `a2Metro` before leaving, but only 67–79% have it in their own `trip_id`. A start rule has to look at all of a vehicle's rows across both tables.

From [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md):

- **What the strict rule costs live.** In Spring and Summer School 2026 it changes 3 of 4,816 covered departures.
  - Two false ghost buses become correct calls: 2026-04-07 Sarı-Kırmızı 11:00 (06 DV 5326) and 2026-09-11 17:00 (06 DN 6789).
  - One tracked departure becomes a missed ghost bus: 2026-06-01 Sarı-Kırmızı 17:35.
- **When the live side counts a departure as started.** If the map switches when the vehicle leaves the 150 m radius, a false ghost bus shows p50 1.1 min, p90 2.7 min. If it waits for the 60%-of-farthest-distance check, that becomes p50 5.1 min, p90 6.6 min.
- **The start rule reads upstream colors**, to drop mid-route passes and to tell Kahverengi from Mor at A1 Kapısı. The known bad-color days fall outside these periods, so the replay doesn't show what they cost.

## Answer

Yes. A start needs a fix within 150 m of the line's first stop before the vehicle leaves, and the 350 m first-poll allowance is dropped. The same rule runs live, in the nightly derivation and in the legacy import.

- **150 m, uniform across all three first stops.** The garage polygon reaches within 220 m of `a2Metro` (`a1Kapisi` 954 m, `doguYurtlar` 2,238 m), and `garajlar` and `kolej` sit 442 m and 436 m out. That is mechanically why the 350 m allowance let positioning runs pass as starts: it reaches into the garage and past it, so it cannot tell "at the first stop" from "in the garage". 150 m leaves 70 m of margin. 200 m would leave 20 m and start admitting vehicles idling in the garage, so the radius must not be widened without revisiting that figure.
- **Cost**: from Feb 2026, 4 of 2,352 Sarı-Kırmızı trips and 0 of 1,411 on other lines (0.1%). All four are real trips whose tracker's first fix came 161–323 m out, and they become ghost buses. Accepted: four trips against thousands.
- **Benefit**: all 17 positioning runs are rejected, including the 2025-12-12 run that claimed the 17:05 and hid that day's ghost bus. 16 of the 21 unmatched starts in [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md) were those runs, so the unmatched rate falls from 0.38% to about 0.09%.
- **Evidence it is safe**: in spring 2026, 527 of 527 Sarı-Kırmızı trips leaving the garage passed within 150 m of `a2Metro` before starting, p50 4 m. In Feb–Aug 2026, 99–100% of trips have a poll within 150 m of their first stop before leaving.
- **The softer variant is rejected.** Keeping the allowance only when the plate had no fix in the previous 15 min saves 3 of the 4 trips, but it would have kept all 17 runs on fall 2025 rows: the run was its vehicle's first trip of the day on 15 of the 17 days, and followed a 5–6 h idle on the other 2. It catches a run only when the vehicle is seen in the garage first, which is the case we cannot rely on.
- **Route conformance is rejected.** The runs park 74 m from `rektorluk`, which is the 19th stop of the Sarı section, so they finish on the line they impersonate. Rejecting them would need a check on the path rather than the destination, resting on the projection that [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md) settles.

### Live

- Same entry requirement. The new logger records every listed plate from the moment upstream lists it, about 8 min ahead and usually while the vehicle is still in the garage, so the approach is observed.
- The start moment stays **leaving the 150 m radius**, not the 60%-of-farthest-distance check. [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) measured the cost of waiting: a false ghost bus goes from p50 1.1 min to p50 5.1 min.
- The 60% check is nightly-only, so live can commit to a start the nightly run later declines: a vehicle that leaves the radius and turns back to the garage without getting 60% of the way. Accepted, as the cheaper error. How the map reverts a departure from tracked back to a ghost bus mid-window is [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md).

### Legacy import

- One rule for every period. The import reads observations from the 2026-01-18 backup ∪ `ring_history` ∪ `ring_archive`, so a start is judged on all of a vehicle's rows.
- With the backup's rows the strict rule rejects 3 real trips in Sep 2025–Jan 2026, not 334. The periods line up with no hole: the backup covers 2025-09-25..2026-01-17, the logger was down 2026-01-18..02-07 (a blind spot either way), and from 2026-02-08 the approach is logged in `ring_archive`.
- This supersedes §7.4 of the winter research, which recommended relaxing the rule for that period; it was written before the backup was found. A period-specific relaxation would make the predictor learn from trips admitted by two different rules, and would re-admit the one run that hid a ghost bus.

### The trips it rejects

A rejected trip is a real vehicle, listed and moving, so the map shows two pins for one bus: a ghost bus at the departure's predicted spot, and the vehicle itself as an unmatched vehicle's "?". No suppression rule in v1 — the ghost bus is the honest call, since we genuinely do not know that vehicle is driving that departure, and 4 in 3,763 is rarer than the expected-vehicle rule's own errors. The double pin goes to [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).

### What it does not settle

This rule says which fixes count as being *at* a first stop. It does not say which *line* a start belongs to, and only `a2Metro` is geometrically clean. Measured from `data/geojson/` against `data/stops.json`, `a1Kapisi` and `doguYurtlar` are crossed mid-route by lines that do not start there, so the start rule still needs something to drop mid-route passes: [How is a start's line decided without upstream colors?](18-start-line-without-colors.md).

From [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md):

- **Live now takes a start back** when the bus enters the garage or comes back within 200 m of the first stop before the start confirms, or when the geometry rejects it. That is 13 a year. A vehicle that turns back to the garage is caught live about 4 min after "departed", not just by the nightly run.
- **The confirm is no longer the 60% check.** A start confirms when its progress along the line's route passes the line's 3rd stop.
