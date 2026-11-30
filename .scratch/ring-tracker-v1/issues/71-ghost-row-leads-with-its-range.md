# 71: A ghost bus's row leads with its range

Status: resolved

## What to build

A ghost bus's row stops claiming an arrival minute it can't stand behind. Today it reads on its right as a tracked bus's does, "24 min" in bold with "usually 16–30 min" under it, so a guess that can be ten minutes out looks as sharp as a bus the map can see. A month of using the page says the likely minute isn't worth that: it varies too much to plan by, and the range is what a rider can act on.

This turns around the change of 11 Oct 2026 in [59](59-ghost-buses-on-the-map.md), which gave a ghost row the tracked shape for consistency. It isn't a return to what 59 shipped first either: the range leads, and no second number takes its place.

- **The range leads.** "16–30 min" where the likely minute was, with "no signal" under it in its place. A range more than 6 min wide keeps its "!", next to the range, where it sat while the range led before.
- **Under its name it reads "Departure 18:30."**, dropping the ", no signal" the aside now says, and "Departure 18:30 as Sarı Ring." on a Kırmızı row.
- **The range reads as it already does under a tracked row**: two ends in the same minute read once, "3 min", and an end that has passed reads 0, "0–2 min". It is always minutes, never "~19:06".
  - **New**: once both ends round to 0, in the last half-minute before the row drops, the row reads "now". That is the word it shows at that same second today, and a lone "0 min" appears nowhere on the page.
- **A ghost bus that lost its tracking reads the same**, as it does today. Its range is tight, since it was made from a real position seconds before, and reads nearly as sharply as the one number did.
- **A stop with no range** — one under 5 past trips have a time at ([part 5](../spec.md#5-the-predictor)) — keeps its lone likely time on top, with "no signal" under it, and drops once that time has passed.
- **A line whose estimates don't show** keeps "running · position unknown", and reads "Departure 18:30." under its name. Nothing in that row says "no signal": "position unknown" is what a rider acts on, and a line whose estimates don't show is rare.

Nothing else about a ghost bus changes. Its pin still sits at its most likely spot, its sheet still reads Departure and Confidence with its own "!", its row still drops once the late end of its range has passed, and the rows are still in the order of their likely times — so a ghost row's leading number can read lower than that of the tracked row above it. A tracked row doesn't change at all.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), the Ghost bus lines of The stop sheet. Detail: [59](59-ghost-buses-on-the-map.md).

## Acceptance criteria

- [x] A ghost row leads with its range, "16–30 min", with "no signal" under it, and reads "Departure 18:30." under its name. A Kırmızı row reads "Departure 18:30 as Sarı Ring."
- [x] No row and no sheet shows a ghost bus's likely minute any more.
- [x] Two ends in the same minute read "3 min", and an end that has passed reads 0. The row reads "now" once both ends round to 0, and drops once the late end has passed.
- [x] A range more than 6 min wide gets its "!" next to the range.
- [x] A ghost bus that lost its tracking reads the same, with no plate.
- [x] A row at a stop with no range leads with its likely time alone over "no signal", and drops once that time has passed.
- [x] A row on a line whose estimates don't show reads "running · position unknown" and "Departure 18:30.", with "no signal" nowhere in it.
- [x] A tracked row is unchanged, its "!" included, and so are the ghost sheet's Confidence and the ghost pin.
- [x] Part 7's Ghost bus lines say all of this.
- [x] Checked in a phone-sized browser window inside a departure nobody started, on Sarı-Kırmızı and on a Gri line, whose rows carry a headsign and the longest names on the page.

## Comments

Built on 2026-11-30:

- **A ghost row's right-hand side is its range over "no signal"**: "16–30 min" where the likely minute was, with a wide range's "!" next to the range, where it sat before 11 Oct. Under its name it reads "Departure 18:30.", and "Departure 18:30 as Sarı Ring." on a Kırmızı row.
- **The range is read in one place**, `copy.stop.range`: two ends in the same minute read once, "3 min", an end that has passed reads 0, "0–2 min", and both ends at 0 read "now". `minutesTo` already clamped an end that has passed, so "now" is exactly the last half-minute before the row drops.
- **"no signal" stays under "now"**, where a tracked row's "now" has nothing under it. The aside's second line is no longer the range, so there is nothing to drop: a rider who sees "now" should still read that the bus has no signal.
- **A stop with no range keeps its likely time**, "12 min" over "no signal", since there is nothing else to lead with, and the row still drops once that time has passed. It is the only ghost row that can read "~19:06".
- **A ghost row on a line whose estimates don't show** says "no signal" nowhere: its aside is "running · position unknown", and only its sentence changed, to "Departure 16:40."
- **Nothing else moved**: the ghost pin, the ghost sheet's Departure and Confidence with its own "!", the row's drop by the late end, the row order by likely time, and every tracked row.
- **In the browser**, 375 × 812, against `pnpm dummy` on 2026-11-27 and 2026-11-29, whose made-up ranges are wider than the replay's.
  - **At 11:35** Makine Mühendisliği read "0–10 min !" over "no signal" with "Departure 11:20." for the 11:20's Sarı row, and "17–33 min !" with "Departure 11:20 as Sarı Ring." for its Kırmızı row. Its pin and its sheet were as before: "Ghost bus · no signal", Departure 11:20, Confidence "p10–p90 ±4.4 min !".
  - **At 11:44:30** that Sarı row read "now" over "no signal", and dropped at 11:44:52 when its late end passed. Above the tracked rows, its "0–1 min" sat over a tracked "13 min": the rows are still in the order of their likely times.
  - **On Gri Ring Sabah at Havacılık ve Uzay Mühendisliği**, the page's longest stop name and a stop its section passes twice, the 11:30's two rows read "0–5 min · no signal" to Doğu Yurtlar and "29–50 min ! · no signal" to A2 Metro Çıkışı, both with "Departure 11:30." The name wraps to two lines and leaves the range its own.
- **Tests**: `apps/web/src/test/App.ghost.test.tsx` has the two rows, the countdown through 0 to "now" and the drop, a range whose two ends read one minute, the "!", a stop with no range, and a line whose estimates don't show. `App.lost-tracking.test.tsx` has a ghost bus that lost its tracking reading the same.
