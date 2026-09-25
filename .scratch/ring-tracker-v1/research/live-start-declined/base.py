"""Shared setup for declined.py: load ticket 08's import the way ticket 19 did, and reproduce its numbers.

Imported, not run on its own. Reuses unchanged:
- research/undecided-start-sequencing/load.py (rows -> one observation per fix, 330 s listings, 2-min garage
  stay) and undecided.py's decide() (ticket 18's rules B and C with a policy for which starts open a trip);
- research/start-line-without-colors/starts.py (leave-events, candidates, windows, trajectory fit, drove_check)
  and paths.py (section paths, plain distance-to-path);
- research/expected-vehicle-accuracy/build.py (ticket 01's matching) and common.py (static data).

The extract is ticket 19's, read through the symlink extract/union -> that worktree's extract/union/. It is
never written. A cache of the loaded observations and leave-events goes to extract/cache.pkl (gitignored).
"""
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RESEARCH = os.path.dirname(HERE)
UND = os.path.join(RESEARCH, "undecided-start-sequencing")
sys.path.insert(0, UND)

import load as LOAD  # noqa: E402  (puts ticket 18's and expected-vehicle-accuracy's folders on sys.path)
import undecided as UNDEC  # noqa: E402

import build as EVABUILD  # noqa: E402
from common import daterange, timetable  # noqa: E402
from starts import FIRST_DAY, LAST_DAY, collect_events  # noqa: E402

ROWS = os.path.join(HERE, "extract", "union", "rows.csv")
CACHE = os.path.join(HERE, "extract", "cache.pkl")

# Ticket 19's import numbers (out/undecided.txt §5 on branch research/undecided-start-sequencing):
# (starts in scope, invented trips, departures tracked, departures)
EXPECT = {("B", "live-alt"): (6388, 1, 6387, 10061),
          ("B", "all"): (6387, 1, 6386, 10061),
          ("C", "all"): (6387, 0, 6387, 10061),
          ("C", "alt"): (6387, 0, 6387, 10061)}


def load_import():
    """(plates, info, events, zero_days) for the import variant, cached."""
    if os.path.exists(CACHE) and os.path.getmtime(CACHE) > os.path.getmtime(ROWS):
        with open(CACHE, "rb") as f:
            return pickle.load(f)
    plates, info = LOAD.load(ROWS, merge=True, dwell=True)
    zero_days = {d for d in daterange(FIRST_DAY, LAST_DAY) if timetable(d)[1] and info["days_with_rows"][d] == 0}
    events = collect_events(plates)
    out = (plates, info, events, zero_days)
    with open(CACHE, "wb") as f:
        pickle.dump(out, f, protocol=pickle.HIGHEST_PROTOCOL)
    return out


def summary(starts, zero_days):
    deps = EVABUILD.match(starts, FIRST_DAY, LAST_DAY, zero_days)
    ss = [s for s in starts if FIRST_DAY <= s["day"] <= LAST_DAY]
    return (len(ss), sum(1 for s in ss if not s["dep"]), sum(1 for D in deps if D["start"]), len(deps)), deps


def reproduce(plates, events, zero_days):
    """Run ticket 19's decide() for the runs in EXPECT and assert its numbers. Returns {run: (starts, deps)}."""
    res = {}
    for run, want in EXPECT.items():
        st = UNDEC.decide(plates, events, *run)
        got, deps = summary(st, zero_days)
        assert got == want, "ticket 19's %s/%s does not reproduce: got %s, want %s" % (run + (got, want))
        res[run] = (st, deps)
    return res
