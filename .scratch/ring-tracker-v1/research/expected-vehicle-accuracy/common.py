"""Shared helpers: static data, service days, timetables, semester status, geometry.

Everything reads the repo's data/ folder: schedule.json, lines.json, stops.json, semesters.json and
geojson/polygons/garage.geojson.
"""
import datetime as dt
import json
import math
import os
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
DATA = os.path.join(ROOT, "data")
EXTRACT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
TZ = ZoneInfo("Europe/Istanbul")

SCHED = json.load(open(os.path.join(DATA, "schedule.json")))
LINES = {l["id"]: l for l in json.load(open(os.path.join(DATA, "lines.json")))["lines"]}
STOPS = json.load(open(os.path.join(DATA, "stops.json")))
SEMESTERS = json.load(open(os.path.join(DATA, "semesters.json")))["dates"]
_g = json.load(open(os.path.join(DATA, "geojson/polygons/garage.geojson")))
GARAGE = (_g["features"][0] if "features" in _g else _g)["geometry"]["coordinates"][0]  # [lng, lat]

# Line groups: lines that share a first stop and a color family. Gray is two lines with one color.
LINE_GROUP = {"yellow-red": "SK", "brown": "KAH", "blue": "LAC", "purple": "MOR", "gray-day": "GRAY", "gray-night": "GRAY"}
FAMILY = {"#FFFF57": "SK", "#FF0000": "SK", "#A64D00": "KAH", "#0000FF": "LAC", "#9600CD": "MOR", "#737373": "GRAY"}
FIRST = {lid: l["sections"][0]["stops"][0] for lid, l in LINES.items()}
GROUP_FIRST = {LINE_GROUP[lid]: fs for lid, fs in FIRST.items()}
FIRST_STOPS = sorted(set(FIRST.values()))
# Matching windows per line, minutes around the departure time (ticket 01).
WINDOW = {"yellow-red": (-3, 10), "brown": (-3, 10), "blue": (-3, 15), "purple": (-3, 15), "gray-day": (-3, 20), "gray-night": (-3, 20)}
GROUP_WINDOW = {LINE_GROUP[k]: v for k, v in WINDOW.items()}
LINE_SHORT = {"yellow-red": "Sarı-Kırmızı", "brown": "Kahverengi", "blue": "Lacivert", "purple": "Mor", "gray-day": "Gri Sabah", "gray-night": "Gri Akşam"}
LINE_ORDER = ["yellow-red", "brown", "blue", "purple", "gray-day", "gray-night"]

COS = math.cos(math.radians(39.9))


def dist(lat1, lng1, lat2, lng2):
    """Metres, equirectangular (under 0.1% error at campus scale)."""
    return math.hypot((lat1 - lat2) * 111195.0, (lng1 - lng2) * 111195.0 * COS)


def stop_dist(stop, lat, lng):
    s = STOPS[stop]
    return dist(lat, lng, s["lat"], s["lng"])


def in_garage(lat, lng):
    c = False
    j = len(GARAGE) - 1
    for i in range(len(GARAGE)):
        xi, yi = GARAGE[i]
        xj, yj = GARAGE[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


# Farthest stop distance from the first stop, per line group (ticket 01's "drove" check uses 60% of it).
MAXDIST = {}
for _lid, _l in LINES.items():
    _g2 = LINE_GROUP[_lid]
    for _sec in _l["sections"]:
        for _st in _sec["stops"]:
            MAXDIST[_g2] = max(MAXDIST.get(_g2, 0), stop_dist(FIRST[_lid], STOPS[_st]["lat"], STOPS[_st]["lng"]))


def service_day(epoch):
    """Service day = local date of (time - 6 h)."""
    return (dt.datetime.fromtimestamp(epoch, TZ) - dt.timedelta(hours=6)).date()


def local(epoch):
    return dt.datetime.fromtimestamp(epoch, TZ)


def hm(epoch, secs=True):
    if epoch is None:
        return "-"
    return local(epoch).strftime("%H:%M:%S" if secs else "%H:%M")


def timetable(day):
    """(label, block): label is 'holiday', 'default' or a temporary schedule's name; block is
    {line id: [HH:MM]} or None for holidays and `unknown` temporary schedules."""
    iso = day.isoformat()
    for h in SCHED["holidays"]:
        if h["start"] <= iso <= h["end"]:
            return "holiday", None
    wk = "weekends" if day.weekday() >= 5 else "weekdays"
    for t in SCHED["temporary"]:
        if t["start"] <= iso <= t["end"]:
            return t["name"], (None if t.get("unknown") else t.get(wk, {}))
    return "default", SCHED["default"][wk]


def in_semester(day):
    iso = day.isoformat()
    return any(s["start_date"] <= iso <= s["end_date"] for s in SEMESTERS)


def status(day):
    return "in" if in_semester(day) else "out"


_dep_cache = {}


def departures(day):
    """Sorted [(epoch, line id, 'HH:MM')] of the timetable in force on a service day ([] if none)."""
    if day not in _dep_cache:
        _, block = timetable(day)
        out = []
        for lid, times in (block or {}).items():
            for s in times:
                h, m = map(int, s.split(":"))
                d = day + dt.timedelta(days=1) if h < 6 else day
                out.append((int(dt.datetime(d.year, d.month, d.day, h, m, tzinfo=TZ).timestamp()), lid, s))
        out.sort()
        _dep_cache[day] = out
    return _dep_cache[day]


def service_minute(day, epoch):
    """Minutes since 06:00 of the service day."""
    base = dt.datetime(day.year, day.month, day.day, 6, 0, tzinfo=TZ).timestamp()
    return (epoch - base) / 60


def daterange(a, b):
    d = a
    while d <= b:
        yield d
        d += dt.timedelta(days=1)


def pct(xs, ps=(0.5, 0.9), fmt="%.1f"):
    xs = sorted(xs)
    if not xs:
        return "-"
    return " ".join(("p%d=" % int(p * 100)) + fmt % xs[min(len(xs) - 1, int(p * len(xs)))] for p in ps)


def median(xs):
    xs = sorted(xs)
    n = len(xs)
    if not n:
        return None
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


PERIODS = {
    "spring": (dt.date(2026, 2, 16), dt.date(2026, 6, 19)),
    "summer": (dt.date(2026, 7, 13), dt.date(2026, 9, 13)),
}
