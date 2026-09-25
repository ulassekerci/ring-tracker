# What happens when live publishes a start that step 5 or step 4 later declines?

Ticket: `issues/24-live-start-declined.md`. Live publishes "departed" at the leave-event, after steps 1–3. Two checks can still decline the start afterwards: step 5, the 60% check (live and nightly), and step 4, the trajectory geometry (nightly only). This note measures how often that happens, what the vehicle does, and when live can know.

Data sources:

- Ticket 08's import: the legacy `ring_history` and `ring_archive` plus the 2026-01-18 backup, one observation per fix, listings split at 330 s, 2-min garage stay. It is read from ticket 19's extract through a symlink (`extract/union/`). No database was opened.
- Service days 2025-09-25..2026-09-13. 12 vehicles, 12,227 leave-events on days with a timetable.
- `data/schedule.json`, `data/semesters.json`, `data/lines.json`, `data/stops.json` and `data/geojson/` (campus and garage polygons), through ticket 18's and ticket 19's code. No web source.

Scripts and saved outputs are in `research/live-start-declined/`. Paths below are relative to it. `§n` means section n of `out/declined.txt`.

- `base.py` loads the import with ticket 19's `load.py`. It asserts ticket 19's numbers before anything else runs.
- `declined.py` imports ticket 18's `starts.py` (`drove_check`, the windows) and ticket 19's `decide()` unchanged. It adds only the live model below and the measurements.

**Status (handoff).** All 9 items are measured. Live publishes 6,416 starts a year. **28 fail step 5 (0.4%)** and **1 more fails step 4**. Every failure is known by 9.4 min after its leave-event, by the first of garage entry, back within 200 m, or the listing closing. None of these three fires on a start that confirms. **11 of the 28 are real trips that lost tracking before 60%**, and nightly stores 10 of their departures as ghost buses. The 40-min cap changes 4 starts on 1 day, and it helps all 4.

## Answers in brief

- **Baseline reproduces** (§ header, asserted). B/live-alt: 6,388 starts / 1 invented / 6,387 of 10,061 departures tracked. C/alt: 6,387 / 0 / 6,387.
  - Opening the live trip at the leave-event, not at the confirm point, gives the same 6,388 / 1 / 6,387 (§0).
- **1. 28 of 6,416 published starts fail step 5, 0.4%** (§1).
  - Sarı-Kırmızı 13, Gri Sabah 0, Gri Akşam 4, Kahverengi 2, Mor 7, Lacivert 2.
  - 21 of 5,343 in semester (0.4%). 7 of 1,073 out of semester (0.7%).
  - Step 4 rejects 1 of the 6,388 that pass step 5, and 0 failures. This is live's 1 invented start.
- **2. After the leave-event, a failure enters the garage (11), comes back within 200 m (2) or loses its listing (15)** (§2).
  - 0 are still out and listed at 25 min.
  - The first of these comes p50 2.8 / p90 7.0 / max 9.4 min after the leave-event.
- **3. The first of the triggers takes back all 28 by 9.4 min; 20 of them after the departure's +3 min point** (§3).
  - 27 are taken back with the departure's window still open.
  - Garage entry and back within 200 m take back 0 starts that later confirm. The listing close can't, by construction.
  - The 25-min trigger never fires first.
- **4. 23 of the 28 departures end as ghost buses** (§4).
  - 2 are started later by the same vehicle, 2 by another vehicle, all after the take-back. 1 had already been driven by the same vehicle.
  - Live and nightly agree on all 28.
  - A failed start's open trip refuses 0 later leave-events.
- **5. When the failure is known, the vehicle is unlisted (15), in the garage (11) or within 150 m of the first stop (2)** (§5).
  - All 15 unlisted ones had their last fix elsewhere on campus. 0 are off campus.
- **6. 11 of the 15 listing-close failures are real trips that lost tracking** (§6, `out/lost_listing.txt`).
  - 8 followed the route past the second stop. 3 were listed again ahead within 15 min.
  - 0 are turn-backs. 3 are unclear, and 1 is off the route.
  - Nightly, 10 of the 11 departures are ghost buses. The 11th was started by another vehicle.
  - The 3 listed again would confirm if step 5 carried on into the next listing.
