# Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?

Type: grilling
Status: resolved

## Question

Live commits a start when the vehicle leaves the 150 m radius, and the map says "departed 20:32" from then on ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). Two checks can still decline the start afterwards: the 60%-of-farthest-stop check within 25 min, and the trajectory geometry at `doguYurtlar`.

The tickets disagree on where the 60% check runs:

- [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md) makes it nightly-only. A vehicle that leaves the radius and turns back to the garage stays a tracked trip live, and only the nightly run declines it.
- [How is a start's line decided without upstream colors?](18-start-line-without-colors.md) has live run it as step 5, and says nothing is published before the confirm point.
- The geometry stays nightly either way. It answers about 4 min after the confirm point, and gets 6 starts a year wrong live.

Questions:

- Does live run the 60% check, and when does it take a start back? When the vehicle enters the garage, at 25 min, or once it can no longer reach 60%?
- When a start is taken back while the departure's window is open, what does the map show? The departure becomes due or a ghost bus by the 3-min rule, and the vehicle a dark "?" or nothing, in the garage. How does the row read?
- How often does it happen, and how long after "departed" does the map find out? Measure on the logs: leave-events that fail the 60% check, per line and year, and the time from the leave-event to when the failure is known.
- The sequencing cap closes an open trip after 40 min live. Does anything the map shows depend on that?

## Answer

**Live says "departed" at the leave-event, and takes a start back only when the bus shows it isn't driving the departure.** Live runs all five steps of the start rule, so it agrees with the nightly run on every start and only learns the answer later. Step 5 changes: a start confirms when its progress along the line's route passes the line's 3rd stop, not at 60% of the farthest stop's distance in a straight line.

Findings:

- How live starts fail, and when: branch `research/live-start-declined` (commit `df28097`), file `.scratch/ring-tracker-v1/research/live-start-declined.md`.
- The 3rd-stop check against the 60% one: branch `research/progress-confirm` (commit `6c26d5f`), file `.scratch/ring-tracker-v1/research/progress-confirm.md`.

Both measure service days 2025-09-25..2026-09-13 on the import from [How do the legacy logs get into the new schema?](08-legacy-import.md).

### The start rule, live and nightly

Steps 1–3 of [How is a start's line decided without upstream colors?](18-start-line-without-colors.md) stay, with one addition. Steps 4 and 5 change.

- **A departure that already has a start isn't a candidate**, unless that start was taken back. A second leave-event in its window is not a start.
  - On 2026-06-29 a bus drove the Kahverengi 20:00 from 20:01, got back, and pulled out again at 20:09. Live showed the departure as departed a second time.
  - The nightly run's one-to-one matching already works this way.
  - It costs one start a year. On 2026-06-01 two buses left for the Lacivert 18:00, at 17:57 and 18:08. The first reached `kkm` and went silent; the second drove the whole loop and is refused. It isn't clear which one drove the 18:00.
- **Step 4, the geometry, runs live too**, as a take-back. It answers about 9 min after the leave-event.
- **Step 5 confirms a start when the bus's progress along its line's route passes the line's 3rd stop**, within 25 min, and before the bus enters the garage or comes back within 200 m of the first stop.
  - The 3rd stops are `boteOutbound` for Sarı-Kırmızı and both grays, `rektorluk` for Kahverengi and Mor, and `kkm` for Lacivert.
  - Progress is the projection from [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md). No fix is needed at the stop: with one fix before it and one after, the start confirms on the later fix.
  - The projection starts at the bus's last fix within 150 m of the first stop, not at the leave-event. Otherwise a leave-event fix that follows a gap is dropped. This saves 2 real starts a year.
  - It follows a trip across a resume: listed again within 15 min, on the route ahead ([What should the new logger store?](05-logger-storage.md)).
  - The garage and back-within-200 m condition is needed. Without it, 2 garage runs from `a2Metro` confirm, when a parked fix lands on the stretch of route beside the garage.
- Live opens the vehicle's sequencing trip at the leave-event. A take-back closes it. A failed start's trip refused no later leave-event in the year.

| step 5 | starts | invented | departures tracked, of 10,061 | leave-event to confirm, p50 / p90 / max |
|---|---|---|---|---|
| 60%, straight line | 6,387 | 0 | 6,387 | 3.9 / 5.1 / 15.3 min |
| **3rd stop, along the route** | **6,393** | **1** | **6,392** | **1.6 / 2.4 / 12.5 min** |

- **It gains 7 real trips** that lost their listing before reaching 60%.
- **It drops 1 false Mor start.** On 2026-04-02 a bus left `a1Kapisi` and drove off campus, up to 1.7 km from Mor's route. A straight-line distance grows whichever way the bus drives, so 60% passed it. Progress along the route only grows while the bus drives the route.
- The 1 invented trip is the 2026-06-01 Lacivert case above.
- Gaps and dropped fixes cost it no real start. None of the 6,384 real starts has a dropped fix before its 3rd stop.

### When live takes a start back

Only on evidence that the bus isn't driving the departure:

- **It enters the garage before the start confirms**: the first fix of a stay of at least 2 min, as in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md). Live knows 2 min after the bus goes in. Without the stay, a stray fix at `kolej`, 22 m from the garage, would take back real starts.
- **It comes back within 200 m of the first stop before the start confirms.**
- **Step 4 rejects it**, whenever that comes. It answers about 9 min after the leave-event, long after the start has confirmed.

That is **13 a year**:

- **10 enter the garage**, a median 2.3 min after "departed" and at most 3.8. So live shows "departed" wrongly for about 4.3 min, at most 5.8. They are 6 Sarı-Kırmızı and 4 Mor.
- **2 come back to the first stop**, 0.5 and 1.5 min after "departed" (Gri Akşam 2025-09-28 20:30, Sarı-Kırmızı 2026-03-13 16:00). In both the same bus departed 1–2 min later.
- **1 is rejected by step 4**, 8.5 min after "departed": the false Lacivert 18:00 on 2026-06-10, a Sarı-Kırmızı bus on Kırmızı whose own 17:35 start was missed.

These are not take-backs:

- **A start whose listing ends before it confirms.** It is usually a real trip whose tracker died. [How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md) handles it live: a ghost bus carried on from its last fix. Nightly, if it never resumes, it isn't a trip, and the departure is stored as a ghost bus. That is 9 a year under the 3rd-stop check, against 15 under 60%. 4 of the 9 lost their listing at `kolej`, before the 3rd stop.
- **25 min without confirming**, with the bus still listed and out of the garage. It never happened in the year: every failure showed itself earlier. Nightly still declines it.

### On the map after a take-back

The departure is as if no vehicle had started it. The rules of [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md) decide the rest. Nothing mentions the turn-back.

- **The row** reads "due" while a vehicle is still expected for the departure, up to +3. Otherwise the departure is a ghost bus, placed as if it had departed on time. The tracked pin goes.
  - 3 of the 10 garage take-backs come before +3 and 7 after, the latest at +14.
- **The bus** follows the expected-vehicle rules:
  - In the garage, it has lost the departure, and garage buses aren't shown. With no other vehicle expected, the departure is a ghost bus at once.
  - Back at the first stop, it hasn't lost anything. The row reads "Bus is waiting at A2 Metro Çıkışı, due to depart now", then "departed 16:00" when it leaves. From +3 it is a dark "?" beside the ghost bus.
  - Rejected by step 4, it has lost the departure and is a dark "?" on the line it is really driving. The departure its missed start belonged to stays a ghost bus. That is two pins for one bus, as already accepted.
- A rider may see "departed", then "due", then "departed" again. A wrong state that corrects itself is fine.
- A start always wins. The same bus, or another, can start the departure again.

### The 40-min sequencing cap

The cap only decides whether a new leave-event can be a start. Nothing on the map depends on it. A tracked trip on the map ends on arrival, under the lost-tracking rules, or when its vehicle starts another trip.

- 482 trips a year are still driving at 40 min, and 269 of them arrive later. Gray trips take a median 36–38 min and up to 52.
- The cap lets 4 real Lacivert starts through on 2026-02-25, behind a Sarı-Kırmızı trip by the same bus that never arrived.

### Rejected

- **Never taking a start back.** A bus that turns back would stay tracked in the garage, and its departure would never show a ghost bus.
- **Taking back every start that fails step 5**, including when its listing ends. The real trips among them would get a ghost bus placed from the departure time instead of from where the bus was last seen.
- **A fraction of the route length** as the confirm point. It loses real trips: 8 at 20% of the route, 30–441 at 30% or more.
- **Getting near a late stop**, instead of progress along the route. Rings come back: Sarı-Kırmızı's second-to-last stop, `garajlar`, is 6 m from the garage. Stops also repeat, and Kırmızı shares 9 with Lacivert.
- **Dropping step 4 for a Lacivert-only rule**: a Lacivert start is taken back after 3 fixes in a row off Lacivert's path, before `teknokent`. It gives the same totals, but it names a line and rests on Lacivert drivers keeping to their path. Applied to every line, it costs 26 real trips. Step 4 only rejects when the fixes fit another line's road.
- **Holding "departed" until the bus heads down the route.** It would hold back 7 failures and 135 real starts.

### Caveats

- Listings are inferred from legacy rows with a 330 s split. The new logger closes a listing about 10 s after upstream drops a plate, so live will see more short listings. More starts will lose their listing before confirming, and more will resume. Following resumes in step 5 matters more there.
- "Real" and "invented" are judged against the timetable and by what the bus did next. There is no ground-truth log of departures.
- The thresholds were chosen on the same year they are measured on.

### Terms

`GLOSSARY.md` now has **Start**. "Leave-event" stays a spec term: the detection detail behind a start.
