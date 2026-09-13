"""Vehicle-level patterns behind ghost buses. Run: python3 vehicles.py > vehicles.txt
Reuses analyze.py's departures (set D: non-holiday, no Mor 00:30, no zero-row days, no outages)."""
import collections
import contextlib
import io

with contextlib.redirect_stdout(io.StringIO()):
    import analyze as A
from common import *

pct = A.pct
days = sorted({d["day"] for d in A.S2 if d["day"].weekday() < 5 and not d["temp"]})
absent = {k: all(not x["tracked"] for x in v) for k, v in A.dl.items()}

print("## co-absence of lines on default-schedule weekdays (line absent all day)")
for a, b in [("KAH", "LAC"), ("KAH", "MOR"), ("LAC", "MOR"), ("SK", "MOR"), ("SK", "KAH")]:
    na = sum(1 for d in days if absent.get((d, a)))
    nb = sum(1 for d in days if absent.get((d, b)))
    both = sum(1 for d in days if absent.get((d, a)) and absent.get((d, b)))
    print(f"  P({b} absent | {a} absent) = {pct(both, na)} (n={na});  P({b} absent) = {pct(nb, len(days))}")
k = collections.Counter(sum(bool(absent.get((d, l))) for l in ("KAH", "LAC", "MOR")) for d in days)
print("  weekdays by number of evening lines (KAH, LAC, MOR) absent all day:", dict(sorted(k.items())))

print("\n## line sequence per plate per default weekday (tracked departures only, consecutive repeats collapsed)")
chains = collections.Counter()
for day in days:
    seq = collections.defaultdict(list)
    for line in LINE_ORDER:
        for x in A.dl.get((day, line), []):
            if x["tracked"]:
                main = min(x["cands"], key=lambda t: abs(t["m0"] - x["m"]))
                seq[main["plate"]].append((x["e0"], line))
    for p, s in seq.items():
        out = []
        for _, l in sorted(s):
            if not out or out[-1] != l:
                out.append(l)
        chains[">".join(out)] += 1
tot = sum(chains.values())
for c, n in chains.most_common(15):
    print(f"  {c}: {n} ({pct(n, tot)})")
print(f"  plate-days: {tot}")

print("\n## plates logged per month: service days with >=1 row (non-holiday) / days the logger had any row")
months = sorted({f"{d:%Y-%m}" for d in A.all_days})
up = collections.Counter(f"{d:%Y-%m}" for d in A.all_days if A.rows_day[d] and d not in HOLIDAYS)
plate_m = collections.defaultdict(collections.Counter)
for t in A.trips:
    if t["day"] not in HOLIDAYS and A.FIRST_DAY <= t["day"] <= A.LAST_DAY:
        plate_m[t["plate"]][t["day"]] = 1
print("| plate | " + " | ".join(m[2:] for m in months) + " |")
print("|---|" + "---|" * len(months))
print("| logger-up days | " + " | ".join(str(up[m]) for m in months) + " |")
for p in sorted(plate_m, key=lambda p: -len(plate_m[p])):
    mc = collections.Counter(f"{d:%Y-%m}" for d in plate_m[p])
    print(f"| {p} | " + " | ".join(str(mc[m]) for m in months) + " |")
fleet = [v["plate"] for v in json.load(open(os.path.join(RING_DATA, "vehicles.json")))]
print("fleet plates never logged:", sorted(set(fleet) - set(plate_m)), "; logged plates not in fleet:", sorted(set(plate_m) - set(fleet)))

print("\n## per month: plates seen vs untracked share (set D)")
for m in months:
    sel = [d for d in A.S2 if f"{d['day']:%Y-%m}" == m]
    ps = {p for p in plate_m if any(f"{d:%Y-%m}" == m for d in plate_m[p])}
    if sel:
        print(f"  {m}: plates seen {len(ps)}, untracked {pct(sum(not d['tracked'] for d in sel), len(sel))}")

print("\n## Sarı-Kırmızı trip ids per default weekday on days SK was logged (why a naive count looks near-complete)")
ids_all, ids_hist, tracked = [], [], []
for day in days:
    ts = A.by_day_line.get((day, "SK"), [])
    if not ts:
        continue
    ids_all.append(len(ts))
    ids_hist.append(sum(t["src"] == "h" for t in ts))
    tracked.append(sum(x["tracked"] for x in A.dl[(day, "SK")]))
import statistics
print(f"  days {len(ids_all)}; median distinct trip ids (both tables) {statistics.median(ids_all)}, "
      f"history only {statistics.median(ids_hist)}, departures tracked {statistics.median(tracked)} of 26")
