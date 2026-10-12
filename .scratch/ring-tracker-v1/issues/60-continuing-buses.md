# 60: Continuing buses

Status: resolved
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

- [x] A bus on a trip is expected for the first departure of the same line it can be back in time for.
- [x] Its return is its start plus the line's median trip duration in that semester status, taken from departures within ±30 min. It is in time if that is before the departure's window closes.
- [x] Only this rule says what a vehicle on a trip is expected for: starting a trip drops any other departure a listing assigned the vehicle, which is not a loss.
- [x] A listing that opens while its vehicle is on a trip assigns nothing.
- [x] A continuing bus still on its trip that upstream unlists keeps the departure it is expected for.
- [x] A bus that reaches its trip's last stop after the time of the departure it is expected for keeps that departure.

Once back:

- [x] "Back" means its trip arrived and upstream still lists it. A trip that ended lost is not "back".
- [x] On each fix, the bus is expected for the first departure after its return from the first stop it is nearest to then, whatever the line.
- [x] A departure whose time has passed is never chosen. With none to choose, the vehicle is expected for nothing.
- [x] The choice is fixed at the departure's time. One departure only: the vehicle starts it or loses it.
- [x] A change of choice before then is not a loss.

The page:

- [x] A continuing bus still on its trip has no ⏱ pin.
- [x] Under "Not departed yet", its departure's row reads "The 14:30 bus should be back by 15:22 to drive it." The time is the likely time at the last stop of the trip the bus is on.
- [x] On a line whose estimates don't show, that sentence is left out.
- [x] A due row reads "The 14:30 bus is on its way back, due to depart now."
- [x] Once the bus is back, the row reads like a waiting bus's, by where the bus is. Another line's departure time is never shown.
- [x] Tests on made-up records cover both phases, a bus that is back late, a change of choice, and a restart in each phase.
- [x] Checked in a phone-sized browser window by feeding a recorded weekend day through a local logger's tables.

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

Built on 2026-10-12:

- **What a vehicle on a trip is expected for is decided at its start**, in `Expected.started`: the first later departure of its line whose window closes after its start plus the trip duration. What it was expected for before is dropped there, which is no loss.
  - **The trip duration** is the median of how long the past trips the departure's profile is made of took from start to arrival. The predictor's history carries that for each trip, so nothing more is read from the tables.
  - **The user should know**: those are the profile's trips, so with fewer than 8 within ±30 min it is of the 8 nearest, where the criterion says ±30 min. Part 6 says so now.
  - **With no past trip that arrived**, the vehicle is expected for nothing while on its trip: 101 of the record's 6,677 starts. Those are a line's first days in a semester status.
  - **Nothing caps how far ahead the departure is**, and the user should know this one too. A trip before a gap in the timetable is expected for the first departure after the gap. 119 of 6,119 were over 60 min after the start, 119.7 min at most. Its row then says the bus should be back an hour or more before the departure's time.
  - **The return can be after the departure's time**, up to the close of its window, 9.9 min after at most in the record. So the 12:40's row can read "The 12:00 bus should be back by 12:41 to drive it."
  - **It is decided once.** A nightly run that finishes during the trip changes nothing in a running backend, and a backend that restarts after it decides anew for every start of the day. Part 6 says so now.
- **A start that is taken back was no trip.** The vehicle is as it was before the start: expected for what its listing assigned or what it chose once back, unless another vehicle has started that since. 56's builder read it so, part 6 says so now, and the user hasn't said so.
- **A listing that opens while its vehicle is on a trip waits for its first fix.** If the trip is underway then, the listing assigns nothing. If the trip stayed lost, or its start was taken back, it assigns as any listing does. Until that fix the vehicle is as it was.
- **A vehicle that upstream unlists on its trip keeps its departure**, and the response names only listed vehicles, so the departure names nobody until the vehicle is listed again. The user should know these.
  - **Upstream unlists most vehicles around the end of a trip** and lists them again about 8 min before their next departure. Of the 6,119 times a vehicle on its trip was named for a departure, 2,712 ended with the vehicle unlisted and 2,814 with its start of that departure.
  - **If the trip doesn't resume, the listing the vehicle comes back with decides afresh.** One that opens more than 9 min before the kept departure assigns nothing, and the vehicle isn't back, since its trip ended lost. So that departure is a ghost bus at its time while its vehicle stands listed by the first stop, an unmatched vehicle. It can still start it. I didn't count how often.
  - **A trip lost in the garage is over**: see After the review.
