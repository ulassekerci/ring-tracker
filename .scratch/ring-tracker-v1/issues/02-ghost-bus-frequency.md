# How common are ghost buses, and are they whole days or scattered trips?

Type: research
Status: resolved

Findings: branch `research/ghost-bus-frequency`, file `.scratch/ring-tracker-v1/research/ghost-bus-frequency.md`

## Question

How often did ghost buses happen over the logged year, and what patterns do they follow?

- On service days that aren't holidays, what share of departures has no logged trip (`ring_history` and `ring_archive` together)? Break down by line, hour, weekday and month.
- Do missing departures cluster (one vehicle's tracker dead for a whole day or shift, a whole line untracked all day) or scatter?
- Separate logger downtime from ghost buses: find periods with zero rows across every line during scheduled service. Is the empty stretch from 2026-01-19 to 2026-02-15 downtime or no service?
- How often does a tracked trip lose tracking mid-trip? The user believes this is rare.
- Is there any signal for which vehicle is the ghost bus, e.g. a vehicle that usually serves the line is absent all day?
- What were the weekend days on which Sarı-Kırmızı or Mor ran, and the one weekday on which gray ran?
- Use a simple, clearly stated matching heuristic (nearest departure of the same line within a tolerance). Exact matching is the job of [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md).

## Answer

Ghost buses are common and come as whole days or whole vehicles, not scattered trips. Full findings, scripts and queries: branch `research/ghost-bus-frequency` (commit `e7afe89`), `.scratch/ring-tracker-v1/research/ghost-bus-frequency.md`.

- **Rate**: 30.8% of departures (2,852 of 9,261) had no logged trip. That counts non-holiday service days only and excludes logger downtime and Mor 00:30. Counting ambiguous weekend days with no rows gives 33.0%.
  - By line: Sarı-Kırmızı 25%, Kahverengi 39%, Lacivert 35%, Mor 38%, gray 40%.
  - Evenings (36–41%) are worse than daytime (22–31%), and weekends (38–43%) worse than weekdays (27–32%).
- **Pattern**: one vehicle's tracker is dead for a shift or a whole day.
  - Single-vehicle lines are mostly all-or-nothing per day. Kahverengi was fully missing on 59 of 171 days.
  - Sarı-Kırmızı loses every other departure, which is one vehicle of its alternating pair.
  - A vehicle's dead tracker hides the evening line it moves on to as well.
- **Logger downtime**:
  - 2026-01-18 to 2026-02-07 was downtime, with a shaky restart week to 02-15. Whether buses ran during it can't be told.
  - 2026-07-06 to 07-12 is a clean blank that looks like no service.
- **Losing tracking mid-trip**: rare, 1.3–3.8% of tracked departures.
- **Which vehicle is the ghost bus**: fewer logged plates goes with more ghost buses, but vehicles rotate between lines, so naming the ghost vehicle is unreliable.
- **Off-schedule days**:
  - Sarı-Kırmızı and Mor never ran on a default-schedule weekend. The 14 summer weekend days showing Sarı-Kırmızı or Mor colors were gray buses, driving gray times and stops under the wrong upstream color.
  - The one weekday gray ran was 2026-04-23, a holiday.
- **Matching heuristic used**: a trip of the same line starts in [departure − 9 min, departure + 7 min) and is still logged 2 min after the departure. Only 92 of 6,628 trips of 10 min or more went unmatched.
- **Surfaced**:
  - Upstream seems to list each vehicle about 8 minutes before its departure: a trip fragment from the garage to the first stop begins exactly 8 minutes early, and most such fragments ended up in `ring_archive`.
  - Mor 00:30 was logged on only 1 of 193 nights, which challenges "departures are never cancelled" for that departure.
