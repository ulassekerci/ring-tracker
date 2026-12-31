# `data/`

What the code reads about the ring service: lines, stops, paths, vehicles, semesters and timetables.

- **The backend loads all of it when it starts**, and refuses to start on a file it can't load.
- **`pnpm check-data` runs the same loading by itself.** Run it after every change here.
- **Times** are Europe/Istanbul, written `HH:MM`. **Dates** are written `YYYY-MM-DD`.

## Service days

A service day runs from 06:00 to 06:00 the next morning and is named after the date it starts on. Every date in these files is a service day.

- A departure after midnight belongs to the evening before it. Mor Ring's 00:30 on Friday night is Friday's, so it sits in a `weekdays` block, written `"00:30"` after `"23:50"`.
- A service day is a weekday or a weekend day by the date it starts on.

## `lines.json`

The lines and what they pass. It holds no departures and no stop minutes.

Each line in `lines`:

| Field | What it holds |
|---|---|
| `id` | The line's id. `schedule.json` names lines by it. |
| `name` | The name riders read, such as "Mor Ring". |
| `sections` | The colored parts of the line's path, in the order they are driven. Most lines have one. Sarı-Kırmızı has two. |

Each section:

| Field | What it holds |
|---|---|
| `name` | The section's name, such as "Kırmızı Ring". |
| `color` | Its color on the map, as `#RRGGBB`. |
| `geojson` | The file in `geojson/` that holds its path. |
| `headsigns` | Only on a section that passes a stop twice. See below. |
| `stops` | Stop ids from `stops.json`, in the order the section passes them. A stop it passes twice is listed twice. |

- **A section starts at the stop where the one before it ends.** Kırmızı Ring starts at `doguYurtlar`, where Sarı Ring ends.
- **The first stop of a line is where it departs from.** The third is where a start is confirmed. Nothing else marks them: they are read from the stop order.
- **A line needs at least three stops.**

### Headsigns

A headsign says where a bus is heading from a stop. Only a stop that one section passes twice needs one, since the two times the bus goes different ways. Today those are on the two Gri sections.

```json
"headsigns": ["doguYurtlar", "a2Metro"],
```

- **`headsigns` lists stop ids in the order the section reaches them**, and always ends with the section's last stop.
- **A stop the section passes twice gets the first headsign that comes after it.** On Gri, `isaOutbound` reads "to Doğu Yurtlar" the first time and "to A2 Metro Çıkışı" the second.
- **Each time at such a stop needs its own headsign.** If two would read the same, add a headsign for a stop between them.
- **A section that starts and ends at the same stop needs none for that.** Nobody boards where a trip ends.

### Adding or changing a line

- **A new line needs its departures** in `schedule.json`. Its windows are worked out from them: see Entering a timetable.
- **A new section needs its path** in `geojson/`.

## `stops.json`

Stop id to stop.

| Field | What it holds |
|---|---|
| `name` | The name riders read. |
| `lat`, `lng` | Where the stop is, on the side of the road its buses drive on. |
| `address` | What upstream calls the stop. It can be left out, and no rule reads it. |

- **A stop serves one direction.** The two sides of a road are two stops, such as `isaOutbound` and `isaInbound`.
- **A stop id that a section lists must be here.** Renaming an id means renaming it in `lines.json` too.
- **A stop is drawn where the lines that list it drive past.** A line's path must come within 60 m of each of its stops, in the order it lists them. It must start within 60 m of its first stop and end within 60 m of its last.
- **Two stops in a row on a line are at least 80 m apart along its path.** A bus has reached a stop 40 m before it and departed it 40 m after. Nearer than 80 m, it would reach the next stop before it departed this one.
- **The side of the road says which way a stop is on.** Where a line drives down a road and back up it, a stop belongs to the way that has it on the right. A stop drawn within 1.5 m of the road line is on neither side, and belongs to the way the line drives first.

## `vehicles.json`

The buses, as a list.

| Field | What it holds |
|---|---|
| `plate` | The license plate, written as upstream writes it: `06 GE 5351`. |
| `doors` | How many doors it has. |
| `brand`, `model` | Its make. |

A bus that isn't listed here is still tracked. The map just can't say its make or doors.

## `semesters.json`

Each semester in `dates`, with its `name`, `start_date` and `end_date`. Both dates count.

- **Every service day is in semester or out of semester.** Summer school and the breaks are out of semester.
- **A day after the last semester listed is out of semester.** Add next year's semesters when their dates are announced.

## `schedule.json`

The timetables. It has three parts.

### `default`

The term timetable. A `weekdays` block and a `weekends` block, each mapping a line id to its departures:

```json
"weekdays": {
  "blue": ["18:00", "18:30", "19:00", "19:30", "20:00"],
  "purple": ["20:30", "21:10", "21:50", "22:30", "23:10", "23:50", "00:30"]
}
```

A line missing from a block doesn't run on those days.

### `temporary`

Entries that take the default's place over a date range. Each is one of three kinds:

