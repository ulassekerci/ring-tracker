# replay-reruns

Scripts behind [When does the replay rerun, and how does a line near a bar stay put?](../../issues/29-replay-reruns.md).

The replay walks forward, so a trip's errors never depend on later days. A rerun on any night is the same per-trip errors, cut at that night. `collect.py` runs the replay once and saves every error with its service day; the other scripts read that file.

## Setup

- **numpy**, in any Python 3 environment.
- **The profile-tuning research**, branch `research/profile-tuning` (commit `5abefec`), folder `.scratch/ring-tracker-v1/research/profile-tuning/`, with its gitignored `extract/` built as its `ptlib.py` says. Point `PT` at that folder. `collect.py` and `widths.py` import its `ptlib.py` and `range.py`.
- **The expected-vehicle replay**, branch `research/expected-vehicle-accuracy` (commit `e5b27cb`), folder `.scratch/ring-tracker-v1/research/expected-vehicle-accuracy/`, with its `extract/state.pkl`. Point `EVA_DIR` at that folder. Only `no_expected_vehicle.py` needs it.

```bash
PT=<.../research/profile-tuning> python3 collect.py
python3 verdicts.py > out/verdicts.txt
python3 verdicts.py --ref > out/verdicts_ref.txt
python3 by_distance.py > out/by_distance.txt
PT=<.../research/profile-tuning> python3 widths.py > out/widths.txt
EVA_DIR=<.../research/expected-vehicle-accuracy> python3 no_expected_vehicle.py > out/no_expected_vehicle.txt
```

## Scripts

- `collect.py` → `extract/rows.npz` (gitignored): every ghost-bus and tracked-bus arrival error the replay scores, with its service day, line and semester status, and how far the estimate reaches. The predictor is v1's: the 182-day profile and the pace. About 10 s.
- `verdicts.py` → `out/verdicts.txt`: what a rerun would have decided on each night of 2025-09-29..2026-09-13 under the old bars. Per line and status: trips and the three p90s, over all history, the last 182 days, or the current semester or break. Lists every night a verdict changes, and counts switch-offs per window, cadence (nightly, Mondays, semester boundaries) and margin. `--ref` splits the 10-min horizon by the unpaced estimate → `out/verdicts_ref.txt`.
- `by_distance.py` → `out/by_distance.txt`: arrival error p90 by how far the estimate reaches (minutes into the trip for a ghost bus, minutes ahead for a tracked one), and the nights a line fails at 4 min but would pass at 4.5 or 5.
- `widths.py` → `out/widths.txt`: how wide the p10–p90 range is with the factors fitted on all weeks. Per line, status and distance: the median width and the share wider than 4, 5, 6 and 8 min, and the share of arrivals inside. Then arrival error by range width. About 2 min.
- `no_expected_vehicle.py` → `out/no_expected_vehicle.txt`: departures split by whether a vehicle is expected at the departure time. How many get a start anyway, wrong ghost buses with and without the 3-min wait for departures nobody is expected for, the wait of 1–5 min for the ones somebody is, and how late buses start: the delay within which 19 in 20 started.

## What the outputs call things

The scripts keep the research's words. A "cell" is a line and semester status. "Verdicts" and "bars" are the old rules that hid a line's estimates (ghost-bus arrival p90 ≤ 4 min, tracked ≤ 2 min up to 10 min ahead and ≤ 4 min beyond), which v1 no longer has. `T` is a departure's time and `G` the wait before its ghost bus shows.
