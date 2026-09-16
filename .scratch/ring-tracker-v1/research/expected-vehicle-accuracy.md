# How often does the expected-vehicle rule get ghost buses wrong?

Ticket: `issues/10-expected-vehicle-accuracy.md`. The rule under test is in `issues/06-ghost-bus-predictor.md` ("Ghost buses, live" and the "Assigned buses (live only, draft rules)" comment).

Data sources:
- Legacy `ring_history` and `ring_archive`, every row polled before 2026-09-14 06:00 local. The extract was taken 2026-09-17, read-only.
- `data/schedule.json`, `data/lines.json`, `data/stops.json`, `data/semesters.json` and `data/geojson/polygons/garage.geojson`.

Scripts and their saved outputs are in `research/expected-vehicle-accuracy/`, and paths below are relative to that folder. `R§n` means section n of `out/report.txt`.

**Status (handoff).** Every question in the ticket has an answer below, and every number comes from a saved output in `out/`. The rule changes it suggests don't need upstream colors. What's left is follow-ups, listed under "Next steps" at the end.

## Answers in brief

- **False ghost buses: 174 of 4,816 covered departures (3.6%).** A vehicle started each of them after the rule had called it a ghost bus.
  - Spring: 148 of 3,775 (3.9%). Summer School: 26 of 1,041 (2.5%).
  - They are 11.8% of all ghost-bus calls (174 of 1,474).
  - They are short. The wrong ghost bus was shown p50 1.1 min and p90 2.7 min (max 7.9) until the vehicle left the first stop. 85% were gone within 2 min (R§1).
  - Until the live 60%-of-distance check confirms the start, it's p50 5.1 min and p90 6.6 min.
- **Missed ghost buses: 132 of 4,816 (2.7%).** Somebody was expected, but no tracked vehicle started the departure.
  - Spring: 96 of 3,775 (2.5%), 9.3% of its 1,031 ghost buses. Summer School: 36 of 1,041 (3.5%), 13.4% of its 269.
  - The rule noticed 39 at the garage check (+3 min) and 93 only when the window closed (+10 to +15 min). The delay is p50 10 min.
- **What causes most errors** (R§4):
  - **False ghost buses come from the listing offset and from line changes.**
    - 96 (55%): the vehicle was listed only 0–7 min before the departure.
    - 26 (15%): a vehicle changed line without being listed again. Mostly Sarı-Kırmızı 17:35 → Kahverengi 18:20 (19), and Lacivert 20:00 → Mor 20:30 (4).
    - 23 (13%): the vehicle had been listed over 15 min earlier without a trip in between.
    - 14 (8%): the vehicle was listed after the departure time.
    - 10 (6%): the vehicle was listed 12–15 min before. 5 of these are the 17:05 driven by 06 DF 8063 from its ~16:52 listing.
    - The garage wait causes only 3.
  - **Missed ghost buses come from vehicles that don't drive the departure.**
    - 66 (50%): a returning vehicle finished its trip and was unlisted (off duty or a break) while an untracked vehicle drove the departure.
    - 34 (26%): an assigned bus stayed in the garage.
    - 32 (24%) are other cases: an assigned bus unlisted or parked away, or a vehicle back after the window closed.
- **Neither knob, as asked, fixes much** (R§6):
  - **Garage wait.** 3 min is at the knee, and the wait never changes how many missed ghost buses there are, only when they are noticed.
    - Shorter adds false ghost buses: 1 min +28, 0 min +97.
    - Longer saves 2 at 5 min, but missed ghost buses are noticed later (+68 wrong minutes).
  - **Listing offset.** Widening it symmetrically barely helps: 8 ± 2 fixes 8 false ghost buses and 8 ± 3 fixes 20, adding 1 and 3 missed.
  - **What works is accepting any listing opened 0–9 min before the departure**: −97 false ghost buses, +5 missed.
- **Other changes the replay supports** (R§7, `out/changes.txt`), for tickets 14 and 06 to weigh:
  - A returning vehicle loses the departure when it is unlisted after arriving back: missed ghost buses noticed sooner (wrong minutes 1,077 → 667), +3 false.
  - A listed vehicle back from a trip on any line is expected for the next departure, picked by its color: −26 false, +3 missed.
  - Together with the 0–9 min offset and "back in the garage later in the window loses" (call it C1): **52 false (1.1%) and 140 missed (2.9%)**, against 174 and 132.
    - Wrong minutes drop from 244 + 1,077 to 68 + 720.
- **None of these changes needs upstream colors** (`out/tiebreak.txt`, R§7).
  - Color never picked an assigned bus: no listing in scope had two departures in its offset window (0 of 4,816 covered departures, under 8 ± 1 and 0–9).
  - For the listed vehicle back from a trip, "the first departure from the first stop it is nearest to at that departure's time" replaces color. Alone: −24 false, +0 missed.
  - **C1 without color: 54 false (1.1%) and 137 missed (2.8%)**, wrong minutes 76 + 680. That is 2 more false and 3 fewer missed than C1 with color.
