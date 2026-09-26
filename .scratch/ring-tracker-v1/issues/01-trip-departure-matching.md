# How reliably can a logged trip be matched to its departure?

Type: research
Status: resolved

Findings: branch `research/trip-departure-matching`, file `.scratch/ring-tracker-v1/research/trip-departure-matching.md`

## Question

Using the legacy logs (`ring_history` and `ring_archive`) plus the default and temporary schedules, can every logged trip be assigned to exactly one departure (line and scheduled time)?

- How early or late do trips start compared to their scheduled departure, per line? What tolerance window matches them without ambiguity?
- Where does matching break? Candidates: trips starting between departures, vehicles changing lines during a day, the Sarı to Kırmızı section switch, upstream `clr`/`key` naming the wrong section, back-to-back trips by the same vehicle, archive fragments.
- Does the legacy `trip_id` segmentation line up 1:1 with departures, or are departures split across several trip ids or merged into one?
- Prove or disprove: every gray trip finishes before the next gray departure, including the last Gri Ring Sabah trip against the first Gri Ring Akşam departure. If true, the shared `#737373` color can be separated by time alone. The user believes it is true.
- Propose a matching rule and give its measured failure rate.

## Answer

Yes, a logged trip can be matched to exactly one departure, but not by using legacy `trip_id` boundaries. Detect when the vehicle leaves its line's first stop, then pair those start times one-to-one, in order, with that day's departures of the line. That leaves 21 of 5,590 trips unmatched (0.38%) on the default schedule and 0 of 774 on the temporary schedule. No trip fell inside two departures' windows. Full findings, scripts and outputs: branch `research/trip-departure-matching` (commit `8c38eda`), `.scratch/ring-tracker-v1/research/trip-departure-matching.md`.

- **Start offsets**: trips leave late, almost never early.
  - Median start is 1.0 to 1.4 min late per line; p99 is at most 7.1 min late.
  - Windows that stay unambiguous (each narrower than the line's shortest headway): [−3, +10] min for Sarı-Kırmızı and Kahverengi, [−3, +15] for Lacivert and Mor, [−3, +20] for gray.
- **Where matching breaks**:
  - 16 Sarı-Kırmızı trips left around 17:00 against the 17:05 departure, all between Nov 2025 and Jan 2026.
  - Two trips left exactly halfway between departures.
  - One trip fell in the logger's restart week.
  - None of these caused a single failure: vehicles changing lines (351 cases), up to 3 overlapping Sarı-Kırmızı trips, the Sarı to Kırmızı section switch, and back-to-back trips.
- **Legacy `trip_id` segmentation**: never merges departures or mixes vehicles, but isn't 1:1.
  - 2,024 approach fragments start exactly 8 min before a departure.
  - The wait at the last stop is added to the previous trip.
  - The way trips were cut changed during the year.
  - 189 archived trips match real departures.
- **Gray trips**: the user is right; no counterexample exists.
  - 0 of 499 consecutive gray trip pairs overlap.
  - The tightest regular case finished 6.1 min before the next departure (the 18:30 Sabah trip against 19:30 Akşam on 2025-11-15).
  - The tightest of any kind was 1.4 min, an irregular trip with garage stops on 2026-07-05.
  - But gray trips only carry `#737373` on the default schedule. On the temporary schedule upstream colors them Sarı/Kırmızı or Mor, so gray must be recognised from the schedule, not the color.
- **Surfaced**:
  - Unscheduled service ran 2026-07-01 to 07-14 (hourly Sarı-Kırmızı, and gray on temporary times before the 07-13 start). No schedule file describes it.
  - The 17:05 Sarı-Kırmızı departure seems to have been about 17:00 in winter.

## Comments

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **The ~17:00 Sarı-Kırmızı starts weren't Sarı-Kırmızı trips.** They were runs of a temporary extra service by 06 GE 5352, carrying Sarı-Kırmızı's color. None came within 150 m of `a2Metro`; the start rule's 350 m first-poll allowance let them in.
  - 16 of them are the unmatched trips above. The 17th, on 2025-12-12 at 17:02:19, was matched to the 17:05 and hid that day's untracked 17:05.
  - Whether starts should require a fix near the first stop: [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md).
- **The 350 m first-poll allowance is dropped** ([Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md)). A start now needs a fix within 150 m of the first stop. That removes 16 of the 21 unmatched starts above, taking the unmatched rate to about 0.09%.
  - Step 3's color-family line grouping is still open: [How is a start's line decided without upstream colors?](18-start-line-without-colors.md).

From [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md):

- **The 60% check is replaced.** A trip now counts once its progress along the line's route passes the line's 3rd stop, within 25 min, and before the vehicle enters the garage or comes back within 200 m of the first stop. That tracks 5 more departures a year, and a start confirms at p50 1.6 min instead of 3.9.
