"""Clean trace of the leapfrog on a well-fitting trip."""
import sys,os,csv,pickle,json,collections
import numpy as np
sys.path.insert(0,os.path.join(os.path.dirname(__file__),"lib"))
os.environ.setdefault("RING_DATA",os.path.join(os.path.dirname(__file__),"ringdata"))
from geom import build_lines,to_xy
D=os.path.dirname(__file__);LINES=build_lines()
B=pickle.load(open(os.path.join(D,"out","offroute.pkl"),"rb"))
good={r["trip_id"]:r for r in B["recs"] if r["line"]=="Sarı-Kırmızı Ring" and r["cov"]>0.97 and r["how"]=="colour"}
cnt=collections.Counter(o["trip_id"] for o in B["off"] if o["near_stop"]=="doguYurtlar" and o["trip_id"] in good)
tid=[t for t,_ in cnt.most_common() if 8<=cnt[t]<=14][0]
print("trip",tid,"  day",good[tid]["day"],"  coverage",round(good[tid]["cov"],3))
rows=[]
with open(os.path.join(D,"data","history.csv")) as f:
    for r in csv.DictReader(f):
        if r["trip_id"]==tid: rows.append((int(r["ts"]),float(r["lat"]),float(r["lng"])))
rows.sort();m=[]
for r in rows:
    if m and m[-1][1]==r[1] and m[-1][2]==r[2]: continue
    m.append(r)
ts=np.array([r[0] for r in m],float);xs,ys=to_xy(np.array([r[1] for r in m]),np.array([r[2] for r in m]))
P=LINES["Sarı-Kırmızı Ring"]["path"]
def tru(i):
    t=np.clip(((xs[i]-P.ax)*P.dx+(ys[i]-P.ay)*P.dy)/P.seglen2,0,1)
    d=np.hypot(xs[i]-(P.ax+t*P.dx),ys[i]-(P.ay+t*P.dy));k=int(np.argmin(d))
    return float(P.cum[k]+t[k]*np.sqrt(P.seglen2[k])),float(d[k])
s_prev,t_prev,off,first=0.0,ts[0],0,True
print("\nziraat=7361  isBank pass1=7456  doguYurtlar=7869  isBank pass2=8204   (spur runs 7456->7869->8204)")
print(f"\n{'t+s':>6}{'window':>17}{'s kept':>9}{'d_win':>8}{'true s':>9}{'true d':>8}  what")
for i in range(len(ts)):
    dt=max(0,ts[i]-t_prev);hi=s_prev+(1500 if first else max(400.0,30.0*dt))
    if off>=5: hi=s_prev+3000
    lo=max(0.0,s_prev-50)
    s,d=P.project_range(xs[i],ys[i],lo,hi)
    st,dd=tru(i)
    show=7200<st<8400
    if d<=80: s_prev=max(s_prev,s);t_prev=ts[i];off=0;first=False;note=""
    else: off+=1;note="DROPPED (good fix, %.0f m from the path)"%dd
    if show: print(f"{int(ts[i]-ts[0]):>6}  [{lo:6.0f},{hi:7.0f}]{s_prev:>9.0f}{d:>8.0f}{st:>9.0f}{dd:>8.1f}  {note}")