- **7. A success confirms p50 3.9 / p90 5.1 / max 15.3 min after its leave-event** (§7).
  - Kahverengi is fastest (p50 2.7). Lacivert is slowest (p50 5.4).
- **8. The 40-min cap changes 4 leave-events a year, the same live and nightly, and it lets through real starts** (§8).
  - They are 4 Lacivert starts of 06 DF 8064 on 2026-02-25. Without the cap, that vehicle's never-arrived Sarı-Kırmızı trip from 17:41:16 refuses all 4.
  - 482 of 6,387 nightly trips are unarrived at 40 min. 269 of those still arrive, as late as 51.9 min.
  - The cap never closes a failure's trip: all are closed by 9.4 min.
- **9. Direction at the leave-event does not separate failures from successes** (§9).
  - On the next fix, 21 of 28 failures and 6,253 of 6,388 successes drive away along the route.
  - A rule based on this would hold back 7 failures and 135 successes.
  - The one step-4 rejection: live confirms it at 5.2 min, and the geometry answers at 8.5 min.

## Definitions used

- **Published start.** A leave-event that passes steps 1–3 live. Live shows "departed" from then on.
- **Success / failure.** A published start that passes / fails step 5, ticket 18's `drove_check`, unchanged. Step 5 passes at 60% of the group's farthest-stop distance, within 25 min, in the same listing, before any return within 150 m.
  - The 60% points are Sarı-Kırmızı and gray 1,735 m, Kahverengi 1,321 m, Mor 1,521 m, Lacivert 860 m.
