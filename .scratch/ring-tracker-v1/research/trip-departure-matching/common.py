"""Shared helpers: trip loading, service days, holidays, default and temporary schedules."""
import datetime as dt
import json
import os
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
EXTRACT = os.environ.get("RING_EXTRACT_DIR", os.path.join(HERE, "extract"))
DATA = "/Users/ulassekerci/Developer/ring-tracker/docs/ring-data"
TZ = ZoneInfo("Europe/Istanbul")

# Color -> line family. Gray is two lines (Sabah, Akşam) sharing one color.
FAMILY = {
    "#FFFF57": "SK",
    "#FF0000": "SK",
    "#A64D00": "KAH",
    "#0000FF": "LAC",
    "#9600CD": "MOR",
    "#737373": "GRAY",
}
FIRST_STOP = {"SK": "a2Metro", "GRAY": "a2Metro", "KAH": "a1Kapisi", "MOR": "a1Kapisi", "LAC": "doguYurtlar"}

# Holidays from docs/ring-data/calendar/holidays.md inside the logged range (2025-09-25 .. 2026-09-12),
# whole service days, bridge days included. Arife half-days are excluded as whole days.
HOLIDAYS = {
    dt.date(2025, 10, 28), dt.date(2025, 10, 29),
    dt.date(2026, 1, 1),
    dt.date(2026, 3, 19), dt.date(2026, 3, 20), dt.date(2026, 3, 21), dt.date(2026, 3, 22),
    dt.date(2026, 4, 23), dt.date(2026, 5, 1), dt.date(2026, 5, 19),
    *(dt.date(2026, 5, d) for d in range(23, 32)),
    dt.date(2026, 7, 15), dt.date(2026, 8, 30),
}

TEMP = json.load(open(os.path.join(DATA, "calendar/temporary-schedule.json")))
TEMP_START = dt.date.fromisoformat(TEMP["start_date"])
TEMP_END = dt.date.fromisoformat(TEMP["end_date"])
LINES = json.load(open(os.path.join(DATA, "lines.json")))["lines"]

# temporary-schedule.json names lines; map them to lines.json names
TEMP_NAME = {
    "Sarı-Kırmızı Ring": "Sarı-Kırmızı Ring",
    "Mor Ring": "Mor Ring",
    "Gri Ring Gündüz": "Gri Ring Sabah",
    "Gri Ring Gece": "Gri Ring Akşam",
}
LINE_FAMILY = {
    "Sarı-Kırmızı Ring": "SK",
    "Kahverengi Ring": "KAH",
    "Lacivert Ring": "LAC",
    "Mor Ring": "MOR",
    "Gri Ring Sabah": "GRAY",
    "Gri Ring Akşam": "GRAY",
}
WEEKEND = {l["name"]: l["weekend"] for l in LINES}


def service_day(epoch):
    """Service day = local date of (poll time - 6 h); service_time is seconds since 06:00."""
    return (dt.datetime.fromtimestamp(epoch, TZ) - dt.timedelta(hours=6)).date()


def local(epoch):
    return dt.datetime.fromtimestamp(epoch, TZ)


def period(day):
    if day in HOLIDAYS:
        return "holiday"
    if TEMP_START <= day <= TEMP_END:
        return "temporary"
    return "default"


def _hhmm(s):
    h, m = map(int, s.replace(".", ":").split(":"))
    return h, m


def departures(day, weekend_rule=True):
    """All departures on a service day as a list of (epoch, line name).

    weekend_rule: lines.json weekend=true lines run Sat/Sun only, weekend=false lines Mon-Fri only.
    The temporary schedule inherits the weekend flag of the line it names.
    """
    per = period(day)
    if per == "temporary":
        table = [(TEMP_NAME[e["name"]], e["departures"]) for e in TEMP["schedule"]]
    else:
        table = [(l["name"], l["departures"]) for l in LINES]
    is_weekend = day.weekday() >= 5
    out = []
    for name, deps in table:
        if weekend_rule and WEEKEND[name] != is_weekend:
            continue
        for s in deps:
            h, m = _hhmm(s)
            d = day + dt.timedelta(days=1) if h < 6 else day
            out.append((int(dt.datetime(d.year, d.month, d.day, h, m, tzinfo=TZ).timestamp()), name))
    out.sort()
    return out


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
