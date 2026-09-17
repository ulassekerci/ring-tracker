# How is a start's line decided without upstream colors?

Type: research
Status: open

## Question

[Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md) settled which fixes count as being at a first stop. It does not settle which line the start belongs to, and the two rules that would are in conflict:

- [What should the new logger store?](05-logger-storage.md) says `clr`, `key` and `addr` are stored raw and **never** used to decide a line or a stop.
- [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md) groups starts by **color family**, and [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md) records as a caveat that its start detection read upstream colors to drop mid-route passes and to tell Kahverengi from Mor at A1 Kapısı.

Colors cannot be the answer: they were wrong on summer weekends, on 2026-02-12, and for the temporary extra service all through Nov 2025–Jan 2026.

Measuring each line's `data/geojson/` path against `data/stops.json`, only `a2Metro` is clean. The other two first stops are crossed mid-route by lines that do not start there:

| first stop | starts there | other lines within 150 m | nearest foreign line |
|---|---|---|---|
| `a2Metro` | Sarı-Kırmızı, Gri Sabah, Gri Akşam | none | 1,229 m |
| `a1Kapisi` | Kahverengi, Mor | Gri Sabah, Gri Akşam | 1 m |
| `doguYurtlar` | Lacivert | Sarı-Kırmızı, Mor, Gri Sabah, Gri Akşam | 5 m |

`doguYurtlar` is the hard case. It is the Sarı section's last stop and the Kırmızı section's first, so **every** Sarı-Kırmızı trip passes through it, and Kırmızı then shares nine consecutive stops with Lacivert. Geometry alone cannot tell a Sarı-to-Kırmızı section switch from a Lacivert start.

- Does per-vehicle sequencing settle it: a vehicle already on an open trip cannot start another? `a2Metro` is geometrically clean, so grays and Sarı-Kırmızı always get an unambiguous start there, which would bootstrap the rest.
- What happens when a vehicle's earlier trip was never detected, so it has no open trip when it passes `doguYurtlar`? How often does that happen, and does it claim a Lacivert departure?
- Ticket 05's loader guard rejects a timetable whose departure windows overlap for lines sharing a first stop, which covers Kahverengi against Mor. Does anything cover a gray bus passing `a1Kapisi` mid-trip?
- Re-run the matching from [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md) over the legacy logs with colors switched off, under the 150 m start rule, and report how many trips change line or go unmatched.
