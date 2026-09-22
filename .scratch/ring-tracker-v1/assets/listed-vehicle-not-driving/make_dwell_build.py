"""Writes build_dwell.py: the research's build.py with a garage dwell. A row counts as in the garage only once the
vehicle has been inside the polygon continuously for DWELL s (default 120). Run the result with RING_EXTRACT_DIR
pointing at a folder holding a rows.csv symlink, so the original state.pkl is left alone."""
import os, sys
rd = os.environ.get("EVA_DIR", "/Users/ulassekerci/Developer/ring-tracker/.claude/worktrees/agent-a28cf1d0f7295a93c/.scratch/ring-tracker-v1/research/expected-vehicle-accuracy")
dst = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_dwell.py")
s = open(os.path.join(rd, "build.py")).read()
s = s.replace('sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))', 'sys.path.insert(0, %r)' % rd)
old = '''            "gar": [in_garage(x[2], x[3]) for x in rs],
        }'''
new = '''            "gar": [in_garage(x[2], x[3]) for x in rs],
        }
        # dwell: a row counts as in the garage only once the vehicle has been inside continuously for DWELL s
        g, ts, out, run0 = plates[p]["gar"], plates[p]["ts"], [], None
        for i in range(len(g)):
            run0 = (ts[i] if run0 is None else run0) if g[i] else None
            out.append(bool(g[i]) and ts[i] - run0 >= DWELL)
        plates[p]["gar"] = out'''
assert old in s
s = s.replace(old, new).replace("GAP = 330", "GAP = 330\nDWELL = int(os.environ.get('DWELL', '120'))")
open(dst, "w").write(s)
