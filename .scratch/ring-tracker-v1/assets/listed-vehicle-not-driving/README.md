# listed-vehicle-not-driving

Scripts behind [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](../../issues/14-listed-vehicle-not-driving.md).

They import the expected-vehicle replay (`rule.py`, `common.py`, `report.py`) from branch `research/expected-vehicle-accuracy` (commit `e5b27cb`), folder `.scratch/ring-tracker-v1/research/expected-vehicle-accuracy/`, and read its gitignored `extract/state.pkl`. Point `EVA_DIR` at that folder; it defaults to the worktree the session used. Every rule change is a `rule.replay` keyword:

| keyword | loss condition |
|---|---|
| `unlist="arrived"` | a continuing bus that upstream unlists after it arrived back |
| `garage_any=True` | back in the garage later in the window |
| `far=1500` | over 1.5 km from the first stop at +3 min (the garage check at +3 applies to every expected vehicle) |
| `tie="near"` | no upstream colour in ties |
| `tol_lo=0, tol_hi=9, idle="near_next"` | the candidate changes still open in [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](../../issues/15-unexpected-vehicle-drives-departure.md) |

## The 2-min garage dwell

`make_dwell_build.py` writes `build_dwell.py`: the replay's `build.py`, with a row counting as in the garage only once the vehicle has been inside the polygon for `DWELL` s straight. To build a dwelled state beside the original:

```bash
python3 make_dwell_build.py /tmp/build_dwell.py
mkdir dwell120 && ln -s "$EVA_DIR/extract/rows.csv" dwell120/rows.csv
RING_EXTRACT_DIR=$PWD/dwell120 DWELL=120 python3 /tmp/build_dwell.py > dwell120/build.txt
```

Then run any script with `RING_EXTRACT_DIR=$PWD/dwell120`. Files in `out/` ending `-dwell120` came from that state, the rest from the original.

## Scripts

- `matrix2.py`: false and missed ghost buses and wrong minutes, for each loss condition added in turn, with and without the ticket-15 changes. The headline numbers.
- `rider16.py`: the replay's rider view (share of waiting or continuing buses that turn out ghost buses, by minutes past departure time) under the draft, the adopted rule, and the adopted rule with the ticket-15 changes.
- `loss_matrix.py`, `missed_breakdown.py`: the first pass over the loss conditions, including the rejected ones (a flat +5 min deadline, losing an assigned bus on any unlisting, a continuous far check).
- `ge5352.py`: 06 GE 5352's distance from `a2Metro` at 17:05, 17:08, 17:12 and 17:15 on each winter extra-service day.
- `garage_geom.py`: how close stops and section paths come to the garage polygon.
- `lost_garage.py`, `garage_depth.py`: the trips that ended as lost because they entered the garage, split into stray fixes and real stays by how many rows fell inside, how deep and for how long.
- `garage_firings.py`: what the garage conditions fired on in the replay, and what the vehicle did next.
- `campus.py`: whether every stop lies inside the campus polygon, plus two vehicles' days checked against it.
