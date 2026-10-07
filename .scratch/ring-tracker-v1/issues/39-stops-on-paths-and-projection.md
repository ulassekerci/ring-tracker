# 39: Stops on paths, and the projection

Status: ready-for-agent
Blocked by: 38

## What to build

Two pieces of route geometry that everything "along the route" stands on.

- **Where each stop sits along its line's path**, worked out when `data/` loads.
- **The projection**: the rule that turns a trip's fixes into progress `s` along the path, in metres, one fix at a time.

A line's path draws both directions of an out-and-back, so the bus is followed down the road and back up it as plain forward travel. Nothing in `data/` marks the out-and-backs.

Rules and numbers: [part 4](../spec.md#4-derivation), The projection and Where a stop sits on a path; [part 2](../spec.md#2-data), the last line of The loader's check. Detail: [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md), [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md). The first links a Python version of this rule and what it measured, as a reference.

## Acceptance criteria

- [ ] A line's path is its sections' paths joined in order. A stop gets one place for each position in the line's stop order, so a stop the line visits twice gets two.
- [ ] A stop sits on the first pass after the previous stop that has it on the right-hand side of travel. If no pass does, it sits on the first pass after the previous stop. A stop drawn within 1.5 m of the road line counts as on neither side.
- [ ] `havacilik` sits on the way back on every line.
- [ ] Places are computed when `data/` loads and stored nowhere.
- [ ] `pnpm check-data` now rejects a line whose stops can't be placed in order along its path, and still passes on the files as committed.
- [ ] The projection takes fixes in time order with no lookahead, and applies the window, the heading and the pick as the spec gives them. `s` never decreases.
- [ ] A fix placed up to 50 m behind `s` is kept, and `s` stays where it was. A fix further behind, or one that matches no pass, is off-route and doesn't move `s`.
- [ ] Fed one fix at a time, it gives the same `s` as when run over the whole trip.
- [ ] A trip's projection starts at its vehicle's last fix within 150 m of the first stop.
- [ ] Tests run it on short recorded traces from the legacy logs, saved with the tests: a bus through `havacilik`, a bus round the Doğu Yurtları loop, a bus out to A1 Kapısı and back on a line that doesn't start there, and a bus that drives off the route and comes back. On each out-and-back, `s` follows the bus out and back without jumping across.
