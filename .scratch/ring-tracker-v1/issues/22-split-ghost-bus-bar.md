# Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?

Type: grilling
Status: resolved

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) holds ghost buses to one bar per line and semester status: arrival p90 ≤ 4 min and position p90 ≤ 1.5 km. A cell that misses either half loses both. It shows no ghost-bus pin and no ghost-bus arrival estimates. [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) words that as "running · position unknown", with no mark on the map.

[What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md) found cells that pass one half and fail the other:

- **Gri Sabah out of semester**, all weeks, 59 trips on 14 service days: arrival p90 3.7 min passes, position p90 1,632 m fails.
- **Gri Sabah in semester** sits on both halves: 3.7 min and 1,476 m over all weeks, 3.5 min and 1,417 m on test weeks, 4.2 min and 1,600 m on tuning weeks. A rerun of the replay can flip either half.

Should the two halves decide separately?

- **Arrival passes, position fails.** Does the stop sheet show the ghost bus's row with its range ("10–13 min", "most likely 12 min")? What does the pin do: no pin, or a pin without a spot? What does the ghost bus's own sheet say in place of "Probably between A and B"?
- **Position passes, arrival fails.** Is a ghost pin without arrival estimates worth showing, or does this case get the same answer as a failed bar?
- **Does the choice change the bar itself?** For example, should a looser position bar apply when only the pin depends on it?

## Answer

**No split, and no accuracy bar at all. A line and semester status with at least 30 scored trips shows its ghost buses: the pin, the stop-sheet rows and the ghost sheet together.** One with fewer shows no estimates, ghost or tracked. The replay doesn't score position error, and arrival p90 decides nothing ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). Script and output: [`assets/split-ghost-bus-bar/`](../assets/split-ghost-bus-bar/) (`gri_length.py` → `out.txt`).

### What shows

- **With at least 30 scored trips** in the walk-forward replay of [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md): ghost pins, arrival rows and the ghost sheet, "Probably between A and B" included. A range more than 6 min wide is marked ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).
- **With fewer:** none of them. The row reads "running · position unknown" and "Estimates for Lacivert Ring aren't reliable enough to show", as in [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).
- **Position error decides nothing, and the replay doesn't score it.** How unsure a ghost pin's position is shows in its position range, "Probably between A and B": the stretch of route between the last stop whose range has ended and the first whose range hasn't begun ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). `range.txt` measured another stretch, between where the p10 and p90 curves put the bus. For Gri Sabah out of semester that one holds 73% of true positions, with a median width of 1.7 km. For the other cells with at least 30 trips it holds 68–82%.
- **So the ticket's three cases go away.** There is no state with rows but no pin, or a pin but no rows.

### At least 30 scored trips

- The count is every trip the walk-forward replay scores in the last 365 days, over all weeks. A line and status starts showing at 30 and stops only under 20 ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). The odd/even week split is only for choosing settings. Gri Sabah out of semester has 59 scored trips, 25 of them in even weeks.
- A line and semester status with fewer shows no ghost-bus estimates **and no tracked-bus arrival estimates**: "running · position unknown" for ghost buses, "N stops away" for tracked buses. Live pins always stay.
- Today that is Kahverengi out of semester (18 trips), Lacivert out of semester (17) and Gri Akşam out of semester (29, ghost-bus arrival p90 8.7 min). Every other line and status has 59 or more.
- The thin cells are also where the ranges are least honest. The stretch between the p10 and p90 curves holds 33% of true positions for Lacivert out of semester and 54% for Gri Akşam out, against 68–82% elsewhere ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), `range.txt`).

### What changes

- **Gri Sabah shows ghost buses in and out of semester.** Its arrival p90 is 3.7 min in both, on the profile from [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), and its position p90 is 1,476 m and 1,632 m.
- **Kahverengi, Lacivert and Gri Akşam out of semester lose their estimates** until they reach 30 scored trips.

### Why position is not a bar

All weeks, on the 182-day profile (`out.txt`):

| line and status | length | trip time p50 | arrival p90 | position p90 | m per min | in-sample bound |
|---|---|---|---|---|---|---|
| Kahverengi in | 4.8 km | 12.8 min | 1.7 min (13% of trip) | 639 m (13% of route) | 377 | 1.7 min / 654 m |
| Lacivert in | 8.2 km | 21.9 min | 2.9 min (13%) | 973 m (12%) | 341 | 3.0 / 1,035 |
| Mor in | 11.5 km | 28.5 min | 3.2 min (11%) | 1,243 m (11%) | 394 | 3.1 / 1,234 |
| Sarı-Kırmızı in | 12.6 km | 34.0 min | 3.7 min (11%) | 1,250 m (10%) | 341 | 3.5 / 1,254 |
| Gri Sabah in | 16.6 km | 40.2 min | 3.7 min (9%) | 1,476 m (9%) | 395 | 3.4 / 1,402 |
| Gri Sabah out | 16.6 km | 35.9 min | 3.7 min (10%) | 1,632 m (10%) | 439 | 3.6 / 1,612 |

- **Position error is arrival error times speed.** A ghost bus's position and its arrivals come from the same curve, so one miss shows up twice. Position p90 per minute of arrival p90 is 327–439 m across the lines and statuses. The old bar's own ratio was 375 m/min: fast cells (out of semester, the gray lines) hit the position half first, slow ones (Sarı-Kırmızı and Lacivert in semester) the arrival half.
- **For its size, Gri Sabah is predicted like any other line.** Every line misses by about a tenth of its trip, 8–13% of its trip time and its route length. Kahverengi is the worst of them, but on a 4.8 km route that is 639 m.
- **Gri Sabah fails in metres because it is long.** 15% of its out-of-semester minutes and 25% of its in-semester ones come after minute 30, a stretch shorter lines never drive. Up to minute 30 its position p90 is 1,466 m out of semester and 1,220 m in. After minute 30 it is 2,568 m and 2,015 m.
- **Arrival is not a bar either.** A 4-minute bar is stricter on a long line (10% of Gri Sabah's trip, 31% of Kahverengi's), and the error follows how far the estimate reaches, not the line. A wide range is marked instead ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)).

### Why more history would not help

- **The replay already reaches the limit.** The in-sample bound builds each profile from every trip of the cell within ±30 min, later ones and the trip itself included. For Gri Sabah out of semester it reaches 3.6 min and 1,612 m, against the live rule's 3.7 min and 1,632 m. The other cells with at least 30 trips are within 9% of their bound on position and 15% on arrival.
- **Its error follows how fast the trips run, not how many there are.** The trips got faster through Summer School 2026: a median of 39.8 min in July, 36.3 in August, 34.3 in September. August's profiles held a median of 10.5 trips and reached 1,078 m. September's held 10 and reached 1,730 m, because they leaned on slower earlier trips.
- **The rest is variation between trips.** Gri Sabah out of semester trips take 31–40 min (p10–p90), and nothing tells a ghost bus whether its trip is a slow one.
- **Only recency helps**, and ticket 21 already weighed it: counting only the last 28 days just passes the old position half, at 1,498 m, but makes other cells 8–16% worse.