- **The live model.** Live can't wait for step 5, so it opens the sequencing trip at the leave-event.
  - A Lacivert start opens none (ticket 19's live-alt).
  - The trip closes at the first of four moments: garage entry, back within 200 m of its own first stop, its listing closes, or 40 min.
  - Opened at the confirm point instead, the model gives B/live-alt exactly (asserted).
- **Back within 200 m, before the confirm point.** A later fix within 150 m. Or a later fix within 200 m after the vehicle has been over 200 m out.
  - Read naively, "any later fix within 200 m" closes the trip at the very next fix for 96 published starts, 95 of them successes. Their leave-event fix is already 150–200 m out, and so is the next one.
  - After the confirm point it is ticket 05's arrival, as in `drove_check`.
- **Triggers.** (a) garage entry, the first fix of a 2-min stay. (b) Back within 200 m. (c) The listing closes, at its last observation. (d) 25 min after the leave-event. (e) The first of a–d.
  - (a) and (b) are looked for in the same listing.
- **The failure's departure.** The departure of its line group whose window holds the leave-event. One group's windows never overlap. Gray is split into Gri Sabah and Gri Akşam by this departure.
- **+3 min point.** The departure time plus 3 min. A departure with no start is due until then, and a ghost bus after (CONTEXT.md).
- **Percentiles.** p50 and p90 are nearest-rank, taking the upper value on ties (index ⌊p·n⌋ of the sorted list). With n = 2, p50 is the larger value.

## 0. The baseline and the live model

| run | starts | invented | tracked of 10,061 |
|---|---:|---:|---:|
| B/live-alt (ticket 19) | 6,388 | 1 | 6,387 |
| C/alt (ticket 19) | 6,387 | 0 | 6,387 |
| live model, trip opened at the leave-event | 6,388 | 1 | 6,387 |
| live model, trip also closed at the take-back (e) | 6,388 | 1 | 6,387 |

- The live model publishes 6,416 starts: 6,388 successes and 28 failures.
- Garage entry and back within 200 m close 0 successes' trips before their confirm point.

## 1. How many published starts fail step 5

| line | published | failures | % | in semester | out of semester |
|---|---:|---:|---:|---:|---:|
| Sarı-Kırmızı | 3,858 | 13 | 0.3% | 9 of 3,145 | 4 of 713 |
| Gri Sabah | 386 | 0 | 0.0% | 0 of 313 | 0 of 73 |
| Gri Akşam | 188 | 4 | 2.1% | 2 of 147 | 2 of 41 |
| Kahverengi | 638 | 2 | 0.3% | 1 of 613 | 1 of 25 |
| Mor | 788 | 7 | 0.9% | 7 of 594 | 0 of 194 |
| Lacivert | 558 | 2 | 0.4% | 2 of 531 | 0 of 27 |
| **all** | **6,416** | **28** | **0.4%** | **21 of 5,343** | **7 of 1,073** |

- By timetable block: default 24, Semester Break 2026 2, Summer School 2026 2.
- The counts are small. Per-line rates move a lot with one case.

**Step 4 among the step-5 passes: 1 reject a year.**

- 2026-06-10 17:58:19, 06 DN 6789, at `doguYurtlar`, in Lacivert 18:00's window.
- Live confirms it at 5.2 min. The geometry fits Sarı-Kırmızı at 8.5 min, so live shows it for 3.3 min after confirming.
- It is live's 1 invented start. It is the only start in B/live-alt that C/alt doesn't have.
- The vehicle was really driving Sarı-Kırmızı. It was listed again 484 m out of `a2Metro`, so its 17:35 leave-event was never seen (ticket 19 §3).
- Step 4 rejects 0 of the 28 failures.

## 2. What a failure does after the leave-event

The first of these within 25 min. Minutes after the leave-event.

| shape | failures | p50 | p90 | max |
|---|---:|---:|---:|---:|
| enters the garage | 11 | 2.5 | 3.6 | 3.8 |
| back within 200 m | 2 | 1.5 | 1.5 | 1.5 |
| listing closes | 15 | 2.9 | 7.0 | 9.4 |
| none of these by 25 min | 0 | – | – | – |

- The 2 "back within 200 m" came back 0.5 and 1.5 min after the leave-event.
- By line:
  - Sarı-Kırmızı: garage 6, back 1, listing closes 6.
  - Gri Akşam: back 1, listing closes 3.
  - Kahverengi: garage 1, listing closes 1.
  - Mor: garage 4, listing closes 3.
  - Lacivert: listing closes 2.
- The garage runs from `a1Kapisi` reach 1,236–1,300 m before the garage. Mor's 60% point is 1,521 m and Kahverengi's is 1,321 m.
- Every case is listed in `out/failures.txt`: date, leave-event, plate, line, departure, semester, shape, trigger, and where the vehicle was.

## 3. When the failure can be known, per trigger

Each trigger on its own, for the 28 failures. "False" counts successes on which the trigger fires before their confirm point.

| trigger | fires | min after leave-event (p50 / p90 / max) | before +3 | at or after +3 | window open | window shut | false |
|---|---:|---|---:|---:|---:|---:|---:|
| (a) garage entry | 11 | 2.5 / 3.6 / 3.8 | 3 | 8 | 10 | 1 | 0 |
| (b) back within 200 m | 3 | 1.5 / 17.5 / 17.5 | 2 | 1 | 2 | 1 | 0 |
| (c) listing closes | 28 | 9.4 / 45.5 / 98.1 | 3 | 25 | 16 | 12 | 0 |
| (d) 25 min | 28 | 25.0 / 25.0 / 25.0 | 0 | 28 | 0 | 28 | 0 |
| **(e) first of a–d** | **28** | **2.8 / 7.0 / 9.4** | **8** | **20** | **27** | **1** | **0** |

- (e) fires first by: (a) garage 11, (b) back 2, (c) listing close 15. (d) never fires first.
- (c) can't fire before a success confirms: step 5 needs the same listing. (d) fires only when step 5 has already failed. So (e)'s false take-backs are those of (a) and (b): 0.
- The one (e) with the window shut is Kahverengi 20:00 on 2026-06-29, at +12.9 min. Kahverengi's window ends at +10.
- **Before +3, the departure goes back to due. After +3, it goes straight to ghost bus.** That is 8 and 20 cases.
- The leave-event itself comes later for failures. Against the departure time: failures p50 2.0 / p90 8.3 / max 10.5 min; successes p50 1.1 / p90 1.9 / max 10.6.

(e) by line, in minutes:

| line | failures | after the leave-event (p50 / p90 / max) | after the departure time (p50 / p90 / max) |
|---|---:|---|---|
| Sarı-Kırmızı | 13 | 1.5 / 7.0 / 7.0 | 5.0 / 8.2 / 8.8 |
| Gri Akşam | 4 | 0.9 / 1.9 / 1.9 | 3.0 / 4.5 / 4.5 |
| Kahverengi | 2 | 4.4 / 4.4 / 4.4 | 12.9 / 12.9 / 12.9 |
| Mor | 7 | 3.5 / 4.7 / 4.7 | 6.9 / 14.1 / 14.1 |
| Lacivert | 2 | 9.4 / 9.4 / 9.4 | 6.7 / 6.7 / 6.7 |

**The listing close is slow evidence. A stale fix comes first.**

- For the 15 failures (e) takes back at the listing close, the listing's last fix comes p50 0.2 / p90 4.7 / max 5.0 min before the close. Upstream keeps serving a dead tracker's last fix for a while.
- The map already shows a tracked trip as a ghost bus once its latest fix is over 60 s old (CONTEXT.md). For these 15, that moment is p50 1.9 / p90 5.8 / max 7.1 min after the leave-event.

## 4. What the failure's departure ends up as

Who starts the departure whose window holds the failure's leave-event.

| outcome | nightly (C/alt) | live model |
|---|---:|---:|
| no start: ghost bus | 23 | 23 |
| the same vehicle, later | 2 | 2 |
| another vehicle, later | 2 | 2 |
| the same vehicle, earlier | 1 | 1 |

- By line, nightly:
  - Sarı-Kırmızı: 12 ghost buses, 1 same vehicle later.
  - Gri Akşam: 3 ghost buses, 1 same vehicle later.
  - Kahverengi: 1 ghost bus, 1 same vehicle earlier.
  - Mor: 6 ghost buses, 1 another vehicle later.
  - Lacivert: 1 ghost bus, 1 another vehicle later.
- The 4 later starts come p50 3.2 / p90 10.7 / max 10.7 min after the failed leave-event. All 4 come after the take-back (e).
- **The "same vehicle, earlier" case, 2026-06-29, 06 DF 8064.**
  - It started brown 20:00 at 20:01:35 and arrived at 20:08:58.
  - At 20:09:48 it left `a1Kapisi` again, still inside brown 20:00's window. Live published that as a start of brown 20:00.
  - It entered the garage 3.1 min later, then started purple 20:30 at 20:31:39.
- **Refusals by a failed start's trip: 0.**
  - Live's trip rules alone (garage, back, listing close, 40 min) refuse 0 later leave-events.
  - Closing the trip at the take-back (e) as well also refuses 0. The starts stay 6,388 / 1 / 6,387.

## 5. Where the vehicle is when the failure becomes known

At trigger (e).

| where | failures |
|---|---:|
| unlisted | 15 |
| in the garage | 11 |
| within 150 m of the first stop | 2 |
| elsewhere on campus, listed | 0 |
| off campus | 0 |

- All 15 unlisted failures had their last fix elsewhere on campus.
- By line:
  - Sarı-Kırmızı: unlisted 6, garage 6, within 150 m 1.
  - Gri Akşam: unlisted 3, within 150 m 1.
  - Kahverengi: unlisted 1, garage 1.
  - Mor: unlisted 3, garage 4.
  - Lacivert: unlisted 2.

## 6. Listing closes before 60%: real trips or turn-backs?

The 15 failures whose first shape is "listing closes". All 15 lose the listing within 25 min with no garage entry and no return.

- **Real, followed the route.** At least 90% of fixes within 80 m of the line's path, and the last fix at least 50 m past the second stop along the first section.
- **Real, listed again ahead.** The same vehicle is listed again within 15 min, within 80 m of the path, farther along than its last fix, and over 200 m from the first stop.
- **Turn-back.** The last fix is 100 m or more back along the route from the farthest one.

| class | failures | lines |
|---|---:|---|
| real: followed the route past the second stop | 8 | Sarı-Kırmızı 4, Gri Akşam 3, Lacivert 1 |
| real: listed again ahead | 3 | Sarı-Kırmızı 2, Lacivert 1 |
| turn-back | 0 | – |
| unclear: on the route, listing closed before the second stop | 3 | Mor 2, Kahverengi 1 |
| off the route (67% of fixes within 80 m) | 1 | Mor |

- **11 real trips a year lose tracking before 60%.** Step 5 declines them.
- **Nightly, 10 of their 11 departures are ghost buses.** The 11th is Lacivert 18:00 on 2026-06-01, which 06 DF 8064 started at 18:07:56.
- **All 3 listed again ahead would confirm if step 5 carried on into the next listing**, still within 25 min. They would confirm at 15.9, 13.4 and 13.1 min. Their gaps were 5.9, 6.1 and 10.2 min.
- The 8 with no next listing can't be confirmed by any rule based on fixes.
- Evidence is thin for 2 of the 8. 2026-01-09 11:44:00 has 1 fix after the leave-event, which came after a 4.2-min gap. 2025-10-05 has 2 fixes.
- 2026-06-01 17:57:17 (06 DN 6789, Lacivert) is doubtful as a real trip. It reached 808 of 860 m, and another vehicle drove the same departure 10 min later.
- The 3 unclear ones stop 297–571 m out, with 1–3 fixes.

| date | leave-event | vehicle | line, departure | class | fixes | last fix, min | farthest, m | listing close, min | nightly |
|---|---|---|---|---|---:|---:|---:|---:|---|
| 2025-10-05 | 23:32:06 | 06 DF 8063 | Gri Akşam 23:30 | followed | 2 | 0.3 | 505 | 0.3 | ghost bus |
| 2025-10-08 | 23:07:33 | 06 GE 5354 | Mor 23:10 | unclear | 1 | 0.0 | 297 | 0.0 | another vehicle, later |
| 2025-11-27 | 11:01:03 | 06 DV 5326 | Sarı-Kırmızı 11:00 | followed | 8 | 2.0 | 1,182 | 7.0 | ghost bus |
| 2025-12-05 | 22:37:29 | 06 DF 8064 | Mor 22:30 | off the route | 9 | 3.2 | 1,216 | 3.4 | ghost bus |
| 2025-12-09 | 15:41:14 | 06 DV 5326 | Sarı-Kırmızı 15:40 | listed again ahead | 39 | 6.1 | 630 | 7.0 | ghost bus |
| 2026-01-09 | 11:44:00 | 06 DF 8063 | Sarı-Kırmızı 11:40 | followed | 1 | 0.0 | 1,324 | 0.7 | ghost bus |
| 2026-01-09 | 13:02:30 | 06 DF 8063 | Sarı-Kırmızı 13:00 | followed | 3 | 0.9 | 1,346 | 2.8 | ghost bus |
| 2026-01-16 | 15:41:01 | 06 DV 5326 | Sarı-Kırmızı 15:40 | listed again ahead | 17 | 4.6 | 546 | 4.6 | ghost bus |
| 2026-01-17 | 23:31:08 | 06 DN 6789 | Gri Akşam 23:30 | followed | 7 | 1.9 | 1,284 | 1.9 | ghost bus |
| 2026-02-08 | 20:33:36 | 06 DF 8063 | Gri Akşam 20:30 | followed | 4 | 0.7 | 1,181 | 0.9 | ghost bus |
| 2026-02-19 | 18:25:34 | 06 BR 2698 | Kahverengi 18:20 | unclear | 2 | 0.3 | 401 | 4.4 | ghost bus |
| 2026-04-03 | 18:02:01 | 06 DV 5326 | Lacivert 18:00 | listed again ahead | 4 | 2.9 | 689 | 2.9 | ghost bus |
| 2026-06-01 | 17:57:17 | 06 DN 6789 | Lacivert 18:00 | followed | 19 | 4.8 | 808 | 9.4 | another vehicle, later |
| 2026-06-19 | 21:52:12 | 06 DV 5326 | Mor 21:50 | unclear | 3 | 0.6 | 571 | 4.7 | ghost bus |
| 2026-07-27 | 11:30:50 | 06 DF 8064 | Sarı-Kırmızı 11:30 | followed | 4 | 0.8 | 710 | 0.8 | ghost bus |

"Fixes" counts from the leave-event to the listing's last fix. "Farthest" is the farthest distance from the first stop, against the 60% point. Minutes are counted from the leave-event.

## 7. How long a success is unconfirmed

Leave-event to the 60% point, minutes.

| line | successes | p50 | p90 | max | 60% point |
|---|---:|---:|---:|---:|---:|
| Sarı-Kırmızı | 3,845 | 4.2 | 4.9 | 15.3 | 1,735 m |
| Gri Sabah | 386 | 3.3 | 3.9 | 4.8 | 1,735 m |
| Gri Akşam | 184 | 3.2 | 3.8 | 5.2 | 1,735 m |
| Kahverengi | 636 | 2.7 | 3.4 | 4.4 | 1,321 m |
| Mor | 781 | 2.9 | 3.5 | 4.7 | 1,521 m |
| Lacivert | 556 | 5.4 | 6.3 | 8.0 | 860 m |
| **all** | **6,388** | **3.9** | **5.1** | **15.3** | |
| in semester | 5,322 | 4.0 | 5.2 | 15.3 | |
| out of semester | 1,066 | 3.6 | 4.5 | 6.7 | |

- The failures' take-back (e), p50 2.8 / p90 7.0 / max 9.4 min, falls in the same range as the successes' confirm.

## 8. The 40-min cap against trip length

Nightly starts (rule C, alt). Start to arrival, minutes. "Lost" means the trip ended in the garage or unlisted, without arriving.

| line | starts | start → arrival (p50 / p90 / max) | arrived ≤ 40 | arrived > 40 | lost ≤ 40 | lost > 40 |
|---|---:|---|---:|---:|---:|---:|
| Sarı-Kırmızı | 3,845 | 32.1 / 37.4 / 51.0 | 3,551 | 135 | 33 | 126 |
| Gri Sabah | 386 | 38.2 / 43.3 / 51.0 | 247 | 116 | 3 | 20 |
| Gri Akşam | 184 | 36.2 / 40.4 / 51.9 | 125 | 18 | 1 | 40 |
| Kahverengi | 636 | 11.5 / 13.4 / 19.8 | 630 | 0 | 0 | 6 |
| Mor | 781 | 26.8 / 30.6 / 37.8 | 765 | 0 | 3 | 13 |
| Lacivert | 555 | 20.5 / 24.1 / 39.6 | 547 | 0 | 0 | 8 |

- **482 trips a year are unarrived at 40 min.** 269 of them arrive later (Sarı-Kırmızı 135, Gri Sabah 116, Gri Akşam 18). 213 are lost later.
- Gri Sabah's p90 is over 40 min. The cap closes 116 of the 363 Gri Sabah trips that arrive (32%) before they arrive.
- Every trip that arrived after 40 min is listed in §8.

**Does the cap let a leave-event through that would otherwise be refused? Yes, 4 a year, all real.**

| run | with the cap | with no cap | leave-events decided differently |
|---|---|---|---:|
| nightly, C/alt | 6,387 / 0 / 6,387 | 6,383 / 0 / 6,383 | 4 |
| live, B/live-alt | 6,388 / 1 / 6,387 | 6,384 / 1 / 6,383 | 4 |
| live model | 6,388 / 1 / 6,387 | 6,384 / 1 / 6,383 | 4 |

- The same 4 in every run: 06 DF 8064 at `doguYurtlar` on 2026-02-25, at 18:30:52, 19:01:02, 19:31:29 and 20:01:23. All in Lacivert windows. All confirm.
- Without the cap, the same vehicle's Sarı-Kırmızı start at 17:41:16 refuses them. That trip never arrived at `a2Metro` and never entered the garage. Its listing stayed open through all 4, so with no cap its trip stays open too.
- None of the other 481 trips still open at 40 min has a later leave-event that the cap decides.
- The cap never closes a failure's trip. Every failure's trip closes by 9.4 min, at garage entry, back within 200 m or the listing close.
- A Lacivert start opens no trip (live-alt), so it can't refuse anything, capped or not.

## 9. Direction at the leave-event

Test: is the fix within 80 m of the first 1,000 m of the line's first section, and farther along it than the fix before? Two versions:

- "next fix": the first fix after the leave-event, against the leave-event fix.
- "leave-event fix": the leave-event fix, against the fix before it.

| | next fix: failures | next fix: successes | leave-event fix: failures | leave-event fix: successes |
|---|---:|---:|---:|---:|
| on the route, heading away | 21 | 6,253 | 27 | 6,378 |
| on the route, not heading away | 3 | 124 | 0 | 0 |
| off the route | 2 | 10 | 1 | 10 |
| no next fix | 2 | 1 | 0 | 0 |
| **"don't publish unless heading away" holds back** | **7 of 28** | **135 of 6,388** | **1 of 28** | **10 of 6,388** |

- **Direction doesn't separate the two.** The next-fix rule holds back 7 failures and 135 successes. The leave-event-fix rule holds back 1 failure and 10 successes.
- Failures do head out along the route:
  - The garage runs from `a1Kapisi` share the first stretch of Mor's and Kahverengi's route.
  - The real trips that lose tracking are on the route by definition.
- By line, next fix, heading away:

| line | failures | successes |
|---|---|---|
| Sarı-Kırmızı | 9 of 13 | 3,756 of 3,845 |
| Gri Sabah | – | 379 of 386 |
| Gri Akşam | 2 of 4 | 184 of 184 |
| Kahverengi | 2 of 2 | 633 of 636 |
| Mor | 6 of 7 | 756 of 781 |
| Lacivert | 2 of 2 | 545 of 556 |

**Geometry take-back for live/nightly disagreements: 1 a year.** Only 2026-06-10 17:58:19 (§1). Live confirms it at 5.2 min. The geometry takes it back at 8.5 min, 3.3 min later.

## Caveats

- **Listings are inferred.** The import splits listings at 330 s gaps. The new logger closes a listing 10 polls without the plate, about 10 s. Live will have more and shorter listings. Trigger (c) and step 5's same-listing rule may then fire more often live than measured here. Ticket 34 owns this.
- **The listing close is the listing's last observation.** Live closes it about 10 s after upstream drops the plate. Upstream serves a dead tracker's last fix for about 2–5 min before dropping it (`docs/upstream.md`). The (c) moments here already include that.
- **The timetable is taken as truth.** Departures come from `data/schedule.json` and `data/semesters.json`. Ring schedule facts were not checked on the web.
- **12 vehicles and 28 failures.** Per-line and per-semester splits rest on single cases.
- **The real/unclear labels are rules of thumb:** 90% within 80 m, 50 m past the second stop, 100 m for a turn-back. 2 of the 8 "followed" rest on 1–2 fixes.
- **Direction uses only the first 1,000 m of the first section.** Loop lines come back to their first stop, so the full section would snap an incoming fix to its end.
- **This branch's `data/lines.json` predates main's gray stops fix (`bb59188`).** The farthest stops are unchanged (gray `doguYurtlar`, 2,891 m), and first stops are not involved. No number here moves.
- **"Back within 200 m" needed a definition before the confirm point.** The naive one would close 96 trips at their next fix (see Definitions).

## Newly surfaced

- **The garage reaches 23 m past Kahverengi's 60% point.** The garage polygon's far corner is 1,344 m from `a1Kapisi`, and the 60% point is 1,321 m. Before the confirm point, step 5 doesn't stop at garage entry. So a garage run from `a1Kapisi` parked at the far end would confirm as Kahverengi. The farthest seen this year was 1,292 m (2026-06-29).
- **A just-arrived vehicle can start the departure it just drove again.** On 2026-06-29, 06 DF 8064 arrived from brown 20:00 at 20:08:58 and left `a1Kapisi` at 20:09:48, still in the same window. Live published it as brown 20:00. It happened once, and the start failed step 5.
- **Carrying step 5 across a short listing gap would save 3 real trips a year.** This rescues the 3 cases listed again within 15 min (§6). The other 8 real trips have no next listing.

## Scripts and outputs

- `base.py`: loads the import from `extract/union/rows.csv` (a symlink to ticket 19's extract, never written). It caches to `extract/cache.pkl`, which is gitignored. It asserts ticket 19's four runs.
- `declined.py`: the live model and items 0–9. It asserts that the model with the trip opened at the confirm point equals B/live-alt. It runs in about 3 s with the cache and about 70 s without.
  - `python3 declined.py > out/declined.txt`
- `out/declined.txt`: every table above, and the list of trips that arrived after 40 min.
- `out/failures.txt`: the 28 failures, one line each. Date, leave-event, plate, line, departure, semester, shape, the trigger (e) and its minutes, whether the window is open, where the vehicle is, farthest distance against the 60% point, and the nightly outcome.
- `out/lost_listing.txt`: the 15 listing-close failures with the item 6 evidence.
