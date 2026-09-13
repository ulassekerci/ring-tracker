#!/usr/bin/env python3
"""Step 6: does the color name inside the upstream `state` key ever disagree with the `color` hex?

Reads the row extracts ($RING_EXTRACT_DIR/{history,archive}.csv) and counts rows per (table, color, key color name).
Usage: python3 06_color_key.py > out/06_color_key.txt
"""
import collections
import csv
import os

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRACT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
EXPECTED = {"#FFFF57": "yellow", "#FF0000": "red", "#A64D00": "brown", "#0000FF": "blue", "#9600CD": "purple", "#737373": "gray"}

c = collections.Counter()
for src in ("history", "archive"):
    with open(os.path.join(EXTRACT, f"{src}.csv")) as f:
        for r in csv.DictReader(f):
            name = r["state"].rsplit(" - ", 1)[-1].strip() if r["state"] else ""
            c[(src, r["color"], name)] += 1
mismatch = 0
for (src, color, name), n in sorted(c.items()):
    ok = EXPECTED.get(color) == name
    mismatch += 0 if ok else n
    print(f"{src:8} {color:8} key={name:8} rows={n:7} {'' if ok else 'MISMATCH'}")
print("rows where key color name != color hex:", mismatch)
