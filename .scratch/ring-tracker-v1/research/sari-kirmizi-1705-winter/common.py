"""Shared helpers: service days, timetables from data/schedule.json, semesters, trip loading.

Ported from research/trip-departure-matching/common.py, re-pointed at the current static data:
data/schedule.json (default, temporary incl. `unknown`, holidays), data/lines.json, data/stops.json,
data/semesters.json.
"""
import datetime as dt
import json
import os
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
DATA = os.path.join(ROOT, "data")
EXTRACT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
TZ = ZoneInfo("Europe/Istanbul")

SCHED = json.load(open(os.path.join(DATA, "schedule.json")))
LINES = json.load(open(os.path.join(DATA, "lines.json")))["lines"]
STOPS = json.load(open(os.path.join(DATA, "stops.json")))
SEMESTERS = json.load(open(os.path.join(DATA, "semesters.json")))["dates"]

# Color -> line group. Gray is two lines (Sabah, Akşam) sharing one color.
FAMILY = {"#FFFF57": "SK", "#FF0000": "SK", "#A64D00": "KAH", "#0000FF": "LAC", "#9600CD": "MOR", "#737373": "GRAY"}
LINE_GROUP = {"yellow-red": "SK", "brown": "KAH", "blue": "LAC", "purple": "MOR", "gray-day": "GRAY", "gray-night": "GRAY"}
GROUP_NAME = {"SK": "Sarı-Kırmızı", "KAH": "Kahverengi", "LAC": "Lacivert", "MOR": "Mor", "GRAY": "Gri"}
FIRST_STOP = {"SK": "a2Metro", "GRAY": "a2Metro", "KAH": "a1Kapisi", "MOR": "a1Kapisi", "LAC": "doguYurtlar"}


def _d(s):
    return dt.date.fromisoformat(s)


def service_day(epoch):
    """Service day = local date of (poll time - 6 h)."""
    return (dt.datetime.fromtimestamp(epoch, TZ) - dt.timedelta(hours=6)).date()


def local(epoch):
    return dt.datetime.fromtimestamp(epoch, TZ)


def hm(epoch):
    return local(epoch).strftime("%H:%M:%S") if epoch else "-"


def timetable(day):
    """(label, block) for a service day. label: 'holiday', 'default', a temporary schedule's name.
    block is the {line id: [HH:MM]} dict in force, or None for holidays and `unknown` schedules."""
    iso = day.isoformat()
    for h in SCHED["holidays"]:
        if h["start"] <= iso <= h["end"]:
            return "holiday", None
    wk = "weekends" if day.weekday() >= 5 else "weekdays"
    for t in SCHED["temporary"]:
        if t["start"] <= iso <= t["end"]:
            return t["name"], (None if t.get("unknown") else t.get(wk, {}))
    return "default", SCHED["default"][wk]


def period(day):
    label, block = timetable(day)
    if label == "holiday":
        return "holiday"
    if block is None:
        return "unknown"
    return "default" if label == "default" else "temporary"


def semester(day):
    iso = day.isoformat()
    for s in SEMESTERS:
        if s["start_date"] <= iso <= s["end_date"]:
            return s["name"]
    return None


def departures(day):
    """All departures of the timetable in force on a service day: sorted [(epoch, line id)]."""
    _, block = timetable(day)
    out = []
    for line_id, times in (block or {}).items():
        for s in times:
            h, m = map(int, s.split(":"))
            d = day + dt.timedelta(days=1) if h < 6 else day
            out.append((int(dt.datetime(d.year, d.month, d.day, h, m, tzinfo=TZ).timestamp()), line_id))
    out.sort()
    return out


def at(day, hhmm):
    h, m = map(int, hhmm.split(":"))
    return int(dt.datetime(day.year, day.month, day.day, h, m, tzinfo=TZ).timestamp())


def load_trips():
    trips = []
    with open(os.path.join(EXTRACT, "trips.jsonl")) as f:
        for line in f:
            t = json.loads(line)
            rows_by_family = {}
            for color, n, _, _ in t["runs"]:
                fam = FAMILY.get(color, "?")
                rows_by_family[fam] = rows_by_family.get(fam, 0) + n
            t["families"] = rows_by_family
            t["family"] = max(rows_by_family, key=rows_by_family.get)
            t["day"] = service_day(t["t0"])
            t["period"] = period(t["day"])
            t["dur"] = (t["t1"] - t["t0"]) / 60
            trips.append(t)
    return trips
