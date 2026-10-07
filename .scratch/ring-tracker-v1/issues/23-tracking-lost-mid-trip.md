# How should the map show a tracked bus that loses its tracking mid-trip?

Type: prototype
Status: resolved

## Question

A tracked trip can lose its tracking before it arrives. Its listing closes, or its tracker stops producing fixes. The nightly derivation stores it as **lost**, and as **resumed** if the vehicle is listed again within 15 min, on the line's route, before arriving ([What should the new logger store?](05-logger-storage.md)). Live, nothing says yet what the map does in between.

- **How often.** 1–6% of tracked trips per line lose tracking before they arrive, and Gri Akşam 22% (41 of 184) ([Do today's tracked trips improve ghost-bus estimates?](11-same-day-adjustment.md)).
- **Gri Akşam in Summer School 2026 loses every trip halfway.** Upstream listed those buses in Mor's color and closed each listing at `a1Kapisi`, Mor's first stop. The buses drove the rest of the route untracked and were listed again near `garajlar` before their next departure ([export.py](../assets/gri-aksam-summer/export.py) → [gri-aksam-summer.geojson](../assets/gri-aksam-summer/gri-aksam-summer.geojson)). That is upstream's timetable at work, and upstream won't change, so the pattern can come back whenever upstream colors a gray bus as Mor.
- **When does the map switch?** At the unlisting (10 polls without the plate), after a grace, or once the last fix is some age? A stationary tracker slows to one fix per 300 s and stays listed, and upstream drops a dead one after about 2–5 min ([upstream.md](../../../docs/upstream.md)). So a stale fix alone can't tell a silent tracker from a bus standing still.
- **What does the estimate carry on from?** Unlike a ghost bus, this one has a vehicle, a latest fix and a pace ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)). Which bar holds it: the ghost-bus bar, or the tracked bar by horizon, counted from the last fix ([Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md))?
- **How does it read?** The pin, its sheet ("no signal since 16:52"?) and the stop-sheet rows. What happens when the vehicle is listed again: on the route before arriving, or in the garage?
- **Between fixes.** Fixes come 16–30 s apart while driving. Does a tracked pin stay on its latest fix until the next one, or move along the profile?
- Measure what the prototype needs from the logs: how long lost trips stay unlisted, where they reappear, and how often they are resumed.
- The last prototype is on branch `prototype/waiting-bus-after-departure` and can be extended.

## Answer

**A tracked bus that loses its signal becomes a ghost bus like any other, carried on from its last fix.** Round 2's variant D, "Carry on as a ghost". The prototype is on branch `prototype/tracking-lost-mid-trip`; its README and `checks/` are in [assets/tracking-lost-mid-trip/](../assets/tracking-lost-mid-trip/README.md).

- **Between fixes a tracked pin glides.** It sits where the tracked estimate made at the latest fix puts the bus now: along the route, on the profile stretched by the pace.
- **The switch** comes once the latest fix is over 60 s old or the listing closes, whichever is first. It is the same for every line.
  - A dead tracker's last fix is served for 2–5 min before upstream drops the bus. On lost trips in Aug–Sep 2026 its age reached 216–282 s at the last row. Waiting for the unlisting would show a tracked bus that stopped being there minutes ago.
  - Gri Akşam and Gri Sabah in Summer School 2026 lost their listing at `a1Kapisi` with a fix 0 s old. There the switch is the unlisting.
  - A bus standing still with a working tracker can go over 60 s: 4 of 494 arrived trips in Aug–Sep 2026 did, at 96–156 s. Buses also go silent while moving: 2.9% of trips that weren't lost have a gap over 60 s somewhere. Both show a ghost bus for a minute or two, then a tracked bus again. A ghost that turns back into a tracked bus is fine.
- **It reads exactly like a ghost bus**: the 👻 pin, rows such as "Departure 16:30, no signal. Probably between X and Y" with a range and "most likely", and the ghost sheet (departure, probably between, confidence), as in [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md). There's no plate, no "last seen" and no "no signal since" line.
- **Its estimate** is the tracked estimate made at its last fix, counted down since then, with the range at that horizon ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). It knows where the bus was, so it is at least as good as a ghost bus's estimate from the departure time. It isn't scored on its own.
- **Whether it shows** follows the 30-trip rule, as for any ghost bus ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)). On a line and semester status with under 30 scored trips, which shows no ghost buses, the bus disappears at the switch. Today that is Kahverengi, Lacivert and Gri Akşam out of semester, so Summer School Gri Akşam buses vanish at `a1Kapisi`.
- **When it ends:**
  - A new fix while it is still listed makes it a tracked bus again.
  - Listed again within 15 min of the unlisting, on the route ahead and before arriving, the trip resumes as a tracked bus, by [What should the new logger store?](05-logger-storage.md)'s rule, applied live too.
  - Listed again anywhere else, such as the garage, the trip is over and the ghost goes.
  - The ghost also goes once even the late end of its range has the bus at its last stop.
- **Nightly, the trip is stored as tracked.** A trip that resumed is one trip, and it ends as arrived or lost. A start that loses tracking before it confirms, at its line's 3rd stop, and never resumes isn't a trip: its departure is stored as a ghost bus ([Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md)).

### Why not the others

- **A "Carry on"** had D's switch and glide, but its own faded pin and "No signal since 16:47" rows. A bus without signal doesn't need a look of its own.
- **B "Last seen"** froze the pin at the last fix and dropped the estimates. A Summer School Gri Akşam bus would have sat at `a1Kapisi` for about 25 min.
- **C "Upstream decides"** kept a dead tracker's bus tracked, with confident estimates, for the 4–5 min upstream keeps serving its last fix.

### What the logs say

From `checks/lost_trips.py` over the 6,387 tracked trips (`checks/out/lost_trips.txt`):

- **240 trips were lost** when their listing ended. In semester 1–4% of each line's trips are lost, except Gri Akşam at 10%. Out of semester, Gri Akşam loses 26 of 39, all at about 54% of the route (`a1Kapisi`), and Gri Sabah 10 of 73.
- **What came next**: 149 were never listed again within 3 h. 15 resumed, listed again 6–14 min later (p50 9). 34 came back in the garage, 32–124 min later.