| Entry | What it means |
|---|---|
| `{ name, start, end, weekdays, weekends }` | Its own timetable, which fully replaces the default. |
| `{ name, start, end, unknown: true }` | Buses ran, or will run, on a timetable nobody has. |
| `{ name, start, end, default: true }` | The default runs over the range. |

### `holidays`

Days of reduced service. Each entry is one of two kinds:

| Entry | What it means |
|---|---|
| `{ name, start, end }` | A holiday whose timetable isn't known yet. It has no timetable. |
| `{ name, start, end, departures }` | A holiday with its own timetable, which fully replaces any other. |

`departures` maps a line id to its departures, as a `weekdays` or `weekends` block does. It runs on every day of the holiday, whichever day of the week it is:

```json
{
  "name": "Yılbaşı",
  "start": "2027-01-01",
  "end": "2027-01-01",
  "departures": {
    "gray-day": ["08:30", "09:30", "10:30"],
    "gray-night": ["19:30", "20:30"]
  }
}
```

Riders read a holiday's `name` while it has no timetable, so it carries no year.

### Which timetable a day has

- **In semester**: its holiday first, then a temporary entry, then the default.
- **Out of semester**: its holiday first, then a temporary entry. With neither, the day has no timetable, as if an `unknown` entry covered it.
- **A day with no timetable has no departures.** The map shows live buses only, without their line or arrival times.

So out of semester the default never runs by itself. Every break needs an entry that says what runs: a timetable, `default: true` or `unknown: true`. From the morning before a break with none, the 09:00 check sends the user's phone a reminder each morning, until an entry covers it.

### Entering a timetable

- **Dates are service days, and both `start` and `end` count.** An entry for one day has the same `start` and `end`.
- **Temporary entries are sorted by `start` and never overlap, and so are holidays.** Put a new one in its place by date.
- **A temporary or holiday timetable replaces the default whole.** A line missing from it doesn't run on those days, so write out every line that still runs.
- **A temporary timetable has both blocks**, `weekdays` and `weekends`. A block with no service is `{}`. A holiday has the one `departures` block instead.
- **A holiday needs no gap in a temporary entry.** The holiday comes first on its days.
- **A holiday entry has one timetable.** An arife is folded into its holiday's entry, which starts on the arife, until the two are known to have different timetables. Then split the entry: "Cumhuriyet Bayramı Arifesi" on 28 October and "Cumhuriyet Bayramı" on the 29th.
- **Times are `HH:MM` with two digits each**, `"09:00"` and not `"9:00"` or `"09.00"`. A line's departures aren't listed twice.
- **Two lines that depart from the same first stop must not depart too close together.** A bus that departs from that stop is given a departure by its time alone, so each departure's window must hold one line only. The check names the two departures when they collide.
- **A departure's window is worked out from the times you enter.** It is how long before and after a departure time a bus that departs from the first stop still counts as that departure.
  - It opens 5 min before the departure time.
  - It closes half the line's shortest gap after it, and 20 min after it at most. The gap is the shortest time between two of the line's departures in that block.
  - So a departure added close to another narrows every window of its line in that block. With two departures 10 min apart, every window of the line closes 5 min after its departure time.

  | Line | First stop | Window on the default schedule |
  |---|---|---|
  | Sarı-Kırmızı | `a2Metro` | 5 min before to 10 min after |
  | Gri Sabah, Gri Akşam | `a2Metro` | 5 min before to 20 min after |
  | Kahverengi | `a1Kapisi` | 5 min before to 10 min after |
  | Mor | `a1Kapisi` | 5 min before to 20 min after |
  | Lacivert | `doguYurtlar` | 5 min before to 15 min after |

- **When a holiday's email arrives**, add its `departures` to its entry in `holidays`, splitting the entry if its days differ.
- **When a break's email arrives**, add its timetable as a temporary entry.
- **When a break gets no email**, mark it `unknown: true`. A wrong timetable shows buses that aren't there. An unknown one shows less, but nothing false.

## `geojson/`

- **One path per section**, named by the section's `geojson` field. Each is a GeoJSON `Feature` holding one `LineString`, drawn in the direction the section is driven.
  - Where a line drives down a road and back up it, the path draws both ways.
- **`polygons/campus.geojson`**: the campus. A bus that is on no line is shown only while it is inside.
- **`polygons/garage.geojson`**: the garage. A bus is in the garage once it has stayed inside for 2 min. A trip ends there, and a bus that is on no line isn't shown while it is in the garage.
  - **It must not grow toward the road by `garajlar` and `kolej`**, which runs 4 m from its edge. Sarı-Kırmızı drives that road on its way back to A2 Metro Çıkışı, and a polygon that reached the road could end those trips before they arrive.
- **Points are `[longitude, latitude]`**, longitude first.

## Past days

- **A changed timetable, holiday or semester date** fixes its past days by itself, the night after the push.
- **A changed path, stop or polygon doesn't.** Past days stay as they were worked out, until the nightly run is run by hand over all history.

## After a change

1. Run the check:

   ```
   pnpm check-data
   ```

   It names the file and what is wrong, and prints one line when everything loads.
2. Commit to `main`.
3. Push. The push deploys the backend on the new files at once, at any hour, and today is redone under them.
