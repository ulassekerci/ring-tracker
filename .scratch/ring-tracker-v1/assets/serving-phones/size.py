"""How big is the whole network's live state as one JSON response?

Builds a mock response from data/lines.json and data/schedule.json: every
departure of a default weekday and weekend day, with a time for each stop
passage a rider can board. The first IN_PROGRESS departures also carry an
early and a late end, as a tracked bus or a ghost bus does. The times are
random, so only the sizes mean anything.

    python3 .scratch/ring-tracker-v1/assets/serving-phones/size.py
"""

import gzip
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
LINES = json.loads((ROOT / "data/lines.json").read_text())["lines"]
SCHEDULE = json.loads((ROOT / "data/schedule.json").read_text())

IN_PROGRESS = 3

random.seed(1)


def sizes(obj):
    raw = json.dumps(obj, separators=(",", ":")).encode()
    return len(raw), len(gzip.compress(raw, 6))


def boardable(line):
    # every stop passage but the trip's end; sections share the stop they meet at
    return sum(len(s["stops"]) for s in line["sections"]) - len(line["sections"])


def day(block):
    departures, rows = [], 0
    for line in LINES:
        for hhmm in SCHEDULE["default"][block].get(line["id"], []):
            estimates, t = [], 0
            for _ in range(boardable(line)):
                t += random.randint(40, 140)
                width = int(t * 0.08) + random.randint(5, 30)
                late = t + width + random.randint(0, 40)
                estimates.append([t - width, t, late] if len(departures) < IN_PROGRESS else t)
            departures.append({"line": line["id"], "dep": hhmm, "state": "notDeparted", "est": estimates})
            rows += boardable(line)
    return departures, rows


for block in ("weekdays", "weekends"):
    departures, rows = day(block)
    raw, gz = sizes(departures)
    half_raw, half_gz = sizes(departures[len(departures) // 2 :])
    print(f"default {block}: {len(departures)} departures, {rows} boardable stop passages")
    print(f"  whole day      {raw:>6} bytes, {gz:>5} gzip")
    print(f"  half of it left {half_raw:>5} bytes, {half_gz:>5} gzip")

route = sum(len(gzip.compress(p.read_bytes())) for p in (ROOT / "data/geojson").glob("*.geojson"))
rest = sum(len(gzip.compress((ROOT / "data" / f).read_bytes())) for f in ("stops.json", "lines.json"))
print(f"route data: paths {route} gzip, stops and lines {rest} gzip")
