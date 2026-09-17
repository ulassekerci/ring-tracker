"""Classify every dropped fix by WHY the window missed it: is the true along-route position
behind the window (turnaround), or far ahead of it (the projection lagging)?"""
import sys, os, csv, pickle, json, collections
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "lib"))
os.environ.setdefault("RING_DATA", os.path.join(os.path.dirname(__file__), "ringdata"))
from geom import build_lines, to_xy
from project import line_for, project_trip
D = os.path.dirname(__file__)
LINES = build_lines()

def merge(rows):
    out=[]
    for r in rows:
        if out and out[-1][1]==r[1] and out[-1][2]==r[2]: continue
        out.append(r)
    return out

B = pickle.load(open(os.path.join(D,"out","offroute.pkl"),"rb"))
line_of = {r["trip_id"]: r["line"] for r in B["recs"]}
want = set(o["trip_id"] for o in B["off"])

trips={}
with open(os.path.join(D,"data","history.csv")) as f:
    for r in csv.DictReader(f):
        if r["trip_id"] in want:
            trips.setdefault(r["trip_id"],[]).append((int(r["ts"]),float(r["lat"]),float(r["lng"])))

cls = collections.Counter(); bystop = collections.defaultdict(collections.Counter)
examples = collections.defaultdict(list)
for tid, rows in trips.items():
    P = LINES[line_of[tid]]["path"]
    rows = merge(sorted(rows))
    ts=np.array([r[0] for r in rows],float)
    xs,ys=to_xy(np.array([r[1] for r in rows]),np.array([r[2] for r in rows]))
    # unrestricted nearest point for every fix
    st=np.empty(len(ts)); dtv=np.empty(len(ts))
    for i in range(len(ts)):
        t=np.clip(((xs[i]-P.ax)*P.dx+(ys[i]-P.ay)*P.dy)/P.seglen2,0,1)
        d=np.hypot(xs[i]-(P.ax+t*P.dx), ys[i]-(P.ay+t*P.dy)); k=int(np.argmin(d))
        st[i]=P.cum[k]+t[k]*np.sqrt(P.seglen2[k]); dtv[i]=d[k]
    s_prev,t_prev,off,first=0.0,ts[0],0,True
    for i in range(len(ts)):
        dt=max(0,ts[i]-t_prev)
        hi=s_prev+(1500 if first else max(400.0,30.0*dt))
        if off>=5: hi=s_prev+3000
        lo=s_prev-50
        s,d=P.project_range(xs[i],ys[i],lo,hi)
        if d<=80:
            s_prev=max(s_prev,s); t_prev=ts[i]; off=0; first=False
        else:
            off+=1
            if dtv[i]>80: c="genuinely off-route (>80 m from the path)"
            elif st[i]<lo: c="BEHIND the window (turnaround)"
            elif st[i]>hi: c="AHEAD of the window (projection lagging)"
            else: c="inside the window but the window search missed it"
            cls[c]+=1
            # nearest stop
            examples[c].append((tid,i,float(st[i]),float(dtv[i]),lo,hi))
tot=sum(cls.values())
print(f"dropped fixes classified: {tot}\n")
for c,n in cls.most_common():
    print(f"  {n:>7} ({100*n/tot:>5.1f}%)  {c}")
