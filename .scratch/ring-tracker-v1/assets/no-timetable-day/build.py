#!/usr/bin/env python3
"""PROTOTYPE, throwaway. Builds prototype.html from src/ parts and data/.

Run from anywhere:  python3 .scratch/ring-tracker-v1/assets/no-timetable-day/build.py
Then double-click prototype.html (needs internet for MapLibre JS, the OpenFreeMap tiles and fonts).
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]  # repo root
DATA = ROOT / "data"

lines = json.loads((DATA / "lines.json").read_text())["lines"]
stops = json.loads((DATA / "stops.json").read_text())
for line in lines:
    for sec in line["sections"]:
        gj = json.loads((DATA / "geojson" / sec["geojson"]).read_text())
        sec["path"] = gj["geometry"]["coordinates"]  # [lng, lat]
        del sec["geojson"]
gj = json.loads((DATA / "geojson" / "polygons" / "campus.geojson").read_text())
campus = gj["geometry"]["coordinates"]  # only drawn when the basemap can't load
# the whole schedule file: default, temporary schedules (some marked unknown) and holidays
schedule = json.loads((DATA / "schedule.json").read_text())
vehicles = {v["plate"]: v for v in json.loads((DATA / "vehicles.json").read_text())}  # brand, model, doors by plate

# the real days, fix by fix: written by checks/replay.py from the legacy logs, so the build doesn't need them
replay = json.loads((HERE / "src" / "replay.json").read_text())

data = {"lines": lines, "stops": stops, "campus": campus, "schedule": schedule, "vehicles": vehicles, "replay": replay}
style = json.loads((HERE / "src" / "basemap-style.json").read_text())
data_js = "const DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
data_js += "const BASEMAP_STYLE = " + json.dumps(style, ensure_ascii=False, separators=(",", ":")) + ";"

parts = ["head.html", "engine.js", "scenarios.js", "shell.js", "variants.js", "app.js"]
out = []
for p in parts:
    text = (HERE / "src" / p).read_text()
    if p.endswith(".js"):
        text = "<script>\n" + text + "\n</script>\n"
    out.append(text)
html = "".join(out)
css = next((HERE / "vendor").glob("maplibre-gl-*.css")).read_text()
html = html.replace("/*__MAPLIBRE_CSS__*/", css)
html = html.replace("/*__DATA__*/", data_js)
(HERE / "prototype.html").write_text(html)
print(f"wrote {HERE / 'prototype.html'} ({len(html)//1024} KB)")
