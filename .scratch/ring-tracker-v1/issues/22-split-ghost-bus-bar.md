# Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?

Type: grilling
Status: open

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) holds ghost buses to one bar per line and semester status: arrival p90 ≤ 4 min and position p90 ≤ 1.5 km. A cell that misses either half loses both. It shows no ghost-bus pin and no ghost-bus arrival estimates. [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md) words that as "running · position unknown", with no mark on the map.

[What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md) found cells that pass one half and fail the other:

- **Gri Sabah out of semester**, all weeks, 59 trips on 14 service days: arrival p90 3.7 min passes, position p90 1,632 m fails.
- **Gri Sabah in semester** sits on both halves: 3.7 min and 1,476 m over all weeks, 3.5 min and 1,417 m on test weeks, 4.2 min and 1,600 m on tuning weeks. A rerun of the replay can flip either half.

Should the two halves decide separately?

- **Arrival passes, position fails.** Does the stop sheet show the ghost bus's row with its range ("10–13 min", "most likely 12 min")? What does the pin do: no pin, or a pin without a spot? What does the ghost bus's own sheet say in place of "Probably between A and B"?
- **Position passes, arrival fails.** Is a ghost pin without arrival estimates worth showing, or does this case get the same answer as a failed bar?
- **Does the choice change the bar itself?** For example, should a looser position bar apply when only the pin depends on it?