- **Show ghost buses from the departure time; a soft state until the window closes isn't worth it** (R§5). The decision is the user's.
  - A wrong ghost bus lasts about a minute, near the first stop. Wrong minutes are 0.7% of the minutes ghost buses spend on the map (spring 202 of 27,769).
  - A soft state until the window closes would show all 1,168 correct ghost buses 10–20 min late to avoid them.
  - A 2-min hold would cut false ghost buses from 174 to 28, at the cost of every correct ghost bus appearing 2 min late.
  - The weaker state is **"waiting at the garage" / "due back"** after the departure time. Under the draft rule, from +2:30 min it is wrong more often than right.

## Definitions used

- **Scope.** Service days in Spring 2026 (2026-02-16..06-19, in semester) and Summer School 2026 (2026-07-13..09-13, out of semester), with departures from `data/schedule.json`.
  - Holidays have no departures.
  - 2026-07-13..14 are excluded because service ran hourly, not to the timetable (ticket 01).
  - Mor 00:30 is included (80 departures). It is never listed, so it is always a correct ghost-bus call. Without it the shares barely move (R§1).
- **Rows.** All of a vehicle's rows across both tables, sorted by poll time. Repeated fixes are not merged: a repeat carries the same position, so it changes neither a start nor a garage check.
- **Listing.** A vehicle's rows split where it has no row for over 330 s, as `presence.py` does (`build.py`).
  - Check against `presence.py`: on 2026-03-01..06-19 this gives 1,518 listings and 3,304 departures, against its 1,520 and 3,304. Its 2 extra are its splits at the 2026-06-15 coverage gap, which this replay treats as one listing. In Summer School both give 534.
  - 330 s is safe. The per-month table of gaps between a vehicle's consecutive rows is in `out/build.txt` ("Row gaps").
    - Parked trackers reported about every 300 s in autumn 2025: 179 gaps of 300–309 s in Oct 2025. Gaps of 310–330 s are 0–9 a month, so 330 s sits just past that reporting.
    - From Feb 2026, a listed vehicle has a row every 31 s or less almost always. Spring months have 50,796–97,422 such gaps and 92–293 gaps of 32–330 s. Summer School months have 10–41 gaps of 32–330 s.
    - Gaps of 331–360 s are at most 7 a month from Jan 2026.
- **Coverage gap.** Two kinds; departures they touch are uncovered and excluded.
  - A hole of 60–1,800 s with no row from any vehicle while at least 2 vehicles have rows in the 60 s before and after it. There are 7 in spring, 63–805 s long, and none in Summer School (`out/build.txt`).
  - A service day with no rows at all: 12 spring and 4 Summer School weekend days.
  - A departure is uncovered when it was never started and its time from 8 min before to the window's end overlaps a gap.
  - Uncovered: 193 spring departures (192 on days with no rows) and 36 in Summer School. Covered: 3,775 and 1,041.
  - No listing started right after a gap, so the gap rules for assigned buses never came into play.