- **Back late.** A vehicle that reaches its trip's last stop after its departure's time and within 3 min of it keeps the departure: it is a waiting bus, and its row reads "due to depart now".
  - **The user should know**: one still on its trip 3 min after the time has lost it. Arriving after that, it is back and is expected for the next departure from that first stop, while the one it lost is a ghost bus. A vehicle that wasn't expected for a departure and is back after its time is expected for the next one too, since a departure whose time has passed is never chosen.
  - **52 times in the record a vehicle that was back started a departure whose time had passed**, its window still open, while named for a later one. On 2025-09-29 06 GE 5351 was named for the 11:00 Sarı-Kırmızı when it started the 10:40 at 10:43. From its start both read right.
- **Once back**, each fix of the vehicle says what it is expected for.
  - "After its return" is after the fix's time: a departure at the fix's own second isn't chosen.
  - The first fix at or after the departure's time fixes the choice. From there the vehicle starts it or has lost it 3 min after, and is expected for nothing more until it finishes a trip or is listed anew.
  - A chosen departure that another vehicle has started is lost at once. The record has none.
- **The loss 3 min after the time is read from the time asked of**, and `Expected.advance` is gone. What `Expected` holds is as the rows alone leave it, so a row read late and a backend started later show the same.
- **The page.** The response has no new field: a row's continuing bus is the first vehicle in `expected`, when a tracked departure of the row's line names it.
  - The right of the row keeps its time: "9 min · departs 20:30", or "departs 20:30" with no minutes to lead with.
  - "Back by" is to the nearest minute, as a likely time reads.
  - The due sentence reads on a line whose estimates don't show too. Only "should be back by" is left out there.
  - A row says nothing about a bus that is on a trip of another line. The rules name none.
- **In the whole imported record**, 2025-09-25 to 2026-10-10, as one `Today` a day given a read every 10 s, against the commit before.
  - **A start's departure named its vehicle on the read before 6,247 times of 6,696**, and 3,333 times before. The naming began on a trip 2,814 times, after a trip 2,481 and at a listing 952. Before: 5, 2,376 and 952.
  - **397 starts were by a vehicle no departure named**, and 3,362 before. 171 had lost a departure that day, 125 were back from a trip, 80 hadn't driven that day, 20 weren't listed on the read before, and 1 was on a trip of another line.
  - **52 were by a vehicle named for another departure**, and 1 before. All were back from a trip, as under Back late above: 51 were named for a later departure of the line they started. The other was the 1 before: 06 DN 6789 on 2025-10-06, named for the 18:40 Kahverengi, started the 18:30 Lacivert.
  - **At a start**, 6,677 of them: 6,119 were expected for a later departure, 101 had no past trip that arrived, and 457 had no later departure of the line to be back for. It was the line's next departure 3,102 times and the one after it 3,017.
  - **The departure's time was 38.9 min after the start at the median**, 52.2 at the 90th percentile and 118.8 at the 99th. The expected return was 6.3 min before it at the median and 15.1 at the 90th.
  - **Who drove it.** The user should know this one. Of the 6,015 departures a vehicle on its trip was named for, the named vehicle started 3,574, another vehicle 1,673, and nobody 768.
  - **How the 6,119 namings ended**: the vehicle started the departure 2,814 times, upstream unlisted the vehicle 2,712, another vehicle started the departure 322, it became a ghost bus 258, the vehicle was expected for nothing while listed 11, and for another departure 2.
  - **A departure was due with its bus still on its trip 672 times**, 60,170 s in all, and 7 times and 670 s before. Another vehicle started it 317 times, it became a ghost bus 235, the bus started it within the 3 min 77, and upstream unlisted the bus 43. 93 of the buses that lost it so started it afterwards.
  - **A departure was due and named no vehicle 124 times**, 21,130 s in all, and the user should know: its vehicle was unlisted on its trip and kept it. Its row reads "now · due 12:40" with nothing under it, and unless a vehicle starts it, it is a ghost bus 3 min after its time, where it would be one at its time.
  - **"Should be back by" was on 6,137 rows**, for 10,374,070 s of their 10,473,160 s. The rest had no estimates to say it with. Before, 15 rows named a bus on its trip.
  - **Once back**, 6,176 arrivals: 290 had nothing to choose at first, 79 choices changed, 8 of them to nothing, and 2,996 were fixed at the departure's time. A choice was 17.3 min before its departure's time at the median, 26.1 at the 90th percentile and 75.8 at the 99th.
  - **The 5 choices over 90 min ahead** were 06 DF 8064's on 2026-06-09 between 15:33 and 15:58, by turns the 18:20 Kahverengi and the 18:00 Lacivert.
  - **The review's change for a trip lost in the garage** changed none of these numbers.
