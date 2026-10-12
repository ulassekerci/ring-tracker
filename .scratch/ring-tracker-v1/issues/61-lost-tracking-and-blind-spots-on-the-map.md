# 61: Lost tracking and blind spots on the map

Status: ready-for-agent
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

- [ ] A tracked departure becomes a ghost bus once its latest fix is over 60 s old or its listing closes. The clock makes the first change, and the response changes then.
- [ ] Its estimates are the tracked estimates made at its last fix, each with its range at that horizon.
- [ ] In the response it keeps its last fix as the point its estimates count from, and names no vehicle.
- [ ] On the page it reads exactly like a ghost bus: no plate and no "last seen", in the pin, the rows and the sheet.
- [ ] On a line whose estimates don't show, the bus disappears from the map when it becomes a ghost bus.
- [ ] A new fix while still listed makes it tracked again.
- [ ] Listed again within 15 min of the unlisting, on the route ahead and before arriving: the trip resumes, tracked.
- [ ] Listed anywhere else: the trip is over and the ghost bus goes.
- [ ] Once even the late end of its range has the bus at its last stop, the ghost bus goes.
- [ ] A listing that ends before its start confirms follows these same rules, and the start isn't taken back.

Across a blind spot:

- [ ] The backend acts once the last successful poll is 10 s old, before the logger has written its row. Every tracked bus becomes a ghost bus carried on from its last fix.
- [ ] A waiting bus has no pin during a blind spot, while its listing is closed.
- [ ] A vehicle listed before and after keeps the departure it was expected for. A listing that a blind spot closes isn't an unlisting, and the new listing assigns nothing by itself.
- [ ] Its trip goes on by the rule for a resume: listed again within 15 min, on the route ahead and before arriving.
- [ ] A vehicle first seen after the blind spot is expected for nothing.
- [ ] A start inside the blind spot counts: the leave-event pairs the vehicle's last fix before the blind spot with its first one after.
- [ ] A departure nobody started is a ghost bus on the map.
- [ ] Under 10 s without a successful poll, nothing changes on the map.

Together with the earlier tickets:

- [ ] Two pins for one bus stay: a ghost bus and the "?" of the vehicle that lost its departure. Nothing hides either.
- [ ] A backend restarted during or after a blind spot shows what one that ran through it shows.
- [ ] Tests on made-up records cover each way lost tracking ends, and each blind-spot rule.
- [ ] Checked in a phone-sized browser window against a local backend: stopping the local logger mid-trip for 40 s turns tracked pins into ghost pins under the upstream banner, and starting it again brings them back.

## Comments

Note for the builder, from building [60](60-continuing-buses.md) on 2026-10-12, as it stands after that day's change:

- **A vehicle on a trip is expected for nothing**, so it is never a waiting bus. `Today.shown` has a vehicle as tracked while its trip is on the map, as waiting when it is expected for a departure otherwise, and as unmatched when neither.
  - So once a trip with a fix over 60 s old is a ghost bus that names no vehicle, its vehicle would be an unmatched vehicle mid-route while still listed: a "?" pin next to its own ghost pin. This ticket has to say what that vehicle is then.
- **`Expected.unlisted` runs for every listing that closes**, one that a blind spot closes too. "A listing that a blind spot closes isn't an unlisting" isn't built.
  - A waiting vehicle, or one that is back, loses its departure at an unlisting.
  - A listing that opens while its vehicle is on a trip decides at its first fix: it assigns nothing if the trip is underway then, and decides afresh if not. `Vehicle.toAssign` in `apps/backend/src/expected/expected.ts` holds that.
- **`Expected` takes a vehicle as on its trip until a fix of its finds the trip arrived, or a new listing's first fix finds it over.** A trip that is over any other way, as "Listed anywhere else: the trip is over" has it, reaches `Expected` only then. The vehicle is expected for nothing meanwhile.
