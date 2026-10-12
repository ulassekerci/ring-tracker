# 61: Lost tracking and blind spots on the map

Status: resolved
Blocked by: 56, 58, 59

## What to build

A tracked bus that stops reporting doesn't freeze or vanish: it carries on as a ghost bus from its last fix. When the whole record goes quiet, every tracked bus does the same.

- **A tracked departure becomes a ghost bus** once its latest fix is over 60 s old or its listing closes. It reads exactly like a ghost bus.
- **Its estimates** are the ones made at its last fix, counted down since then.
- **It becomes tracked again** on a new fix, or when the vehicle is listed again within 15 min on the route ahead.

Example: a bus on the 16:40 Sarı-Kırmızı reports its last fix at 16:52:00.

- **16:53:00**: its pin turns into a ghost pin and carries on along the road. Its rows lead with a range, with no plate and no "last seen".
- **16:55:10, a new fix**: it is tracked again, and the pin moves to where the bus is.
- **Upstream unlists it at 16:57 and lists it again at 17:02 inside the garage**: the trip is over and the ghost bus goes.

Rules and numbers: [part 6](../spec.md#6-live-rules), Lost tracking and Across a blind spot; [part 4](../spec.md#4-derivation), a lost trip that resumes; [part 7](../spec.md#7-the-two-responses-and-the-page), the ghost-bus lines of the live response, The map and The vehicle sheet. Detail: [How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md), [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md), [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md). The look is on branch `prototype/tracking-lost-mid-trip`.

## Acceptance criteria

Lost tracking:

- [x] A tracked departure becomes a ghost bus once its latest fix is over 60 s old or its listing closes. The clock makes the first change, and the response changes then.
- [x] Its estimates are the tracked estimates made at its last fix, each with its range at that horizon.
- [x] In the response it keeps its last fix as the point its estimates count from, and names no vehicle.
- [x] On the page it reads exactly like a ghost bus: no plate and no "last seen", in the pin, the rows and the sheet.
- [x] On a line whose estimates don't show, the bus disappears from the map when it becomes a ghost bus.
- [x] A new fix while still listed makes it tracked again.
- [x] Listed again within 15 min of the unlisting, on the route ahead and before arriving: the trip resumes, tracked.
- [x] Listed anywhere else: the trip is over and the ghost bus goes.
- [x] Once even the late end of its range has the bus at its last stop, the ghost bus goes.
- [x] A listing that ends before its start confirms follows these same rules, and the start isn't taken back.

Across a blind spot:

- [x] The backend acts once the last successful poll is 10 s old, before the logger has written its row. Every tracked bus becomes a ghost bus carried on from its last fix.
- [x] A waiting bus has no pin during a blind spot, while its listing is closed.
- [x] A vehicle listed before and after keeps the departure it was expected for. A listing that a blind spot closes isn't an unlisting, and the new listing assigns nothing by itself.
- [x] Its trip goes on by the rule for a resume: listed again within 15 min, on the route ahead and before arriving.
- [x] A vehicle first seen after the blind spot is expected for nothing.
- [x] A start inside the blind spot counts: the leave-event pairs the vehicle's last fix before the blind spot with its first one after.
- [x] A departure nobody started is a ghost bus on the map.
- [x] Under 10 s without a successful poll, nothing changes on the map.

Together with the earlier tickets:

- [x] Two pins for one bus stay: a ghost bus and the "?" of the vehicle that lost its departure. Nothing hides either.
- [x] A backend restarted during or after a blind spot shows what one that ran through it shows.
- [x] Tests on made-up records cover each way lost tracking ends, and each blind-spot rule.
- [x] Checked in a phone-sized browser window against a local backend: stopping the local logger mid-trip for 40 s turns tracked pins into ghost pins under the upstream banner, and starting it again brings them back.

## Comments

Note for the builder, from building [60](60-continuing-buses.md) on 2026-10-12, as it stands after that day's change:

- **A vehicle on a trip is expected for nothing**, so it is never a waiting bus. `Today.shown` has a vehicle as tracked while its trip is on the map, as waiting when it is expected for a departure otherwise, and as unmatched when neither.
  - So once a trip with a fix over 60 s old is a ghost bus that names no vehicle, its vehicle would be an unmatched vehicle mid-route while still listed: a "?" pin next to its own ghost pin. This ticket has to say what that vehicle is then.
- **`Expected.unlisted` runs for every listing that closes**, one that a blind spot closes too. "A listing that a blind spot closes isn't an unlisting" isn't built.
  - A waiting vehicle, or one that is back, loses its departure at an unlisting.
  - A listing that opens while its vehicle is on a trip decides at its first fix: it assigns nothing if the trip is underway then, and decides afresh if not. `Vehicle.toAssign` in `apps/backend/src/expected/expected.ts` holds that.
- **`Expected` takes a vehicle as on its trip until a fix of its finds the trip arrived, or a new listing's first fix finds it over.** A trip that is over any other way, as "Listed anywhere else: the trip is over" has it, reaches `Expected` only then. The vehicle is expected for nothing meanwhile.

Built on 2026-10-12:

- **The vehicle of a ghost bus that lost its tracking isn't shown**, listed or not: 60's note asked what it is meanwhile. Shown, it would be a "?" on its stale fix beside its own ghost pin, which is a "last seen" with a plate on its sheet. `Today.shown` leaves it out. The "?" of a vehicle that lost its departure is another case, and stays.
- **On a line whose estimates don't show, a ghost bus that lost its tracking still has estimates made at its last fix**, with the line's tracked factors. They decide only when it goes, by the late end of its range at its last stop, as a ghost bus that never started goes by its own range there. The response sends it no stop times. With none made, as with no profile, it goes when it would had it never started. The user should know this one: part 6 says so now.
- **A listing that a blind spot closes isn't an unlisting.** `Expected.unlisted` still runs at every close, and keeps a copy of the vehicle as it was. The blind spot's row comes in the same write as the closes it makes, and puts back each vehicle whose listing closed at its start. The listing that opens at its end assigns nothing: a vehicle on a trip keeps the trip, and one first seen then is expected for nothing. A vehicle put back that upstream doesn't list at the blind spot's end was unlisted in it, and loses its departure at the first row after the listings that open then. With no row after them, as when upstream lists no vehicle then, it keeps the departure until a row comes.
- **A trip across a blind spot ends lost at the close and resumes by the rule for a resume**, as any lost trip does. Meanwhile it is a ghost bus from 10 s after the last successful poll.
- **The page keeps a tracked bus's pin and open sheet across the switch.** The pin is its trip's, so the tracked pin turns into the ghost pin and back. The sheet holds the trip the bus was on, and is that trip's bus's while the vehicle isn't shown. A ghost bus that never started is no trip: once a vehicle starts it, its pin goes and its sheet closes, as before, and a start taken back works the same way. Part 7 says so now. This is my reading of "carries on": the user hasn't said so.
- **A ghost bus's rows and pin count from its last fix.** Its rows at stop passages the fix is past drop as a tracked bus's do, on a line whose estimates don't show too.
- **The check by hand**, at 13:21 against the real upstream, on a copy of `ring_dev` that was dropped after. The local logger caught 06 DF 8063 starting the 13:20 Sarı-Kırmızı, and was stopped at 13:21:34 with the bus's sheet open, at phone size.
  - At 13:21:48 its pin was a ghost pin, the same pin, under "Live positions unavailable right now. Showing estimates." The sheet read "Ghost bus · no signal", with Departure and Confidence, no plate. The "?" pins were gone.
  - The logger was started again at 13:22:15 and wrote a blind spot from 13:21:34 to 13:22:18. Within 6 s the pin and sheet were tracked again, with the plate, and the banner was gone.

Measured on 2026-10-12, after building, on the imported record's 6,649 tracked trips:

- **About 1 trip in 7 shows a ghost bus at least once**: 747 trips have a fix over 60 s old, and 251 trips end lost when their listing closes, mostly mid-trip. The record holds no speeds, and 84% of its rows have no `ago`.
- **Most stale fixes are a bus standing at a stop**, not a lost tracker. Of 1,075 stretches with no new fix for over 60 s, 723 had the bus move under 20 m across them, 650 of them within 40 m of a stop: Doğu Yurtlar 271, Havacılık ve Uzay Mühendisliği 85, İsa Demiray 63, A1 Kapısı 48. Of those at a stop, half are over in 70 s, 90% in 107 s. None was in the garage. The live logger counts a new fix only when `ago` drops or a field changes, so a standing bus goes stale there too.
- **What other rules would do**, on the 210 semester days, all lines together:

  | Rule | Wrong "no signal" for a standing bus | Driving bus shown tracked past 60 s |
  |---|---|---|
  | 60 s everywhere | 3.3 a day, 71 s a day | none |
  | 75 s everywhere | 1.2 a day, 38 s a day | 1.6 a day, 20 s a day |
  | 90 s everywhere | 0.6 a day, 24 s a day | 1.6 a day, 34 s a day |
  | 120 s everywhere | 0.2 a day, 13 s a day | 1.6 a day, 54 s a day |
  | 120 s at a stop, 60 s elsewhere | 0.5 a day, 21 s a day | 0.5 a day, 15 s a day |

  A driving bus shown tracked has the same pin either way, carried on by the same estimates. Its rows read "now" or "N stops away" with the tracked mark instead of "no signal".
- **Decided: 60 s stays for v1.** The user would rather have the flicker than possibly wrong information. The stop rule is in the map's out of scope, for after v1.
