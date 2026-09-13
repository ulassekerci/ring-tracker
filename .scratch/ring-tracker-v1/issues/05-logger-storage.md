# What should the new logger store?

Type: grilling
Status: open
Blocked by: 01

## Question

What does the new logger record, and in what shape, so that trips, ghost buses and arrival estimates can be derived from it?

- Raw observations per poll: which upstream fields (including `ago` as fix time), and how a vehicle appearing in or disappearing from the feed is recorded.
- How trips are segmented and matched to departures, kept separate from raw observations. The proposed rule is to detect when a vehicle leaves its line's first stop, then pair in order with departures inside per-line windows (see [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md)). Does that work live, when a trip has to be recognised as it starts rather than after the fact?
- What the predictor and arrival estimates need to read, live and historically.
- Retention and volume at 1 poll per second.
- The feed seems to list a vehicle about 8 minutes before its departure, first as a trip fragment from the garage to the first stop. How is that pre-departure period recorded, and can it tell us which departure a vehicle is about to drive?
- Upstream colors can be wrong: on summer weekends gray buses reported Sarı-Kırmızı or Mor colors. What does the logger trust, the upstream color or the matched departure? Live, how is a gray trip recognised when it arrives in another line's color?

## Comments

From [What shape should the schedule file have?](04-schedule-file-shape.md):

- **Where departures come from.** A service day's departures come from `data/schedule.json`: its holiday first, then a temporary schedule, then the default.
- **Days with nothing to match.** Holidays and days covered by an `unknown` temporary schedule have no departures to match trips against. What does the logger record for trips on those days?
- **Another wrong color.** Upstream colors were also wrong during the 2026 semester break: on 2026-02-12, Mor trips carried Lacivert's color.
- **Mor's 00:30.** The feed never lists Mor Ring's 00:30 departure, so live matching will never see a trip for it.
