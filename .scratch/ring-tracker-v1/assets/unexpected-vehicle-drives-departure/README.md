# unexpected-vehicle-drives-departure

Scripts behind [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](../../issues/15-unexpected-vehicle-drives-departure.md).

They import the expected-vehicle replay (`rule.py`, `common.py`, `causes.py`) from branch `research/expected-vehicle-accuracy` (commit `e5b27cb`), folder `.scratch/ring-tracker-v1/research/expected-vehicle-accuracy/`. Point `EVA_DIR` at that folder; it defaults to the worktree the session used.

Every run uses the 2-min garage dwell state, built as in [listed-vehicle-not-driving](../listed-vehicle-not-driving/README.md#the-2-min-garage-dwell), and passes `RING_EXTRACT_DIR` pointing at it. The base rule is the one adopted in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](../../issues/14-listed-vehicle-not-driving.md): `unlist="arrived", garage_any=True, far=1500, tie="near"`. This ticket adds `tol_lo=0, tol_hi=9, idle="near_next"`.

## Scripts

- `split.py`: each change on its own and together, other offset windows, and colour in its two places. Also the causes of the false and missed ghost buses before and after, and every departure each change moves. The headline numbers.
- `residual.py`: the 55 false ghost buses left, one line each. It also covers two rejected rules:
  - a "standby" vehicle, where a listing that assigns nothing is still expected for the next departure from its nearest first stop, within 60, 30 or 20 min;
  - an upper bound for letting a listing opened after the departure time take the departure back.
- `phases.py`: whether "same line while on its trip, nearest first stop once back" gives the same calls as the replay's overlapping reading, whether a vehicle is ever expected for two departures at once, and whether the idle vehicle's 60-min limit matters.

Outputs are in `out/`, each ending `-dwell120`.
