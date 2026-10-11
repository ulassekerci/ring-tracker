# 60: Continuing buses

Status: ready-for-agent
Blocked by: 56, 58

## What to build

A bus that is finishing one trip is expected for the next departure it can make, and the rider is told so.

- **On its trip**, the bus is expected for the first departure of the same line it can be back in time for. That departure's row reads "The 14:30 bus should be back by 15:22 to drive it."
- **Once back**, with its trip arrived and upstream still listing it, the bus is expected for the first departure from the first stop it is nearest to, whatever the line. It then reads like a waiting bus.

Example: the 14:30 Gri Ring Sabah is on its trip at 15:10, and the profile puts it at its last stop at 15:22.

- **15:10**: the 15:30's row reads "The 14:30 bus should be back by 15:22 to drive it." The bus has no ⏱ pin: its pin is its trip's tracked pin.
- **15:22**: the bus arrives. It is waiting at A2 Metro Çıkışı with a ⏱ pin, and the row reads "Bus is waiting at A2 Metro Çıkışı, departs at 15:30."
- **15:30, still on its trip instead**: the 15:30 is due, and its row reads "The 14:30 bus is on its way back, due to depart now."

Rules and numbers: [part 6](../spec.md#6-live-rules), the Continuing bus lines of Expected vehicles; [part 7](../spec.md#7-the-two-responses-and-the-page), The map and the Due and Not departed yet rows of The stop sheet. Detail: [How often does the expected-vehicle rule get ghost buses wrong?](10-expected-vehicle-accuracy.md), [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md), [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md). The look is on branch `prototype/waiting-bus-after-departure`.

## Acceptance criteria

On its trip:

- [ ] A bus on a trip is expected for the first departure of the same line it can be back in time for.
- [ ] Its return is its start plus the line's median trip duration in that semester status, taken from departures within ±30 min. It is in time if that is before the departure's window closes.
- [ ] Only this rule says what a vehicle on a trip is expected for: starting a trip drops any other departure a listing assigned the vehicle, which is not a loss.
- [ ] A listing that opens while its vehicle is on a trip assigns nothing.
- [ ] A continuing bus still on its trip that upstream unlists keeps the departure it is expected for.
- [ ] A bus that reaches its trip's last stop after the time of the departure it is expected for keeps that departure.

Once back:

- [ ] "Back" means its trip arrived and upstream still lists it. A trip that ended lost is not "back".
- [ ] On each fix, the bus is expected for the first departure after its return from the first stop it is nearest to then, whatever the line.
- [ ] A departure whose time has passed is never chosen. With none to choose, the vehicle is expected for nothing.
- [ ] The choice is fixed at the departure's time. One departure only: the vehicle starts it or loses it.
- [ ] A change of choice before then is not a loss.

The page:

- [ ] A continuing bus still on its trip has no ⏱ pin.
- [ ] Under "Not departed yet", its departure's row reads "The 14:30 bus should be back by 15:22 to drive it." The time is the likely time at the last stop of the trip the bus is on.
- [ ] On a line whose estimates don't show, that sentence is left out.
- [ ] A due row reads "The 14:30 bus is on its way back, due to depart now."
- [ ] Once the bus is back, the row reads like a waiting bus's, by where the bus is. Another line's departure time is never shown.
- [ ] Tests on made-up records cover both phases, a bus that is back late, a change of choice, and a restart in each phase.
- [ ] Checked in a phone-sized browser window by feeding a recorded weekend day through a local logger's tables.

## Comments

Note for the builder, from building [56](56-assigned-buses-waiting-and-due.md) on 2026-10-11:

- **A vehicle on a trip can be expected for a departure by a listing today.** 56 left it so, and the user chose on 2026-10-11 to settle it here: the first two criteria under "On its trip", and the same in part 6.
  - **A vehicle that starts another departure than the one a listing assigned it** stays expected for the assigned one until +3. `Expected.started` makes only the other vehicles lose a departure.
  - **A listing that opens during a trip assigns as any other does.** `Expected.listed` doesn't ask whether its vehicle is on a trip.
  - Meanwhile the vehicle is tracked and the response names it in `expected`. So the departure reads "due" from its time, and its rows say nothing about a bus when that vehicle is the first named.
- **`Expected` doesn't know that a vehicle is on a trip.** It holds the start that stands on each departure, and a start stands after its trip has ended.
- **A start that is taken back was no trip**, so the departure a listing assigned would be the vehicle's again, as it is today. That is how 56's builder reads it: the user hasn't said so.
- **In the whole imported record**, 2025-09-25 to 2026-10-10, as one `Today` given a read every 10 s. 6,689 starts.
  - **A waiting vehicle started another departure once.** 06 DN 6789 on 2025-10-06, expected for the 18:40 Kahverengi, started the 18:30 Lacivert at 18:40:34. The 18:40 read "due" until 18:43. The stored trips have it as a ghost bus.
  - **14 times a listing that opened during a trip assigned its vehicle a departure.** 12 times it was a later departure of the line the vehicle was driving. In 8 of the 14 the vehicle went on to wait for that departure.
  - **Twice it was another line's**: the 18:20 Kahverengi, for a vehicle on the 17:35 Sarı-Kırmızı on 2025-11-25 and for one on the 18:00 Lacivert on 2026-04-03. Another vehicle drove it both times.
  - **A due row said nothing about a bus 4 times**, for 360 s in all.