- **Memory and time**, against the commit before, on the local record.
  - **A backend's first read**, at 23:00 on 2026-10-09, 3 runs each way: the heap is 29.8 MB once the day is loaded, and was 29.7 MB. Peak memory was 202 to 207 MB, and 202 to 206 MB before. Loading the day took 0.71 to 0.81 s, and 0.72 to 0.85 s before.
  - **One `Today` given 2026-10-08**, 8,640 reads, 3 runs each way: the heap after a collection at each hour went from 40.1 MB to 42.4 to 42.6 MB at the day's end, and to 42.2 to 42.4 MB before. The day took 12.5 s, and 12.2 s before.
  - **The whole record in one process**: the heap after a collection at each 30th day was 34.3 to 39.8 MB over 2 runs and didn't grow, and 33.5 to 38.4 MB before. The script's own counts are in that, and it holds more of them now.
  - **Held more**: one number for each of the history's 6,646 past trips, and for each vehicle of the day its trip and what it was expected for before it.
- **In the browser**, 375 × 812, against a throwaway copy of the local Postgres, with a recorded day's rows copied in second by second and the backend's clock set to that day.
  - **Saturday 2026-05-16**, 06 DF 8064 on the 11:30 Gri Ring Sabah. At 11:46 the 12:30's row read "44 min · departs 12:30" and "The 11:30 bus should be back by 12:10 to drive it." under "Not departed yet". The bus had its trip's tracked pin and no ⏱ pin. At 12:11 the row read "back by 12:13".
  - **Back at 12:12:42**: "Bus is on its way to A2 Metro Çıkışı, departs at 12:30." with a ⏱ pin, and at 12:13:03 "Bus is waiting at A2 Metro Çıkışı, departs at 12:30."
  - **Wednesday 2026-10-07**, Sarı Ring at 12:38: "2 min · departs 12:40" with "The 12:00 bus should be back by 12:41 to drive it.", and "22 min · departs 13:00" with "The 12:20 bus should be back by 12:55 to drive it."
  - **At 12:40:01**: "now · due 12:40" and "The 12:00 bus is on its way back, due to depart now." At 12:40:32 the bus was back late and kept the 12:40: "Bus is on its way to A2 Metro Çıkışı, due to depart now." with a ⏱ pin.
- **Tests**: `apps/backend/src/backend.test.ts` has 18 new tests on made-up records: the departure a start continues to, a return just as a window closes, a line with no arrived past trip, a start taken back, a listing during a trip, an unlisting during a trip, a trip lost in the garage both ways round, a bus still on its trip at its departure's time, a bus back late, the choice once back with a change of choice and none left, the choice fixed, a trip that ended lost, an arrival read late, and a restart in each phase.
  - Two earlier tests say the new rule: a trip's arrival has its vehicle back, and a vehicle that starts another departure than its listing's is no longer expected for that one.
  - `apps/web/src/App.waiting.test.tsx` has the two sentences, no ⏱ on the row or the bus, the line whose estimates don't show, and the row once the bus is back.
  - The helper `drivesThe0900` had its confirming fix 1,200 m along, more than 30 m/s ahead of the fix before it, so that fix wasn't kept. It is 995 m along now.
- **After the review**:
  - **A vehicle whose trip was lost in the garage was still held to be on it.** A later unlisting then kept the departure, which read "due" for 3 min with no vehicle named, where it is a ghost bus. `Trips` tells `Expected` now, through `lostInGarage`: the vehicle is on no trip and isn't back, keeps the departure while upstream lists it, and has lost it once it is both in the garage and unlisted, whichever came first. An all-day backend sees the garage first and a restarted one the unlisting, and two tests have them show the same. Part 6 says so now.
  - **Part 6's line on a nightly run** said the departure doesn't change, which a restarted backend doesn't keep. It says both now.
  - **Names**: the page's sentences are `continuingBus` and `dueContinuingBus`, where one was `dueBack`, a term the glossary avoids. In `Expected`, `toAssign` was `listing`, which held no listing, `choosing` was `back`, and `outOfTime` was `isLate`.
  - **Said once now**: the lowest of a list, `least`, in three places of `Expected`, and a time to the nearest minute, `formatNearestMinute`, for a likely time and "back by".
  - **Left as they are**: `Vehicle` holds its phase in optional fields, and `observed` does a listing's first fix, an arrival and a choice in turn. Each reads in the order the rules give, and splitting them would spread one vehicle's fix over several places. The page has no test of a bus that is back and chosen for another line: it can't tell that bus from a waiting one, and the backend's test has the choice.

Changed on 2026-10-12, after the user asked how a bus on a trip is known to drive the next departure. Nothing upstream says so: it was counted from how long the line's trips take, and named the vehicle that then started the departure 3,574 times of 6,015. The user: a guess that is wrong about half the time isn't worth showing, and nothing needed it.

