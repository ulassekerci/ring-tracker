# Should the projection follow a bus through an out-and-back?

Type: grilling
Status: resolved

## Question

[Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md) found
the geometry is fine and the projection is not. Its forward-only search window
`[s_prev - 50, s_prev + max(400 m, 30 m/s * dt)]` jumps across an out-and-back to the way back, and then
drops every fix on the stretch the bus is actually driving. 96.7% of the fixes the 80 m filter threw
away are good fixes sitting p50 2 m from the path. What should the rule be?

- **Keeping `s` monotonic is what breaks it.** A bus on an out-and-back really does drive back up the
  road it came down. Does `s` stay monotonic with the out-and-back treated as forward travel, or does the
  projection need to know an out-and-back is there?
  - The two hotspots: the out-and-back down to doguYurtlar, which passes isBank's spot twice 748 m apart
    along the route, and the havacilik out-and-back, whose two directions are drawn 0.4–0.6 m apart and
    pass the stop 301 m apart along the route.
  - Every line that drives them shows it, so the rule is not Sarı-Kırmızı's.
- **Which pass does a stop sit on?** `geometry.txt` puts `havacilik` on the way out for Sarı-Kırmızı and
  Lacivert, and on the way back for Mor and the first visit of both Gri lines, on identical geometry: a
  ~300 m difference for no physical reason. The DP that chose it minimised mismatch against the per-stop
  `mins` that [What shape should the schedule file have?](04-schedule-file-shape.md) removed as the user's
  guesses. Stop placement now has to come from the logs, so this needs deciding.
- **What does correcting it change?** Not measured in the geometry ticket, because judging distance against
  the whole path makes `s` non-monotonic at exactly these out-and-backs, so a corrected passage count needs
  the rule first. Worth re-measuring once a rule exists:
  - stop passage times at havacilik, doguYurtlar and isBank
  - the 60 s gap threshold and its costs. Gaps over 60 s fall 38% (7,619 → 4,803) just by keeping the
    good fixes; the thresholds in [fix-gaps.md](../assets/ghost-bus-predictor/fix-gaps.md) were chosen
    against the inflated numbers.
  - the stop-to-stop times [Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md)
    learns, and the trips it dropped for a poor route fit
- **Where does the rule live?** The nightly derivation in
  [What should the new logger store?](05-logger-storage.md) and the live side both project fixes onto a
  route. One rule for both?

## Answer

**Yes. `s` stays non-decreasing and an out-and-back is plain forward travel, because a line's path draws both directions. Each fix takes the earliest pass within 15 m that heads the way the bus is moving.** Live and nightly run the same rule, fix by fix, with no lookahead. Nothing in `data/` marks the out-and-backs. The replay behind this is in [findings.md](../assets/turnaround-projection/findings.md).

### The projection rule

For each fix of a trip, in time order:

1. **Window**, unchanged. It runs from 50 m behind `s` to max(400 m, 30 m/s × time since the last kept fix) ahead. A trip's first fix gets 1,500 m ahead, and 3,000 m after 5 off-route fixes in a row. A fix placed up to 50 m behind `s` is kept, and `s` stays where it was. Further behind, it is off-route.
2. **Heading.** If the fix is at least 15 m from the previous fix, only passes whose direction is within 90° of the move from that fix count. A smaller move gives no heading. If no pass counts, the heading is ignored; that never happened in the replay.
3. **Pick.** Take the earliest counting pass within 15 m of the fix. If none is within 15 m, take the nearest pass within 80 m. If none is within 80 m, the fix is off-route and doesn't move `s`.

Why these settings:

