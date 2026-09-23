#!/usr/bin/env python3
"""Ticket 08's union of the three legacy sources, keyed on the legacy id, and what it adds over ticket 18's
extract (ring_history + ring_archive only).

Usage: ./extract.sh && python3 union.py > out/union.txt

Reads extract/union/{history,archive,backup}.csv (extract.sh) and ticket 18's extract/t18/rows.csv (a link to
the expected-vehicle-accuracy extract that ticket 18 read). Writes extract/union/rows.csv in the same columns
as ticket 18's rows.csv, one row per legacy id, sorted by plate, poll time and id.

- A legacy id means the same row in all three sources (ticket 08). Where an id is in the backup and in a
  table, the table's row is kept, and any difference in plate, poll time or position is counted.
- Nothing is merged here: the merge to one observation per fix happens in load.py, after listings are
  inferred from rows.
"""
import collections
import csv
import datetime as dt
import os
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
U = os.path.join(HERE, "extract", "union")
T18 = os.path.join(HERE, "extract", "t18", "rows.csv")
TZ = ZoneInfo("Europe/Istanbul")
COLS = ["src", "id", "trip_id", "plate", "ts", "fix", "lat", "lng", "color"]


def read(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def month(ts):
    return dt.datetime.fromtimestamp(int(ts), TZ).strftime("%Y-%m")


def main():
    h, a, b = (read(os.path.join(U, n + ".csv")) for n in ("history", "archive", "backup"))
    t18 = read(T18)
    print("# union.py: ticket 08's union against ticket 18's extract")
    print("Rows polled before 2026-09-14 06:00 local (end of service day 2026-09-13).")
    print("  ring_history %d, ring_archive %d, 2026-01-18 backup %d" % (len(h), len(a), len(b)))
    print("  ticket 18's extract: %d rows (ring_history + ring_archive, no backup)" % len(t18))

    tables = {}
    for r in h + a:
        assert r["id"] not in tables, "id in both ring_history and ring_archive: %s" % r["id"]
        tables[r["id"]] = r
    t18ids = {r["id"] for r in t18}
    print("\n## 1. Does ticket 18's extract still equal today's tables over the same window?")
    print("  ids in the tables now: %d; in ticket 18's extract: %d; in one and not the other: %d / %d" % (
        len(tables), len(t18ids), len(set(tables) - t18ids), len(t18ids - set(tables))))
    moved = sum(1 for r in t18 if r["id"] in tables and tables[r["id"]]["src"] != r["src"])
    diff = sum(1 for r in t18 if r["id"] in tables and any(
        tables[r["id"]][k] != r[k] for k in ("plate", "ts", "lat", "lng")))
    print("  rows the cleaner moved between the two tables since: %d; rows whose plate/time/position differ: %d" % (
        moved, diff))

    print("\n## 2. The backup against the tables")
    bids = {r["id"]: r for r in b}
    both = [i for i in bids if i in tables]
    conflict = [i for i in both if any(bids[i][k] != tables[i][k] for k in ("plate", "ts", "lat", "lng"))]
    lo, hi = min(int(r["ts"]) for r in b), max(int(r["ts"]) for r in b)
    in_window_tables = [r for r in tables.values() if lo <= int(r["ts"]) <= hi]
    print("  backup spans %s .. %s" % (dt.datetime.fromtimestamp(lo, TZ), dt.datetime.fromtimestamp(hi, TZ)))
    print("  ids in both: %d, of which plate/time/position differ: %d" % (len(both), len(conflict)))
    print("  backup rows missing from the tables (the union adds these): %d" % (len(bids) - len(both)))
    print("  table rows inside the backup's span missing from the backup: %d" % sum(
        1 for r in in_window_tables if r["id"] not in bids))
    add = [r for i, r in bids.items() if i not in tables]
    by_m = collections.Counter(month(r["ts"]) for r in add)
    tot_m = collections.Counter(month(r["ts"]) for r in t18)
    print("  %-8s %10s %10s" % ("month", "t18 rows", "+ backup"))
    for m in sorted(set(by_m) | {k for k in tot_m if k <= "2026-01"}):
        print("  %-8s %10d %10d" % (m, tot_m[m], by_m[m]))

    union = dict(tables)
    for i, r in bids.items():
        union.setdefault(i, r)
    rows = sorted(union.values(), key=lambda r: (r["plate"], int(r["ts"]), int(r["id"])))
    with open(os.path.join(U, "rows.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r[k] for k in COLS})
    print("\n## 3. The union")
    print("  rows %d = ticket 18's %d + %d from the backup only" % (len(rows), len(t18), len(rows) - len(t18)))
    print("  by source: %s" % dict(collections.Counter(r["src"] for r in rows)))
    print("  plates: %d" % len({r["plate"] for r in rows}))
    print("  written to extract/union/rows.csv")


if __name__ == "__main__":
    main()
