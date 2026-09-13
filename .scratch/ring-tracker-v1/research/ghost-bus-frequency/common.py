"""Shared helpers: schedules, holidays, service days, trip -> line classification.

Sources:
  docs/ring-data/lines.json                       default schedule + weekend flag
  docs/ring-data/calendar/temporary-schedule.json summer school 2026-07-13..2026-09-13
  docs/ring-data/calendar/holidays.md             holidays (incl. arife days and bridge days)
Times: Europe/Istanbul is fixed UTC+3 all year (no DST since 2016), so a fixed offset is used.
A service day runs 06:00 -> 06:00 local (legacy service_time is seconds since 06:00), so Mor's
00:30 departure belongs to the previous calendar day's service day.
"""
import csv
import datetime as dt
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
RING_DATA = os.environ.get("RING_DATA", "/Users/ulassekerci/Developer/ring-tracker/docs/ring-data")
DATA = os.path.join(HERE, "data")

LOCAL = dt.timezone(dt.timedelta(hours=3))
SVC_START_H = 6

LINE_KEYS = {
    "Sarı-Kırmızı Ring": "SK",
    "Kahverengi Ring": "KAH",
    "Lacivert Ring": "LAC",
    "Mor Ring": "MOR",
    "Gri Ring Sabah": "GS",
    "Gri Ring Akşam": "GA",
}
TEMP_NAME_ALIASES = {"Gri Ring Gündüz": "Gri Ring Sabah", "Gri Ring Gece": "Gri Ring Akşam"}
LINE_ORDER = ["SK", "KAH", "LAC", "MOR", "GS", "GA"]
DURATION_MIN = {}  # line -> scheduled minutes first stop to last stop

COLOR_LINE = {"#FFFF57": "SK", "#FF0000": "SK", "#A64D00": "KAH", "#0000FF": "LAC", "#9600CD": "MOR", "#737373": "GRAY"}
# Gray trips are split by start time: Gri Ring Sabah's last departure is 18:30 and Gri Ring Akşam's
# first is 19:30 (temporary schedule: 18:30 / 20:30), so 19:05 local separates them.
GRAY_SPLIT_SVC_MIN = (19 * 60 + 5) - SVC_START_H * 60


def hhmm_to_svc_min(s):
    h, m = (int(x) for x in s.replace(".", ":").split(":"))
    mins = h * 60 + m
    if h < SVC_START_H:
        mins += 24 * 60
    return mins - SVC_START_H * 60


def _load():
    lines = json.load(open(os.path.join(RING_DATA, "lines.json")))["lines"]
    default, weekend = {}, {}
    for l in lines:
        k = LINE_KEYS[l["name"]]
        default[k] = [hhmm_to_svc_min(x) for x in l["departures"]]
        weekend[k] = l["weekend"]
        DURATION_MIN[k] = max(s["mins"] for sec in l["sections"] for s in sec["stops"])
    t = json.load(open(os.path.join(RING_DATA, "calendar", "temporary-schedule.json")))
    temp = {}
    for l in t["schedule"]:
        k = LINE_KEYS[TEMP_NAME_ALIASES.get(l["name"], l["name"])]
        temp[k] = [hhmm_to_svc_min(x) for x in l["departures"]]
    trange = (dt.date.fromisoformat(t["start_date"]), dt.date.fromisoformat(t["end_date"]))
    return default, weekend, temp, trange


DEFAULT, WEEKEND, TEMP, TEMP_RANGE = _load()


def _daterange(a, b):
    d = dt.date.fromisoformat(a)
    e = dt.date.fromisoformat(b)
    while d <= e:
        yield d
        d += dt.timedelta(days=1)


# holidays.md, restricted to the logged period (2025-09-25 onward). Arife (half-day) eves are
# excluded as whole days; the 2026 Kurban Bayramı bridge (May 23-31) is excluded in full.
HOLIDAYS = set()
for a, b in [
    ("2025-10-28", "2025-10-29"),  # Cumhuriyet Bayramı arife + day
    ("2026-01-01", "2026-01-01"),  # Yılbaşı
    ("2026-03-19", "2026-03-22"),  # Ramazan Bayramı arife + 3 days (not extended)
    ("2026-04-23", "2026-04-23"),
    ("2026-05-01", "2026-05-01"),
    ("2026-05-19", "2026-05-19"),
    ("2026-05-23", "2026-05-31"),  # Kurban Bayramı, extended to 9 days
    ("2026-07-15", "2026-07-15"),
    ("2026-08-30", "2026-08-30"),
]:
    HOLIDAYS.update(_daterange(a, b))

LOG_START = dt.date(2025, 9, 25)


def service_day(epoch):
    """(service date, minutes since 06:00 local) for a UTC epoch."""
    local = dt.datetime.fromtimestamp(epoch, LOCAL)
    shifted = local - dt.timedelta(hours=SVC_START_H)
    return shifted.date(), shifted.hour * 60 + shifted.minute + shifted.second / 60


def svc_epoch(day, svc_min):
    base = dt.datetime(day.year, day.month, day.day, SVC_START_H, 0, tzinfo=LOCAL)
    return base.timestamp() + svc_min * 60


def is_temp(day):
    return TEMP_RANGE[0] <= day <= TEMP_RANGE[1]


def schedule_for(day):
    """{line: [departure svc minutes]} scheduled on this service day (weekend flag decides the days)."""
    src = TEMP if is_temp(day) else DEFAULT
    wk = day.weekday() >= 5
    return {k: v for k, v in src.items() if WEEKEND[k] == wk}


def all_departures_any_day(day):
    """Every line's departures from the day's schedule source, ignoring the weekend flag."""
    return TEMP if is_temp(day) else DEFAULT


def classify(colors, start_svc_min):
    cs = colors.split("|")
    lines = {COLOR_LINE.get(c, "?") for c in cs}
    if len(lines) != 1:
        return "MIXED"
    l = lines.pop()
    if l == "GRAY":
        return "GS" if start_svc_min < GRAY_SPLIT_SVC_MIN else "GA"
    return l


def load_trips():
    out = []
    for r in csv.DictReader(open(os.path.join(DATA, "trips.csv"))):
        t0, t1 = int(r["t0"]), int(r["t1"])
        day, m0 = service_day(t0)
        r.update(
            t0=t0, t1=t1, n=int(r["n"]), max_gap=int(r["max_gap"]), n_gap60=int(r["n_gap60"]),
            n_gap180=int(r["n_gap180"]), day=day, m0=m0, dur_min=(t1 - t0) / 60,
        )
        r["line"] = classify(r["colors"], m0)
        out.append(r)
    return out


def load_minutes():
    out = []
    for r in csv.DictReader(open(os.path.join(DATA, "minutes.csv"))):
        out.append((int(r["minute"]), int(r["n"]), int(r["plates"]), r["colors"]))
    return out
