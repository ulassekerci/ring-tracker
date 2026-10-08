# 39: Stops on paths, and the projection

Status: resolved
Blocked by: 38

## What to build

Two pieces of route geometry that everything "along the route" stands on.

- **Where each stop sits along its line's path**, worked out when `data/` loads.
- **The projection**: the rule that turns a trip's fixes into progress `s` along the path, in metres, one fix at a time.

A line's path draws both directions of an out-and-back, so the bus is followed down the road and back up it as plain forward travel. Nothing in `data/` marks the out-and-backs.

Rules and numbers: [part 4](../spec.md#4-derivation), The projection and Where a stop sits on a path; [part 2](../spec.md#2-data), the last line of The loader's check. Detail: [Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md), [Is Sarı-Kırmızı's route geometry wrong near isBank and havacilik?](12-sari-kirmizi-geometry.md). The first links a Python version of this rule and what it measured, as a reference.

## Acceptance criteria

- [x] A line's path is its sections' paths joined in order. A stop gets one place for each position in the line's stop order, so a stop the line visits twice gets two.
- [x] A stop sits on the first pass after the previous stop that has it on the right-hand side of travel. If no pass does, it sits on the first pass after the previous stop. A stop drawn within 1.5 m of the road line counts as on neither side.
- [x] `havacilik` sits on the way back on every line.
- [x] Places are computed when `data/` loads and stored nowhere.
- [x] `pnpm check-data` now rejects a line whose stops can't be placed in order along its path, and still passes on the files as committed.
- [x] The projection takes fixes in time order with no lookahead, and applies the window, the heading and the pick as the spec gives them. `s` never decreases.
- [x] A fix placed up to 50 m behind `s` is kept, and `s` stays where it was. A fix further behind, or one that matches no pass, is off-route and doesn't move `s`.
- [x] Fed one fix at a time, it gives the same `s` as when run over the whole trip.
- [x] A trip's projection starts at its vehicle's last fix within 150 m of the first stop.
- [x] Tests run it on short recorded traces from the legacy logs, saved with the tests: a bus through `havacilik`, a bus round the Doğu Yurtları loop, a bus out to A1 Kapısı and back on a line that doesn't start there, and a bus that drives off the route and comes back. On each out-and-back, `s` follows the bus out and back without jumping across.

## Comments

- **Stop places are `line.places`**, one for each position of `line.stops`, in metres along `line.path`. Both are made when `data/` loads. `line.path` is a `LinePath`: its points, its length, `passes(point, within)`, `pointAt(s)` and `bearingAt(s)`.
- **Metres are turf's.** The research's metres run 0.4 to 0.6% short of them, so its places read a little lower: `havacilik` on Sarı-Kırmızı is 3,324 m along there and 3,337 m here.
- **A path passes a stop where it comes within 60 m of it.** Stretches that near the stop and within 150 m of each other along the path are one pass. Both numbers are the reference's.
  - A pass counts as after the previous stop when it is at that stop's place or further along.
- **The first stop sits where the path starts and the last where it ends**, as in the reference, whatever side they are drawn on.
  - **The check rejects a path that doesn't start within 60 m of its first stop, or end within 60 m of its last.** The spec doesn't list this. Without it a first or last stop drawn anywhere would load. The review found it.
- **The check names the line and the stop**: `its stops can't be placed in order along its path, which doesn't pass "ydyo" after "mimarlik"`, or `doesn't start at`, or `doesn't end at`.
- **`data/README.md` got two lines** under `stops.json`: a stop is drawn where its lines drive past, and the side of the road says which way it is on.
- **The projection is a class, `Projection`**, in `apps/backend/src/projection/`. `new Projection(line, stops)` makes one for a trip, and `add(fix)` takes the next fix and gives `{ s, kept }`.
  - There is no function that takes a whole trip. A test pins that a fix's result doesn't change with the fixes after it.
- **It starts over at each fix within 150 m of the first stop, until one is further away.** That makes the last such fix the start, with no lookahead. After the vehicle has left, a fix back by the first stop doesn't start it over: Mor ends where it starts.
  - So `s` can go down before the vehicle has left the first stop. From the start on it never does.
- **Every fix gets the first fix's 1,500 m until one is kept.**
- **The heading only chooses among passes within 15 m.** The nearest pass within 80 m is taken whatever way it heads, as in the reference.
- **The window's ends are hard, which the reference's aren't.** The user should know this one.
  - The reference cuts the window out of the path and places the fix on what is left. A fix just outside is then placed on the window's end: kept though it is up to 130 m behind `s`, or moving `s` to the far end of the window.
  - Here such a fix is off-route, as the spec's words say: where the pick lands on an end of the window and the path comes nearer the fix beyond that end. It doesn't fall through to a later pass, so it can't jump across an out-and-back.
  - A fix exactly on an end of the window is inside it.
  - Measured on every legacy trip, 9,730 trips and 717,350 fixes, against the same code with the reference's ends:
    - 2,345 fixes are kept only with the reference's ends and 57 only here. 2,226 of the first are fixes held behind `s`, where `s` is the same either way.
    - On whole trips, 6,063 of them with 60 fixes or more and 90% kept, no trip ends anywhere else. 11 trips have `s` over 10 m apart, on 31 fixes in all. In 4 of them the reference's ends put `s` exactly 3,000 m ahead for a fix or two, in 5 they move `s` to the window's end a fix early, and in 2 the hard ends reach the vehicle's place 2 or 3 fixes sooner.
    - 75 trips end over 10 m apart. Each is 7 to 38 fixes of a vehicle that isn't driving the line.
- **No hysteresis.** The reference splits a pass where the distance rises 3 m and falls again. On the legacy trips it changes 0 of the 717,350 fixes, and no point of a committed path is where it could.
- **Checked against the Python reference on every legacy trip**, 809 left out that have under 2 fixes or none over 150 m from the first stop.
  - With the reference's ends: the four first traces agree within 3 m and on every kept flag. Over all trips the kept flag differs on 60 fixes and `s` is over 10 m apart on 472, in 68 trips, each a tie or an edge of one of the distances.
  - As committed: the kept flag differs on 2,454 fixes and `s` is over 10 m apart on 679.
- **Five traces are saved in `apps/backend/src/projection/test-traces/`**, each the line's id and its fixes' time, `lat` and `lng`, and nothing else.
  - `havacilik`: Sarı-Kırmızı, 2026-04-28 12:39, legacy trip `5TXZJoJkt4QaLjOcsiLus`.
  - `dogu-yurtlari`: Mor, 2026-07-27 17:30, `PwsaUlpt8KCBj06G6oUYe`.
  - `a1-kapisi`: Gri Ring Sabah, 2026-03-22 15:28, `klEpB4cC4W08DoLxcAyVR`.
  - `off-route`: Sarı-Kırmızı, 2026-08-08 12:31, the first 83 fixes of `nrpG1SrgQPdYMmnj09C54`. The vehicle turns round 8.7 km along, drives up to 700 m from every part of the path, and is back 6 min later. `s` waits through 19 fixes.
  - `loop-again`: Mor, 2025-11-05 23:02, `Q0f1rnDqvbqYPQLJzkGqF`. The vehicle leaves its path 9.8 km along and drives the Doğu Yurtları loop a second time, 7 km behind `s`. This one is extra. It was the off-route trace until the review said it never leaves the roads of the path.
- **Both legacy tables were read in bulk for this**, about a million rows, read-only. The extract stays out of the repo.
- **Tests**: 17 in `apps/backend/src/projection/`, and 95 in `apps/backend/src/data/`, 10 of them new. Places are checked against turf's own `along`, `nearestPointOnLine` and `bearing`, and against the research's numbers for `iibf` and `havacilik`.
  - The whole suite passes, 123 tests. The 11 of `packages/db` ran against a throwaway Postgres in Docker.
