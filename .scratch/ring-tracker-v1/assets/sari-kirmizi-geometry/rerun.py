"""Re-run the off-route share judging distance against the WHOLE path (what "off-route" means),
and measure what the window artifact did to the >60 s fix gaps reported in fix-gaps.md."""
import sys, os, csv, pickle, json, collections, datetime, zoneinfo
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
os.environ.setdefault("RING_DATA", os.path.join(os.path.dirname(__file__), "ringdata"))
from geom import build_lines, to_xy
D=os.path.dirname(__file__); TZ=zoneinfo.ZoneInfo("Europe/Istanbul")
LINES=build_lines(); STOPS=json.load(open(os.path.join(os.environ["RING_DATA"],"stops.json")))
SIDS=list(STOPS); SX,SY=to_xy(np.array([STOPS[s]["lat"] for s in SIDS]),np.array([STOPS[s]["lng"] for s in SIDS]))
B=pickle.load(open(os.path.join(D,"out","offroute.pkl"),"rb"))
line_of={r["trip_id"]:r["line"] for r in B["recs"]}
PERIODS=[("fall-early","2025-09-29","2025-11-02"),("fall-fast","2025-11-03","2026-01-17"),
         ("spring","2026-02-16","2026-06-19"),("summer","2026-07-13","2026-09-13")]
def period(day):
    for n,a,b in PERIODS:
        if a<=day<=b: return n
    return None
def merge(rows):
    out=[]
    for r in rows:
        if out and out[-1][1]==r[1] and out[-1][2]==r[2]: continue
        out.append(r)
    return out
trips=collections.defaultdict(list)
with open(os.path.join(D,"data","history.csv")) as f:
    for r in csv.DictReader(f):
        trips[r["trip_id"]].append((int(r["ts"]),float(r["lat"]),float(r["lng"])))

tot=off_true=0
per_line=collections.defaultdict(lambda:[0,0])
gap_old=collections.Counter(); gap_new=collections.Counter()
far=[]
for tid,rows in trips.items():
    if tid not in line_of: continue
    P=LINES[line_of[tid]]["path"]
    rows=merge(sorted(rows))
    if len(rows)<5: continue
    ts=np.array([r[0] for r in rows],float)
    xs,ys=to_xy(np.array([r[1] for r in rows]),np.array([r[2] for r in rows]))
    day=datetime.datetime.fromtimestamp(ts[0],TZ).strftime("%Y-%m-%d"); pd_=period(day)
    dtv=np.empty(len(ts))
    for i in range(len(ts)):
        t=np.clip(((xs[i]-P.ax)*P.dx+(ys[i]-P.ay)*P.dy)/P.seglen2,0,1)
        dtv[i]=np.min(np.hypot(xs[i]-(P.ax+t*P.dx), ys[i]-(P.ay+t*P.dy)))
    tot+=len(ts); off_true+=int(np.sum(dtv>80))
    per_line[line_of[tid]][0]+=len(ts); per_line[line_of[tid]][1]+=int(np.sum(dtv>80))
    for i in np.where(dtv>80)[0]:
        d=np.hypot(SX-xs[i],SY-ys[i]); k=int(np.argmin(d))
        far.append((SIDS[k],float(d[k]),float(dtv[i]),day,tid))
    if pd_ is None: continue
    # fix gaps: old = between fixes kept by the 80 m window filter; new = between fixes kept by d_true
    old_keep=np.array([o for o in range(len(ts))])  # recompute window filter
    # window filter
    s_prev,t_prev,offc,first=0.0,ts[0],0,True
    keep_old=[]
    for i in range(len(ts)):
        dt=max(0,ts[i]-t_prev); hi=s_prev+(1500 if first else max(400.0,30.0*dt))
        if offc>=5: hi=s_prev+3000
        s,d=P.project_range(xs[i],ys[i],s_prev-50,hi)
        if d<=80:
            s_prev=max(s_prev,s); t_prev=ts[i]; offc=0; first=False; keep_old.append(i)
        else: offc+=1
    keep_new=list(np.where(dtv<=80)[0])
    for keep,ctr in ((keep_old,gap_old),(keep_new,gap_new)):
        k=np.array(keep)
        if len(k)<2: continue
        g=np.diff(ts[k])
        ctr["n"]+=len(g); ctr[">60"]+=int(np.sum(g>60)); ctr[">45"]+=int(np.sum(g>45)); ctr[">30"]+=int(np.sum(g>30))

print(f"fixes (merged): {tot}")
print(f"\n== TRUE off-route rate (distance to the whole path > 80 m)")
print(f"  {off_true} of {tot} fixes = {100*off_true/tot:.3f}%")
print(f"  the window filter dropped 14,876 = {100*14876/tot:.3f}%  -- {14876/max(off_true,1):.0f}x too many")
print(f"\n{'line':<22}{'fixes':>9}{'off-route':>11}{'share':>9}")
for n,(a,b) in sorted(per_line.items(), key=lambda kv:-kv[1][1]):
    print(f"{n:<22}{a:>9}{b:>11}{100*b/a:>8.3f}%")
print(f"\n== gaps between consecutive KEPT fixes, in the four fix-gaps.md periods")
print(f"{'filter':<26}{'n':>9}{'>30 s':>10}{'>45 s':>10}{'>60 s':>10}")
for name,c in (("80 m window (fix-gaps.md)",gap_old),("80 m from the path",gap_new)):
    print(f"{name:<26}{c['n']:>9}{100*c['>30']/c['n']:>9.2f}%{100*c['>45']/c['n']:>9.2f}%{100*c['>60']/c['n']:>9.2f}%")
red=100*(gap_old['>60']/gap_old['n']-gap_new['>60']/gap_new['n'])/(gap_old['>60']/gap_old['n'])
print(f"\n  gaps over 60 s fall by {red:.0f}% once the turnaround fixes are kept")
print(f"  ({gap_old['>60']} -> {gap_new['>60']})")
print(f"\n== the {len(far)} genuinely off-route fixes, by nearest stop")
c=collections.Counter(f[0] for f in far)
for sid,n in c.most_common(12):
    sub=[f for f in far if f[0]==sid]
    print(f"  {sid:<22}{n:>5}   dist to path p50 {np.percentile([f[2] for f in sub],50):>6.0f} m   dist to that stop p50 {np.percentile([f[1] for f in sub],50):>6.0f} m")
