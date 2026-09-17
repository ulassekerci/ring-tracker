"""How long is a bus invisible at each turnaround under the 80 m window filter?
Counts only dropped fixes that are within 80 m of the path (good fixes thrown away),
grouped into runs, and reports the wall-clock span of each run. No monotone s needed."""
import sys,os,csv,pickle,json,collections,datetime,zoneinfo
import numpy as np
sys.path.insert(0,os.path.join(os.path.dirname(__file__),"lib"))
os.environ.setdefault("RING_DATA",os.path.join(os.path.dirname(__file__),"ringdata"))
from geom import build_lines,to_xy
D=os.path.dirname(__file__);TZ=zoneinfo.ZoneInfo("Europe/Istanbul")
LINES=build_lines();STOPS=json.load(open(os.path.join(os.environ["RING_DATA"],"stops.json")))
SIDS=list(STOPS);SX,SY=to_xy(np.array([STOPS[s]["lat"] for s in SIDS]),np.array([STOPS[s]["lng"] for s in SIDS]))
B=pickle.load(open(os.path.join(D,"out","offroute.pkl"),"rb"))
line_of={r["trip_id"]:r["line"] for r in B["recs"]}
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
runs=collections.defaultdict(list); ntrips=collections.Counter(); seen=collections.Counter()
for tid,rows in trips.items():
    if tid not in line_of: continue
    P=LINES[line_of[tid]]["path"]; rows=merge(sorted(rows))
    if len(rows)<5: continue
    ts=np.array([r[0] for r in rows],float)
    xs,ys=to_xy(np.array([r[1] for r in rows]),np.array([r[2] for r in rows]))
    dtv=np.empty(len(ts))
    for i in range(len(ts)):
        t=np.clip(((xs[i]-P.ax)*P.dx+(ys[i]-P.ay)*P.dy)/P.seglen2,0,1)
        dtv[i]=np.min(np.hypot(xs[i]-(P.ax+t*P.dx),ys[i]-(P.ay+t*P.dy)))
    s_prev,t_prev,offc,first=0.0,ts[0],0,True; dropped=[]
    for i in range(len(ts)):
        dt=max(0,ts[i]-t_prev);hi=s_prev+(1500 if first else max(400.0,30.0*dt))
        if offc>=5: hi=s_prev+3000
        s,d=P.project_range(xs[i],ys[i],s_prev-50,hi)
        if d<=80: s_prev=max(s_prev,s);t_prev=ts[i];offc=0;first=False
        else:
            offc+=1
            if dtv[i]<=80: dropped.append(i)
    seen[line_of[tid]]+=1
    if not dropped: continue
    grp=[[dropped[0]]]
    for i in dropped[1:]:
        if i==grp[-1][-1]+1: grp[-1].append(i)
        else: grp.append([i])
    hit=set()
    for g in grp:
        mid=g[len(g)//2]
        d=np.hypot(SX-xs[mid],SY-ys[mid]);k=int(np.argmin(d))
        span=ts[g[-1]]-ts[g[0]]
        runs[SIDS[k]].append(span); hit.add(SIDS[k])
    for s_ in hit: ntrips[s_]+=1
print(f"{'turnaround (nearest stop)':<26}{'runs':>7}{'trips hit':>11}{'good fixes':>12}{'blind span p50':>16}{'p90':>7}{'max':>7}")
for sid,v in sorted(runs.items(),key=lambda kv:-len(kv[1]))[:8]:
    a=np.array(v)
    nf=sum(1 for _ in v)
    print(f"{sid:<26}{len(v):>7}{ntrips[sid]:>11}{'':>12}{np.percentile(a,50):>13.0f} s{np.percentile(a,90):>7.0f}{a.max():>7.0f}")
tot=sum(len(v) for v in runs.values())
print(f"\ntotal runs of thrown-away good fixes: {tot} across {sum(seen.values())} trips")
