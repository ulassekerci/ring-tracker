# Should the projection follow a bus through a turnaround?

Type: grilling
Status: open

## Question

[Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md) found
the geometry is fine and the projection is not: its forward-only search window
`[s_prev - 50, s_prev + max(400 m, 30 m/s * dt)]` leapfrogs a turnaround onto the return leg, and then
drops every fix on the stretch the bus is actually driving. 96.7% of the fixes the 80 m filter threw
away are good fixes sitting p50 2 m from the path. What should the rule be?

- **Keeping `s` monotonic is what breaks it.** A bus on an out-and-back really does go back down the
  route. Does `s` stay monotonic with the turnaround modelled as forward travel, or does the projection
  need to know a turnaround is there?
  - The two hotspots: the isBank→doguYurtlar→isBank spur (748 m along the route) and the havacilik
    out-and-back (301 m along the route, legs ~25–50 m apart physically).
  - Every line that drives them shows it, so the rule is not Sarı-Kırmızı's.
- **Which leg does a stop sit on?** `geometry.txt` puts `havacilik` on the first leg for Sarı-Kırmızı and
  Lacivert and the second for Mor and both Gri lines, on identical geometry — a ~300 m difference for no
  physical reason. The DP that chose it minimised mismatch against the per-stop `mins` that
  [What shape should the schedule file have?](04-schedule-file-shape.md) removed as the user's guesses.
  Stop placement now has to come from the logs, so this needs deciding.
- **What does correcting it change?** Not measured in ticket 12, because judging distance against the
  whole path makes `s` non-monotonic at exactly these turnarounds, so a corrected passage count needs the
  rule first. Worth re-measuring once a rule exists:
  - stop passage times at havacilik, doguYurtlar and isBank
  - the 60 s gap threshold and its costs. Gaps over 60 s fall 38% (7,619 → 4,803) just by keeping the
    good fixes; the thresholds in [fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md) were chosen
    against the inflated numbers.
  - the stop-to-stop times [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md)
    learns, and the trips it dropped for a poor route fit
- **Where does the rule live?** The nightly derivation in
  [What should the new logger store?](05-logger-storage.md) and the live side both project fixes onto a
  route. One rule for both?