- **Start (truth).** Ticket 01's rule, run on a vehicle's rows instead of a legacy `trip_id`:
  - the first row over 150 m from the first stop right after a row within 150 m of it, in the same listing, or a listing's first row when it is 150–350 m out (the allowance);
  - the vehicle then gets 60% of the line group's farthest-stop distance away within 25 min without coming back within 150 m. That row is the live confirmation.
  - Starts are matched to departures in order per service day and line group, inside windows of [−3, +10] min (Sarı-Kırmızı, Kahverengi), [−3, +15] (Lacivert, Mor) and [−3, +20] (gray).
  - Spring: 2,747 starts, 2,744 matched. Summer School: 783 and 783.
  - A departure with a matched start is tracked; one without is a ghost bus (27.3% of covered spring departures, 25.8% of Summer School's).
  - The 350 m allowance is kept (ticket 13 undecided). It decides 3 in-scope departures (R§8).
- **Arrival.** The first row within 200 m of the first stop after the confirmation, unless a garage row or the listing's end comes first (ticket 05).
- **The rule, replayed at departure time T** (`rule.py`):
  - **Assigned bus.** A listing opened at t0 gets the departure due at t0 + 8 min ± 1, on any line. If two are due, as at 19:00 and 20:00 on default weekdays (Kahverengi and Lacivert), the listing's color picks one. No listing in scope had two due, so this never decided anything (`out/tiebreak.txt`).
  - **Returning vehicle.** A vehicle counts when all of these hold:
    - its latest trip before T is of the same line, for an earlier departure;
    - it is still listed at T (the listing that trip started in hasn't closed);
    - its trip's start + the median trip duration puts it back before the window closes. The median is start → arrival for that line and semester status, from departures within ±30 min on earlier service days only. Under 8 such trips, all of the line's earlier trips in that status are used; with none, the other status.
    - It is expected only for the first departure after its own whose window closes at or after that estimate.
  - Medians used, from every trip since 2025-09-25 (minutes, in / out of semester): Sarı-Kırmızı 32.9 / 27.5, Kahverengi 11.6 / 10.1, Lacivert 20.5 / 17.7, Mor 27.4 / 24.7, Gri Sabah 38.7 / 35.1, Gri Akşam 36.1 / 40.4 (R§0).
  - **Loss.** An expected vehicle loses the departure at T + 3 min if its latest row then is inside the garage polygon. Otherwise it loses it when the window closes.
  - **Ghost bus.** The departure is called a ghost bus at T if nobody is expected, otherwise when the last expected vehicle loses it.
  - **False ghost bus**: started after the call, shown from the call to the start. **Missed ghost bus**: expected, never started, shown as waiting or due back from T to the call.
- **Readings picked where the rule is ambiguous, and what the others do** (R§7):

| reading (both periods) | false | missed |
|---|---|---|
| **picked**: still listed at T, fixed estimate, one departure per returning vehicle, same line, walk-forward medians | 174 | 132 |
| returning vehicle must still be on its trip at T (not yet arrived) | 1,510 | 123 |
| a returning vehicle can be expected for several departures | 171 | 135 |
| an arrival before T replaces the estimate in the "back in time" check | 174 | 132 |
| … and also when picking which departure it is expected for | 203 | 132 |
| same first stop instead of same line | 174 | 132 |
| in-sample medians instead of walk-forward | 174 | 133 |
| strict 150 m start rule (ticket 13) | 172 | 133 |

- The literal "on a trip" reading is unusable. Most vehicles driving back-to-back trips arrive before the next departure time, so it gives 1,510 false ghost buses, 43% of the 3,516 started departures.
- The strict 150 m row drops starts found only through the 350 m allowance and replays (`rule.strict_start`). Trip-duration medians keep those trips.
- The other ambiguities move at most 29 departures.

## 1. False ghost buses

**By line** (R§2; share of covered departures, minutes shown until the start):

| line | spring | min p50 / p90 | Summer School | min p50 / p90 |
|---|---|---|---|---|
| Sarı-Kırmızı | 91 of 2,079 (4.4%) | 1.0 / 1.8 | 11 of 714 (1.5%) | 1.4 / 2.4 |
| Kahverengi | 25 of 480 (5.2%) | 1.1 / 3.4 | – | – |
| Lacivert | 9 of 400 (2.2%) | 0.9 / 7.9 | – | – |
| Mor | 9 of 560 (1.6%) | 1.3 / 1.6 | 11 of 210 (5.2%) | 1.1 / 1.8 |
| Gri Sabah | 9 of 176 (5.1%) | 1.0 / 2.4 | 2 of 78 (2.6%) | 2.0 |
| Gri Akşam | 5 of 80 (6.2%) | 2.8 / 4.2 | 2 of 39 (5.1%) | 3.2 |

**By kind of expected vehicle** (R§3):
- **Nobody expected**: 170 of 174. Of spring departures with nobody expected, 146 of 1,081 were driven by a tracked vehicle. In Summer School, 27 of 260.
- **Assigned bus lost in the garage at +3 min, then started**: 4, all spring (3 by the assigned bus itself, shown 2.9–5.6 min).
- **Returning vehicle**: 0.

**Causes** (R§4; both periods):
- **Listed 0–7 min before the departure: 96** (78 spring, 18 Summer School).
  - The vehicle had mostly been unlisted for a while: over 60 min (or since the day began) for 64 of the 110 late or after-departure listings, 10–60 min for 44 (`out/errors.txt`).
  - When upstream listed it, it was often already within 150 m of the first stop (47) or in the garage (45). Sarı-Kırmızı vehicles re-listed just before their next departure after a break are typical.
- **Line change with no new listing: 26**, all but one in spring.
  - Sarı-Kırmızı 17:35 → Kahverengi 18:20: 19. The vehicle arrives back at `a2Metro`, typically 1–13 min before 18:20, and stays listed, but its trip wasn't on Kahverengi.
  - Lacivert 20:00 → Mor 20:30: 4. Kahverengi → Mor, Sarı-Kırmızı → Lacivert and (Summer School) Sarı-Kırmızı 17:00 → Mor 17:30: 1 each.
  - No Gri Sabah → Gri Akşam case appears.
- **Listed over 15 min before, no trip in between: 23.** Examples:
  - 06 DF 8063's ~16:52 listing driving the 17:35: 3.
  - Sarı-Kırmızı 09:40 driven by a vehicle listed 16–33 min earlier: 5.
  - Kahverengi 18:20 driven by a vehicle listed 25–43 min earlier: 3.
- **Listed after the departure time: 14.** Listed 0.1–1.7 min after the departure time, started 0.7–3.2 min after it.
- **Listed 12–15 min before: 10.** Five are 17:05 departures driven from 06 DF 8063's ~16:52 listing (upstream's phantom 17:00).
- **Expected vehicle still in the garage at +3 min, started later: 3.**
- **Returning vehicle expected for an earlier departure: 2.** Sarı-Kırmızı 16:40 trip → 17:35.

## 2. Missed ghost buses

**By line** (R§2; delay = departure time → noticed):

| line | spring | Summer School |
|---|---|---|
| Sarı-Kırmızı | 71 of 2,079 (3.4%), p50 10 min | 31 of 714 (4.3%), p50 10 min |
| Kahverengi | 2 of 480 (0.4%) | – |
| Lacivert | 3 of 400 (0.8%), 15 min | – |
| Mor | 15 of 560 (2.7%), p50 3 min | 1 of 210 (0.5%) |
| Gri Sabah | 5 of 176 (2.8%), 3 min | 1 of 78 (1.3%) |
| Gri Akşam | 0 of 80 | 3 of 39 (7.7%), 3 min |

**By kind of expected vehicle** (R§3; share of departures with that kind that turned out ghost buses):
- **Assigned bus only**: spring 40 of 1,338 (3.0%), Summer School 9 of 421 (2.1%).
- **Returning vehicle only**: spring 51 of 1,259 (4.1%), Summer School 26 of 311 (8.4%).
- **Both**: 5 of 97 and 1 of 49.

**Causes** (R§4; both periods):
- **Returning vehicle unlisted before the window closed: 66** (41 spring, 25 Summer School), noticed p50 10 min.
  - The vehicle's estimate put it back in time, and it did come back. But upstream closed its listing at arrival, and it didn't drive the departure. An untracked vehicle did.
  - Example: 2026-02-18 Sarı-Kırmızı 14:00. 06 FZ 6305 arrived and was unlisted at 14:00:06, then drove the 14:40.
- **Assigned bus in the garage at +3 min, drove nothing in that listing: 34**, noticed at 3 min.
- **Assigned bus unlisted before the window closed: 7.**
- **Assigned bus stayed listed but didn't start: 8.**
  - 06 DN 6789 on 2026-04-29 was listed all day 5.3 km from `a2Metro` (3 missed Sarı-Kırmızı departures).
  - 06 DF 8063 on 2026-06-10 and 06 BR 2698 on 2026-08-17 pulled up to `a2Metro` and went back into the garage right after the +3 min check (`trace.py`).
- **Returning vehicle back after the window closed: 7** (the estimate was too early, or the trip was lost).
- **Returning vehicle in the garage at +3 min: 4.** **Returning vehicle stayed listed without starting: 4.** **Assigned bus drove another line: 1.** **Assigned bus in the garage that drove a later departure: 1.**

## 3. Garage wait and listing offset: the trade-off

Both periods together. "Wrong min" is the minutes shown wrong: call → start for false ghost buses, departure time → call for missed ones (R§6).

| rule | false | missed | false wrong min | missed wrong min |
|---|---|---|---|---|
| **draft: wait 3, offset 8 ± 1** | **174** | **132** | **244** | **1,077** |
| wait 0 | 271 | 132 | 481 | 955 |
| wait 1 | 202 | 132 | 300 | 1,004 |
| wait 2 | 178 | 132 | 257 | 1,064 |
| wait 5 | 172 | 132 | 235 | 1,145 |
| wait 7 | 170 | 132 | 230 | 1,227 |
| offset 8 ± 2 (6–10 min) | 166 | 133 | 233 | 1,080 |
| offset 8 ± 3 (5–11) | 154 | 135 | 217 | 1,093 |
| offset 0–9 | 77 | 137 | 109 | 1,113 |
| offset 7–13 | 164 | 139 | 232 | 1,124 |
| offset 0–13 | 69 | 143 | 103 | 1,157 |
| wait 2, offset 0–9 | 79 | 137 | 120 | 1,098 |
| wait 5, offset 0–9 | 76 | 137 | 102 | 1,185 |

- **The garage wait doesn't fix anything.**
  - It never changes which departures are missed ghost buses, only when the rule notices.
  - Below 3 min it adds false ghost buses from assigned buses that pull out at +1 to +3 min: +28 at 1 min.
  - Above 3 min it removes 2–4 false ghost buses and delays every garage catch.
- **The listing offset fixes most false ghost buses, but only on the early side.**
  - Accepting listings opened 0–9 min before the departure turns 97 false ghost buses into correct calls and adds 5 missed ghost buses (`out/changes.txt`). Those 5 are listings opened 0–7 min before whose vehicle then stayed in the garage, was unlisted, or drove a later departure.
  - Widening the late side (7–13) helps only the 17:05 driven from 06 DF 8063's ~16:52 listing: 17:05 false ghost buses 10 → 3, missed 12 → 15 (R§8).

**Other changes, not asked about, that the causes point to** (R§7; `out/changes.txt` lists every moved departure):

| change (on top of the draft, unless it says C1) | false | missed | false wrong min | missed wrong min |
|---|---|---|---|---|
| returning vehicle loses when unlisted after arriving back | 177 | 132 | 245 | 667 |
| … any expected vehicle loses when unlisted | 198 | 132 | 284 | 587 |
| listed vehicle back from a trip of any line is expected for the next departure, picked by its color | 148 | 135 | 203 | 1,117 |
| … the first departure from the first stop it is nearest to (no color) | 150 | 132 | 211 | 1,077 |
| … the next departure in timetable order (no color) | 147 | 172 | 201 | 1,477 |
| loses when back in the garage later in the window | 174 | 132 | 244 | 1,054 |
| loses when over 1.5 km from the first stop at +3 min | 175 | 132 | 249 | 939 |
| every expected vehicle loses at +5 min if not started | 192 | 132 | 264 | 582 |
| offset 0–9 + returning vehicle loses when unlisted after arriving back | 78 | 137 | 109 | 703 |
| **C1** = offset 0–9 + unlisted after arriving + idle listed vehicle (color) + back in garage later | **52** | **140** | **68** | **720** |
| **C1 without color** (idle listed vehicle by nearest first stop) | **54** | **137** | **76** | **680** |
| C1 + over 1.5 km at +3 min | 53 | 140 | 73 | 581 |
| C1 + loses at +5 min if not started | 72 | 140 | 91 | 495 |
| C1 + 2-min soft state | 8 | 140 | 15 | 741 |

- **Unlisted after arriving back is the strongest single signal on the missed side.**
  - Losing on it moves 65 missed ghost buses earlier for 3 new false ones.
  - Losing on any unlisting instead adds 24 false ghost buses. In 15, an assigned bus's listing closed before the departure time and another vehicle, listed late, drove it. In 6, the assigned bus itself was listed again and drove it.
  - With the 0–9 min offset as well: 78 false and 137 missed ghost buses, wrong minutes 109 + 703.
- **The idle listed vehicle needs a way to pick its departure, but not color.**
  - In timetable order, a Lacivert vehicle back before 19:00 or 20:00 is expected for the Kahverengi departure listed first at that time. That gives 172 missed ghost buses, against 135 with color.
  - Picking by the nearest first stop does about as well as color. See "Tie-breaks without colors" below.
- **Distance at +3 min separates vehicles cleanly** (R§8). Of expected vehicles neither in the garage nor started at +3 min, 22 were over 1.5 km from the first stop and none went on to start the departure. Of those within 150 m, 53 of 82 did.
- **C1 by line** (R§9): Sarı-Kırmızı spring 33 false and 73 missed, Summer School 6 and 33. Mor spring 1 and 15. Every other line has at most 6 of each.

**Tie-breaks without colors** (`out/tiebreak.txt`). Upstream colors are unreliable (map Notes): Gri trips carried Sarı-Kırmızı or Mor colors on summer weekends, and Mor trips carried Lacivert's on 2026-02-12. The rule as measured uses color in two places.

- **(a) Which of two departures due together a listing is assigned.** Color decides nothing here.
  - No listing in scope had two departures in its offset window: 0 of 1,911 listings under 8 ± 1, 0 of 2,073 under 0–9.
  - Vehicles for the shared 19:00 and 20:00 departures are already listed from earlier trips. Only 2 listings in scope opened at 18:45–18:59 or 19:45–19:59, both at 19:47.
  - So every tie-break gives the draft rule's 174 and 132, and C1's 52 and 140.
- **(b) Which departure an idle listed vehicle is expected for.** Color picks the first departure within 60 min that matches the vehicle's color, else the first one.
  - Over 278 idle vehicles (draft rule), 221 came back before a shared 19:00 or 20:00 (Kahverengi and Lacivert). Nearest first stop, the last trip's line and color each named the departure the vehicle drove in 221 of 221.
    - Those ties change no call whichever way they're broken, even left unbroken as neither. In all 221 the vehicle drove its last trip's line again, so it is already expected there as a returning vehicle.
    - They only hurt when the vehicle is expected for both, or for the one listed first.
  - What color really decides is skipping a departure that is due next but starts elsewhere. In 26 of 28 cases, a Lacivert vehicle back at Doğu Yurtlar at 18:17–18:19 or 19:17–19:19 is not expected for Kahverengi at 18:20 or 19:20 from A1 Kapısı, 2 km away. That changes the expected vehicles of 30 covered departures.
  - "The first departure from the first stop the vehicle is nearest to at that departure's time" does the same without color. It differs from color at 6 covered departures.
    - It avoids 3 missed ghost buses, where the color pointed at a line the vehicle didn't drive. Twice a Kahverengi vehicle back at A1 Kapısı at 19:31–19:33 had Lacivert colors and was expected for Lacivert 20:00. Once a Sarı-Kırmızı vehicle back at A2 Metro at 18:19 had Kahverengi colors and was expected for Kahverengi 18:20.
    - It adds 2 false ghost buses, 4 min each: a Sarı-Kırmızı vehicle back at A2 Metro at 17:27 or 18:19 drove 1.5 km to start Mor 17:30 or Kahverengi 18:20 at +4 min.

| idle listed vehicle's departure picked by (both periods) | draft + idle: false | missed | wrong min | C1: false | missed | wrong min |
|---|---|---|---|---|---|---|
| color (as measured) | 148 | 135 | 203 + 1,117 | 52 | 140 | 68 + 720 |
| **first departure from the nearest first stop** | **150** | **132** | **211 + 1,077** | **54** | **137** | **76 + 680** |
| same-time tie: nearest first stop | 148 | 142 | 203 + 1,177 | 52 | 147 | 68 + 775 |
| same-time tie: line of the last trip | 148 | 142 | 203 + 1,177 | 52 | 147 | 68 + 775 |
| same-time tie: neither | 148 | 142 | 203 + 1,177 | 52 | 147 | 68 + 775 |
| same-time tie: both | 146 | 195 | 200 + 1,822 | 50 | 200 | 65 + 1,388 |
| timetable order | 147 | 172 | 201 + 1,477 | 51 | 177 | 66 + 1,075 |

- **Recommendation: drop color from the rule.**
  - (a) Break a tie by the first stop the vehicle is nearest to at the departure time. It costs nothing in these periods, and it named the right departure in all 221 same-time ties of (b).
  - (b) Expect an idle listed vehicle for the first departure, within 60 min of arriving back, whose first stop is the one it is nearest to at that departure's time.
  - Against color, on C1: +2 false ghost buses (+8 wrong min) and −3 missed (−40 wrong min).
  - The same-time-only tie-breaks cost 7 missed ghost buses (+55 wrong min on C1), because they don't skip a departure due elsewhere.

## 4. What a rider sees: is the call good enough from the departure time?

**By minute after the departure time**, over covered departures in their window and not started yet (R§5, draft rule, spring / Summer School):

| time after T | shown as ghost bus: wrong | shown as waiting or due back: wrong |
|---|---|---|
| +0:30 | 13.0% of 1,075 / 10.0% of 259 | 3.7% of 2,607 / 4.9% of 736 |
| +1:30 | 3.2% of 966 / 4.1% of 243 | 20.7% of 463 / 15.9% of 227 |
| +2:30 | 1.4% of 948 / 1.3% of 236 | 55.2% of 174 / 43.9% of 82 |
| +3:30 | 0.9% of 975 / 0.8% of 243 | 72.2% of 90 / 59.6% of 47 |
| +5:30 | 0.4% of 970 / 0% of 241 | 86.7% of 75 / 93.3% of 30 |

- **How often a wrong call is on the map**, anywhere on the network:
  - A false ghost bus: 0.2% of spring service time and 0.1% of Summer School's (first departure → last window close, 1,505 h and 819 h).
  - A missed one (a waiting or due-back vehicle that isn't coming): 0.9% and 0.6%.
  - A rider at one stop sees only the lines through it, so these are upper bounds.
- **Per covered service day**: spring 1.54 false and 1.00 missed ghost buses, Summer School 0.47 and 0.65.
- **How long.**
  - A false ghost bus is shown p50 1.1 min and p90 2.7 min (5.1 / 6.6 min if the map waits for the 60% confirmation). It sits at the first stop, because a ghost bus's estimate is counted from its departure time with the usual late start included.
  - A missed ghost bus is shown as waiting or due back for p50 10 min, the whole window.
  - Of the minutes after T that a departure is shown as waiting or due back, 20.6% (spring) and 23.9% (Summer School) belong to a ghost bus.
- **Under C1** (R§9):
  - Ghost buses shown at +0:30 are wrong 4.0% / 2.9% of the time, and 0.5% / 1.2% at +1:30.
  - Waiting or due-back minutes that are really a ghost bus drop to 16.3% / 10.1%.
- **A soft state until the window closes.**
  - It would remove all 174 false ghost buses: 244 wrong minutes over 151 covered service days, about 1.6 min a day across the network.
  - But all 1,168 correct ghost buses would appear 10, 15 or 20 min late.
- **A soft state for the first 2 min.** It removes 146 of the 174 (C1: 44 of 52), and every correct ghost bus appears 2 min late.

**Recommendation** (the decision is the user's):
- Show a ghost bus from the departure time; the map doesn't need a soft state until the window closes. A wrong ghost bus is rare after the first 2 min and almost always gone within 3.
- If a first-minute flicker at the first stop matters, a 2-min hold removes most of it cheaply. The row would say something like "Departure 17:05, no signal yet".
- Put the effort into the waiting and due-back states instead. They mislead riders for 10 min at a time.
  - Under the draft rule, a departure still waiting at +2:30 min is a ghost bus about half the time.
  - Adopting the 0–9 min listing offset and "a returning vehicle unlisted after arriving back loses" fixes the largest cause on each side. Together: 78 false and 137 missed, wrong minutes 109 + 703, against 174 and 132 with 244 + 1,077.
  - Soften "waiting at the garage" or "due back" once the departure time is 2–3 min past, or take the departure away sooner (far away, back in the garage, not started by +5 min).

## For other tickets

- **13 (start near the first stop).**
  - A strict 150 m rule changes 3 of 4,816 covered departures.
    - Two false ghost buses become correct calls: 2026-04-07 Sarı-Kırmızı 11:00 (06 DV 5326) and 2026-09-11 17:00 (06 DN 6789).
    - One tracked departure becomes a missed ghost bus: 2026-06-01 Sarı-Kırmızı 17:35.
  - On "does the live side use the same rule": a wrong ghost bus lasts p50 1.1 min if the map switches when the vehicle leaves the 150 m radius, but 5.1 min if it waits for the 60% check. So the live switch should happen at leaving the first stop, with the 60% check only confirming.
- **14 (listed vehicle not driving).**
  - Listed vehicles that drive nothing are common: 214 of 1,758 spring listings (12%) and 32 of 522 Summer School listings (6%).
  - The 86 of them assigned a departure caused 52 of the 132 missed ghost buses (R§8).
  - Spring's ~16:52 listing is always 06 DF 8063 (56 weekday listings, 30 drove nothing).
    - Under 8 ± 1 it assigns nothing, so it causes no missed ghost bus.
    - When it then drives the 17:05 (5) or 17:35 (3) without being listed again, the departure is a false ghost bus for about a minute.
  - Three loss conditions the replay supports:
    - unlisted after arriving back (65 missed ghost buses noticed earlier, +3 false);
    - over 1.5 km from the first stop at +3 min (−138 wrong minutes, +1 false; 06 DN 6789 parked 5.3 km away all day on 2026-04-29);
    - back in the garage later in the window (−23 wrong minutes, +0 false).
  - A winter-style extra service by an assigned bus would likely trip the distance check, but no such run is in these periods.
  - If the idle listed vehicle is adopted, pick its departure by the nearest first stop, not color: on C1, 54 false and 137 missed against 52 and 140 ("Tie-breaks without colors").
- **07 (map UX).** The minute-by-minute table above is what a soft-state decision needs. The waiting and due-back rows are the ones that go wrong for long.
- **06 (draft rules).**
  - The listing offset (0–9 min) and the loss conditions would change the draft rules if adopted.
  - The draft rules can drop color: a tie between departures due together can go to the first stop the vehicle is nearest to, and no replayed call changes.

## Caveats

- **Listings are inferred from legacy rows** (330 s split). The new logger closes a listing after 10 s without the vehicle, so a tracker that goes quiet for 1–5 min will open a new listing.
  - The legacy logs have 32–330 s gaps inside listings 92–293 times a month in spring and 10–41 times in Summer School (`out/build.txt`).
  - Live, those re-listings could open "late" (no assignment) or trigger unlisting losses that this replay doesn't see. A live rule may need to treat a re-listing within a few minutes as the same listing.
- **Truth is "a tracked vehicle started it".** A missed ghost bus could also be a departure nobody drove, which the logs can't tell apart. A false ghost bus depends on the start rule: a start is the first row over 150 m out, 20–40 s after the real pull-out (ticket 01), so durations are slightly long.
- **Matching is after the fact** (order-preserving over the whole service day). A live matcher deciding as starts happen could differ in rare cases.
- **Starts before T.** A departure started before its departure time is counted as correctly never shown as a ghost bus.
- **The replay assumes the live side knows instantly** when a listing opens or closes, when a vehicle starts, and where it is. Legacy rows are at most ~31 s apart.
- **Colors.** The rule as measured uses upstream colors, which are unreliable (map Notes).
  - For assigned buses they never decided anything in these periods.
  - In the idle-vehicle change they decide the expected vehicles of 30 covered departures; the nearest first stop does about as well ("Tie-breaks without colors").
  - The start rule (truth) still reads color, to drop mid-route passes and to split Kahverengi from Mor at A1 Kapısı when the departure windows don't. The known bad colors fall outside it: 2026-02-12 is before spring's scope, and on Summer School weekends only Gri runs.
- **Coverage.**
  - Days with no rows are excluded as uncovered (228 departures). Including them would add 228 correct ghost-bus calls.
  - Holes where only one vehicle was listed can't be told apart from a quiet tracker and are not treated as coverage gaps.
- **Two data quirks.** 2026-02-16 is the logger's first day back after the restart week (5 of the 306 errors fall on it). 2026-07-13..14 are excluded.
- **Rider view.**
  - Minutes on the map use the line's all-history median trip duration.
  - Minute-by-minute shares are over the whole network, not per stop.

## Open questions

- Which of the rule changes should v1 adopt?
  - The 0–9 min listing offset, the idle listed vehicle and the loss conditions change what an expected vehicle is. They belong with ticket 14's grilling, or a follow-up to ticket 06's draft rules.
- Soft state for ghost buses (none, 2 min, until window close) and for "waiting" or "due back" after the departure time: ticket 07's call.
- Does the new logger's 10 s listing closure make listings noisier than the legacy 330 s inference? This can only be measured once the new logger runs.
- Why does upstream open 6–8% of fresh listings only 0–7 min before the departure the vehicle drives (`out/build.txt` offset histogram)?
  - Most of those vehicles were already at the first stop or in the garage, so a tracker powering on late is a guess.
  - Nobody has checked this against the vehicles' logs.

## Scripts and outputs

- `q.sh`: read-only psql wrapper (`default_transaction_read_only=on`, SELECT only). The connection string is read from the main checkout's `.env` and never stored.
- `extract.sh` → `extract/rows.csv`: both tables, every row before 2026-09-14 06:00 local. Not committed (gitignored).
- `common.py`: static data, service days, timetables, semester status, garage polygon, distances.
- `build.py` → `extract/state.pkl` and `out/build.txt`: listings, coverage gaps, starts, matching, arrivals. Includes the checks against `presence.py` and ticket 01, and the per-month row-gap table behind the 330 s split.
- `rule.py`: the expected-vehicle rule and every variant as parameters. `strict_start(S)` returns the state under a strict 150 m start rule.
- `causes.py`: the cause of each wrong call.
- `report.py` → `out/report.txt` (sections R§0–R§9) and `out/errors.txt` (one line per wrong call under the draft rule).
- `changes.py` → `out/changes.txt`: departures each rule change moves, with the causes of new errors.
- `tiebreak.py` → `out/tiebreak.txt`: how much upstream color decides, and the draft rule and C1 replayed with color-free tie-breaks.
- `trace.py`: prints where a vehicle was around a departure, for spot checks.

Run in order: `./extract.sh`, `python3 build.py > out/build.txt`, `python3 report.py > out/report.txt`, `python3 changes.py > out/changes.txt`, `python3 tiebreak.py > out/tiebreak.txt`.

- **Timings.** `build.py` takes about 20 s, `report.py` about 10 s (it replays about 60 rule variants), `changes.py` about 2 s and `tiebreak.py` about 5 s.
- **Reuse.** `extract/rows.csv` (940,700 rows, both tables) and `extract/state.pkl` can be reused as is. Both are gitignored, so a fresh checkout has to run `extract.sh` and `build.py` first.
- **Rule parameters** (`rule.DEFAULTS`):
  - `wait`, `tol_lo`, `tol_hi`, `soft`, `deadline`, `far`;
  - `same` ("line" or "fs"), `on_trip`, `multi`, `insample`;
  - `update` (False, True, "both"), `unlist` (False, True, "arrived");
  - `idle`: False, "color", "first" (timetable order), "near_next" (first departure from the nearest first stop), or a same-time tie-break: "all", "none", "near", "last";
  - `tie`, for assigned buses: "color", or "all", "none", "near", "last";
  - `garage_any`.
- **C1** is `dict(tol_lo=0, tol_hi=9, unlist="arrived", idle="color", garage_any=True)`. C1 without color adds `idle="near_next", tie="near"`.

## Next steps

In priority order. None blocks the ticket's resolution.

1. **Re-measure C1's rider view without color** if ticket 14 adopts the idle listed vehicle. R§9 (rider view, by line, causes) and the C1 rows with `far`, `deadline` and `soft` still use color. Swap `C1` in `report.py` for `dict(C1, idle="near_next", tie="near")`.
2. **Rider view per stop**, not network-wide. R§5 shares are upper bounds for a rider at one stop.
3. **After the new logger runs**, re-measure listings under its 10 s closure. Count how many "listed late" re-listings and unlisting losses appear that the 330 s inference hides. This mainly matters for `unlist`.

**Pitfalls and dead ends already tried:**
- Rejected readings:
  - "On a trip" as "not yet arrived at T" (1,510 false ghost buses).
  - Letting the arrival pick the departure (`update="both"`, +29 false).
  - Idle listed vehicles in timetable order (172 missed against color's 135).
  - Same-time tie-breaks for idle listed vehicles (nearest first stop, last trip's line, neither): identical to each other, 7 more missed than color. The skip of a departure due elsewhere is what matters (`idle="near_next"`).
  - Losing on any unlisting (+24 false).
  - Symmetric offset tolerances (±2, ±3) barely help.
- **Cause labels are heuristics** (`causes.py`).
  - "Drove a later departure" compares listing indexes.
  - "Stayed listed, didn't start" lumps together vehicles parked away, pulled out and back, and starts after the window. Use `trace.py` to look at a case.
- **`build.py` has a leftover no-op line** in `detect_starts` (`i = 1 if n else 0` right before `i = 0`). It is harmless.
- **The worktree guard refuses compound Bash commands** that mix `cd`, heredocs and git. Write scripts to files and run them by absolute path.
