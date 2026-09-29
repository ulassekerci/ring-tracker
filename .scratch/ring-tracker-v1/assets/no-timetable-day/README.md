# No-timetable-day prototype (throwaway)

Asset of [What does the map show on a holiday or a day with no known timetable?](../../issues/27-no-timetable-day.md). It uses the map and stop sheet from [ticket 07](../../issues/07-ghost-bus-map-ux.md), on a copy of the [lost-tracking prototype](../../issues/23-tracking-lost-mid-trip.md) (branch `prototype/tracking-lost-mid-trip`). It replays five real days from the legacy logs, fix by fix, with a time slider across the service day.

The prototype (`build.py`, `src/`, `vendor/`, `prototype.html`) is on branch `prototype/no-timetable-day`, not on `main`. To bring it back: `git checkout prototype/no-timetable-day -- .scratch/ring-tracker-v1/assets/no-timetable-day`. `checks/` is on both.

## Rounds

- **Round 1** (2026-09-27): A "Grey and quiet", B "The color names the line", C "The route names the line". The user ruled out upstream colors even as a guess, and C's line detection as too much for a few days a year. For the rest they picked A: its banner, with a non-holiday wording, its stop sheet, and its eve copy without repeating "no timetable tomorrow" on every line.
- **Round 2** (2026-09-29): A with the non-holiday banner reading "Timetable unavailable today", and the eve's "No timetable tomorrow (…)" written once under the finished lines. The user confirmed the pins: a dark "?" as drawn, never in Gri Ring's grey.

## Run

```bash
python3 .scratch/ring-tracker-v1/assets/no-timetable-day/build.py
open .scratch/ring-tracker-v1/assets/no-timetable-day/prototype.html
```

The URL takes `?variant=A|B|C&scenario=<id>&t=<HH:MM>`; use 24:30 for 00:30 the next morning. The controls pick a variant, a scenario and the time. ← → cycle the variants, and ▶ plays the day at 5 min a second. The yellow bar prints:
- the kind of day, from `data/schedule.json`;
- what each listed bus is really doing (colors.py's trip, off-route run or parked) and its upstream color;
- the buses not drawn, because they are in the garage or off campus.

All three variants show live positions only, with no ghost buses and no arrival minutes. None draws a listed bus in the garage or off campus.

| variant | a bus's pin | where the day is announced | the stop sheet | a finished line on the eve of a holiday |
|---|---|---|---|---|
| A · Grey and quiet (rules as they stand), the pick | always a dark "?" | a banner on the map naming the holiday, or "Timetable unavailable today" | no buses: "No timetable today, so no arrival times here", then when the timetable is back and each line's first departure | "finished for today", then once under the finished lines "No timetable tomorrow (Cumhuriyet Bayramı)", or "Timetable unavailable tomorrow" |
| B · The color names the line | Upstream's color picks the line at the leave-event, if a line of that color starts at that stop. A bus parked at such a stop waits as ⏱. The route overrules the color when it names another line. Over 150 m off the color's route, the bus is "?" again. | "No timetable today" under the stop name, and on the find pill; the holiday isn't named | rows for named buses: "Sarı Ring · 3 stops away · departed A2 Metro 12:40 · line from its color", then each line's first departure on the next timetable day | "finished for today · next Fri 30 Oct 09:00" (skips the holiday) |
| C · The route names the line | "?" until the route tells the lines starting at its stop apart (checks/days.py part 2) | a section at the foot of the stop sheet, naming the holiday or "Timetable unknown" | rows for named buses as in B, plus "Unknown Ring · could be Sarı-Kırmızı or Gri" for a bus not yet named, then the day section | "finished for today · tomorrow is Cumhuriyet Bayramı", and a "Tomorrow" section with when the timetable is back |

| scenario | day | what it shows |
|---|---|---|
| `arife` | Thu 19 Mar 2026, Ramazan Bayramı (arife) | 2 Sarı-Kırmızı buses taking turns, 09:21–14:28, in the right colors |
| `empty` | Fri 20 Mar 2026, Ramazan Bayramı | nothing listed all day |
| `gray-holiday` | Thu 23 Apr 2026, 23 Nisan | 1 Gri bus hourly, 10:30–00:10, in the right color, on Gri Sabah's route all day |
| `wrong-color` | Sun 30 Aug 2026, Zafer Bayramı | a Gri bus in Sarı-Kırmızı colors by day. At night it wears Mor's color, and its listing ends at A1 Kapısı every trip. |
| `september` | Thu 24 Sep 2026, September 2026 (unknown) | up to 4 buses at once on Sarı-Kırmızı by day, then Lacivert, Kahverengi and Mor, as in the default timetable. It also shows off-route runs: one Sarı-colored, and one from Doğu Yurtlar in Kırmızı color. |
| `eve` | Tue 27 Oct 2026, default weekdays, Cumhuriyet Bayramı tomorrow | ticket 07's stop sheet at toy speed; only the finished lines' copy differs |

## What is real, what is fake

The positions, colors and listings of the five replayed days are real: `src/replay.json`, written by `checks/replay.py`. Each variant's label for a bus, and the fix where it changes, comes from the same script. The toy parts:
- positions are interpolated between fixes;
- "N stops away" projects the bus onto the named line;
- the eve runs on the toy model in `src/engine.js`, at 280 m/min.

The geometry, schedule file, plates and vehicles are real.

## checks/

The rows are ticket 08's union (branch `research/undecided-start-sequencing`, `extract/union/rows.csv`, to service day 2026-09-13). After it come `ring_history` and `ring_archive` from 2026-09-14 06:00 local, extracted the same way, read-only. Pass them to every script as `RING_ROWS=<a.csv>:<b.csv>:...`.

- **`colors.py`** → `out/colors.txt`: how often upstream's color named the line group the geometry shows, by kind of day.
  - Holidays: 8 of 82 trips were in a wrong color, all on 30 Aug (Summer School's gray-weekend mislabel). The rest were right.
  - `Unknown` days: 0 of 315.
  - Timetable days, the baseline: 102 of 6,082.
- **`days.py`** → `out/days.txt`:
  - every listing, trip and off-route run on the scenario days;
  - part 2, how soon the route alone names a trip's group once it departs. Lacivert is named at once. Mor takes p50 3.4 min, Kahverengi 4.3 (by İnşaat), Sarı-Kırmızı 12.1 and Gri 20.4.
- **`replay.py`** → `src/replay.json` and `out/replay.txt`: the replay data, and B's and C's labels trip by trip.
