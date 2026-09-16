# Should a trip's start require a fix within 150 m of the first stop?

Type: grilling
Status: open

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