- **A vehicle on a trip is expected for nothing.** `Expected.started` leaves it on its trip with no departure. `continuesTo`, the trip duration, the predictor's `tripDuration` and the history's `took` are gone.
  - **No longer hold**: "What to build"'s first bullet. Under "On its trip", the first criterion, the one on a continuing bus that upstream unlists, and the one on a bus that reaches its last stop after its departure's time. Under "The page", the first four. In the note above, everything on the departure a start continues to, on a vehicle unlisted on its trip, on Back late and on the page's two sentences.
  - **Still hold**: starting a trip drops the departure a listing assigned, a listing that opens during a trip assigns nothing, a start taken back was no trip, every criterion under "Once back", and the loss 3 min after the time being read from the time asked of.
- **A vehicle that upstream unlists on its trip keeps nothing**, so `Vehicle.unlisted` and `Trips`' `lostInGarage` are gone, and no departure is due with no vehicle named: 0 in the record, where 124 were.
- **A bus that is back after a departure's time** is expected for the next departure from that first stop, where one back within 3 min kept the passed one. It can still start the passed one while its window is open, and is expected for nothing then.
  - **182 starts in the record were so**, and 52 before. All were by a vehicle back from a trip that started an earlier departure than the one it was named for, 181 of them of the same line. The start was 1 to 10 min after its departure's time, 3 at the median.
  - **The user should know**: for that minute or so the later departure's row reads "Bus is waiting at A2 Metro Çıkışı, departs at 11:00." while the bus is about to start the 10:40, which reads as a ghost bus until it does.
- **The page is as before this ticket**: no "should be back by", no "on its way back", and `continuingBus`, `dueContinuingBus`, `formatNearestMinute` and the row's `continuing` are gone. A bus that is back reads like a waiting bus, as an assigned bus does.
  - Not checked in the browser again: the page's files are those of the commit before this ticket.
- **In the whole imported record**, the same way as above.
  - **How often the once-back naming is right.** 3,818 departures named a vehicle that was back from a trip. The named vehicle started 3,129 of them, another vehicle 460, and nobody 229.
  - **On the last read before the departure's time**, 2,849 departures named one: the named vehicle started 2,837, another vehicle 6, and nobody 6. A listing's naming, for comparison: 3,479 departures, 3,352 by the named vehicle, 12 by another and 115 by nobody.
  - **How the 3,925 once-back namings ended**: the vehicle started the departure 2,842 times, upstream unlisted it 849, it started an earlier departure 181, it became a ghost bus 25, it was expected for another departure 19, for nothing while listed 8, and another vehicle started the departure once.
  - **How long they were in the response**: 1,407,460 s in all, 1,342,040 s of it in namings that ended with the vehicle starting the departure, which is 95%. A listing's namings: 1,497,250 s of 1,627,030 s, 92%.
    - One that upstream's unlisting ended lasted 30 s at the median and at the 90th percentile, and 690 s at most: 27,280 s in all.
    - One that ended with the vehicle starting an earlier departure lasted 110 s at the median, 150 s at the 90th percentile and 250 s at most: 20,380 s in all.
    - The 25 that became a ghost bus lasted 340 s at the median: 9,300 s in all.
  - **A start's departure named its vehicle on the read before 6,170 times of 6,696**, 6,247 with the vehicle on its trip named and 3,333 before this ticket. The naming began at a listing 3,328 times and once back 2,842.
  - **344 starts were by a vehicle no departure named**, 397 with the vehicle on its trip named. 139 were back from a trip, 104 had lost a departure that day, 80 hadn't driven that day, 20 weren't listed on the read before, and 1 was on a trip of another line.
  - **Once back**, 6,405 arrivals: 394 had nothing to choose at first, 79 choices changed, 8 of them to nothing, and 2,767 were fixed at the departure's time. A choice was 8.1 min before its departure at the median, 20.9 at the 90th percentile and 90.8 at the 99th. 63 were over 90 min ahead: a bus back before a gap in its first stop's timetable is expected for the first departure after the gap. 54 of them were for the Mor, as on 2026-07-16 at 18:56 for the 20:30 and at 20:55 for the 22:30.
- **Memory**, in that run: the heap after a collection at each 30th day was 34.5 to 40.7 MB and didn't grow, and peak memory 368.1 MB, against 34.3 to 39.8 MB and 368.0 MB with the vehicle on its trip named. `Expected` holds less than it did: no number for each past trip, and for a vehicle on a trip its trip and what it held before it.
- **Tests**: `apps/backend/src/backend.test.ts` has 4 for the new rule in place of 12: a vehicle on a trip is expected for nothing, a listing that opens during a trip assigns nothing, a bus back after a departure's time that starts it, and a restart during a trip. The once-back tests are as they were. `apps/web/src/App.waiting.test.tsx` is as before this ticket.
- **Part 6, part 7, the glossary's Continuing bus and the note on [61](61-lost-tracking-and-blind-spots-on-the-map.md)** say the new rule.
