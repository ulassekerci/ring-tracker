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
- The legacy import: on Sep 2025–Jan 2026 rows the strict rule would reject 334 real trips, because rows from before the pull-out are missing then, most likely deleted with the garage rows by the cleaner. Keep the allowance for those rows and exclude that service's runs another way (for example, by never nearing the first stop)? This feeds [How do the legacy logs get into the new schema?](08-legacy-import.md).
- Does the live side use the same rule to decide when a departure has started?

## Comments

From checking what legacy rows hold before a trip leaves its first stop ([pre_departure.py](../assets/pre-departure-rows/pre_departure.py) → [output](../assets/pre-departure-rows/out/pre_departure.txt), [garage_and_fragments.py](../assets/pre-departure-rows/garage_and_fragments.py) → [output](../assets/pre-departure-rows/out/garage_and_fragments.txt)):

- **Before Feb 2026 no vehicle is seen before its pull-out.** Counted over driven `ring_history` trips from `a2Metro` that don't follow another trip by the same vehicle within 20 min (915 in Sep 2025–Jan 2026):
  - Neither table has a garage row in any of those months, and only 3 trips have an approach fragment before them. A trip's rows before leaving cover a median 0.5 min.
  - 73% have a poll within 150 m of `a2Metro`, inside their own `trip_id`. The other 27% have no row before leaving.
  - So on those rows the softer rule keeps the allowance for all but 3 of these trips: none has an earlier fix by its vehicle.
- **From 2026-02-08 the approach is logged, but in `ring_archive`.** About 99.5% of 1,667 such trips in Feb–Aug 2026 have an approach fragment before them, usually from the garage. 99–100% have a poll within 150 m of `a2Metro` before leaving, but only 67–79% have it in their own `trip_id`. A start rule has to look at all of a vehicle's rows across both tables.