- **15 m, not wider.** At 25 m both A1 Kapısı lanes fall inside it, and 414 of 473 waits on the way back from A1 Kapısı land on the wrong pass. At 40 m both sides of the Doğu Yurtları loop do.
- **The heading.** It fixes what the earliest pass gets wrong at the tips: every havacilik wait lands on the right pass, and a1Kapisi reached is never more than 22 s off the reference. Measured over 30 m instead, it loses most of the A1 Kapısı gain.
- **No lookahead.** A rule that also reads later fixes can't run live, and the live rule already matches it: against it, no stop at an out-and-back is more than 30 s off on any trip.
- **Nearest-with-ties is rejected.** Round the Doğu Yurtları loop the far side is a few metres nearer, so it jumps ahead, and doguYurtlar departed comes out more than 30 s early on 12–69 trips.
- **Upstream's `dir` isn't used.** The legacy logs don't have it, and it is probably worked out from the fixes anyway. A heading from our own fixes works the same live, nightly and in the import.

### Stops

- A stop sits on the first pass after the previous stop that has it on the right-hand side of travel. If no pass does, it sits on the first pass after the previous stop. A stop drawn within 1.5 m of the road line counts as on neither side; only `ydyo`, `garajlar`, `a1Kapisi` and `egitimInbound` are, and each has one pass there.
- Positions are computed from `data/` when it loads, and loading fails if a line's stops can't be placed in order. No positions are stored, and `geometry.txt`'s placement is dropped.
- **Havacılık is on the way back on every line.** That is where riders board, since buses don't pick anyone up from the opposite side of the road, and where buses wait: 3,642 waits on the way back against 437 on the way out.

### The 60 s rule stays

A stop passage is still dropped when the fixes around it are over 60 s apart. With this projection it drops 0.20% of intermediate passages and touches 2.4% of trips in spring and summer, down from the 0.38% and 4.3% the predictor ticket measured.

### What it changes

- **Good fixes dropped: 14,793 → 929**, and only 259 of those are in out-and-backs.
- **Passages the old rule kept were timed wrong too**, and the 60 s rule couldn't catch it: havacilik reached came out a median 52 s early on 2,786 trips, and isaInbound 152 s early on 720.
- **Stop-to-stop times.** doguYurtlar → isBank p90 falls by 33–39 s on the four lines that drive it. isaOutbound → isaInbound p90 rises by 10–11 s, because the old rule often counted isaInbound as reached while the bus was still on the way out.
- **Route fit.** 57 more trips pass the predictor research's route-fit checks (34 of them Mor), none fail, and poor fits fall from 164 to 107.

### What's left

- **One fix late after a u-turn.** On 20 of 3,820 Sarı-Kırmızı visits to havacilik no fix lands near the tip. On 12 of those, the first fix after the u-turn still lands on the way out, because the move since the previous fix points outward or is too short. The next fix corrects it, and havacilik reached stays within 10 s of the reference.
- **One wait each at A1 Kapısı and Doğu Yurtları** still lands on the wrong pass, of 473 and 3,979.
- **Losing the bus.** Most of the remaining 929 dropped fixes are away from the out-and-backs: on 39 trips where the projection lost the bus, or back at the first stop (579 and 192 fixes, counted with the 25 m variant).
- **A bus more than 50 m behind `s`** is off-route until it is back, and nothing is done about it. On the record to 2026-10-01 that is 280 of 656,175 fixes, on 37 of 6,749 trips ([findings.md](../assets/turnaround-projection/findings.md), section 12). On most of the longer cases the bus re-drove a road from earlier in the route and came back to where `s` waited, within 1–10 min. On 4 Mor trips `s` was ahead by mistake for 4–11 min, and up to 12 stops read as passed before the bus reached them.
- **Not measured**: which pass the bus was really on (a lookahead rule and the waits stand in for it), and upstream's `dir`.

## Comments

From [Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?](24-live-start-declined.md):

- **A trip's projection starts at its vehicle's last fix within 150 m of the first stop**, not at the leave-event. Otherwise a leave-event fix that follows a gap is dropped. This saves 2 real starts a year.
- **The projection now also decides whether a start confirms.** Step 5 checks that the bus's progress passes its line's 3rd stop. A parked fix beside the garage can land on the route near the end of Sarı-Kırmızı, so step 5 fails once the bus enters the garage.
