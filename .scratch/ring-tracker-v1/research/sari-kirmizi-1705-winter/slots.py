"""Late-afternoon Sarı-Kırmızı start slots and date buckets shared by 03_late_afternoon.py and 04_vehicles.py.

Slots by start time (local; start = leaving 150 m of a2Metro, which lags the pull-out by ~20-40 s):
  16:00 [15:57,16:12)  16:20 [16:17,16:32)  16:40 [16:37,16:50)  16:40+10 [16:50,16:55)
  ~17:00 [16:55,17:03:30)  17:05 [17:03:30,17:17)  ~17:30 [17:25,17:33:30)  17:35 [17:33:30,17:47)
  anything else: other
"""
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import local  # noqa: E402

SLOTS = [("16:00", "15:57:00", "16:12:00"), ("16:20", "16:17:00", "16:32:00"), ("16:40", "16:37:00", "16:50:00"),
         ("16:40+10", "16:50:00", "16:55:00"), ("~17:00", "16:55:00", "17:03:30"), ("17:05", "17:03:30", "17:17:00"),
         ("~17:30", "17:25:00", "17:33:30"), ("17:35", "17:33:30", "17:47:00")]
SLOT_NAMES = [s[0] for s in SLOTS] + ["other"]
WINDOW = (dt.date(2025, 11, 24), dt.date(2026, 1, 9))


def secs(hms):
    h, m, s = map(int, hms.split(":"))
    return h * 3600 + m * 60 + s


def sod(epoch):
    x = local(epoch)
    return x.hour * 3600 + x.minute * 60 + x.second


def slot(epoch):
    s = sod(epoch)
    for name, a, b in SLOTS:
        if secs(a) <= s < secs(b):
            return name
    return "other"


def bucket(day):
    if day < dt.date(2025, 9, 29):
        return "0 pre-Fall 09-25..09-28"
    if day < WINDOW[0]:
        return "1 Fall 09-29..11-23"
    if day <= WINDOW[1]:
        return "2 Fall 11-24..01-09"
    if day <= dt.date(2026, 1, 17):
        return "3 Fall 01-12..01-17"
    if day <= dt.date(2026, 6, 19):
        return "4 Spring 02-16..06-19"
    return "5 after Spring (default, out of semester)"


def short(plate):
    return plate.replace(" ", "")
