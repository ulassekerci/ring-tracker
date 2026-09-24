# Waiting-bus prototype (throwaway)

Asset of [How should the map show a waiting or continuing bus once its departure time has passed?](../../issues/16-waiting-bus-after-departure-time.md). A copy of the [ghost-bus map prototype](../../issues/07-ghost-bus-map-ux.md) (branch `prototype/ghost-bus-map-ux`) cut down to one stop sheet and one departure at a time, with a time slider across the departure time.

The prototype (`build.py`, `src/`, `vendor/`, `prototype.html`) is on branch `prototype/waiting-bus-after-departure`, not on `main`. To bring it back: `git checkout prototype/waiting-bus-after-departure -- .scratch/ring-tracker-v1/assets/waiting-bus-after-departure`. `checks/` is on both.

## Rounds

- **Round 1** (2026-09-24): A "Say it's late", B "both stories in one row", C "grace, then ghost". The user found two scripted buses drawn twice and asked whether a bus had ever waited at its first stop and never departed. It hadn't in a way worth scripting: 218 of 234 such buses departed by +2 min, all by +5.8 (`checks/waiting_at_first_stop.py`).
- **Round 2** (2026-09-24): B dropped as confusing. D "by where the bus is" added from `checks/rider_by_place.py`. Outcomes rewritten from real cases (`checks/traces.py`). Per-line windows. Kırmızı rows name the departure as "departs 17:05 as Sarı Ring". The stop sheet head lost its colour swatches and "Next buses here".
- **Round 3** (2026-09-25): the user picked C. D was dropped because it leans on where drivers happen to wait, which can change. A was dropped because it keeps waiting until the window closes, 10–20 min. The grace went from 2 to 3 min (`checks/departure_delay.py`), and the "due" row dropped "No signal yet".

## Run

```bash
python3 .scratch/ring-tracker-v1/assets/waiting-bus-after-departure/build.py
open .scratch/ring-tracker-v1/assets/waiting-bus-after-departure/prototype.html
```

The controls (`?variant=A|C|D&scenario=<id>&outcome=<id>&t=<minutes from the departure time>`) pick a variant, a scenario, what happens next, and the time. ← → cycle variants; ▶ plays at 30 s a step. The yellow bar prints what the expected-vehicle rule of tickets 14 and 15 says at that moment.

| scenario | outcomes |
|---|---|
| `mor-2030` · assigned bus | departs 2 or 4 min late; stays in the garage; waits at A1 Kapısı then drives back into the garage; goes off duty at A1 Kapısı |
| `gri-1530` · continuing bus | the 14:30 bus back at 15:24 and departs 15:31; back at 15:33 and departs 15:34; back at 15:24 and off duty at 15:27; back at 15:33 and off duty at 15:34 |
| `kahverengi-1820` · bus back from Sarı-Kırmızı | departs 18:21 or 18:23; still at A2 Metro at 18:20, then departs 18:25; goes off duty at A1 Kapısı at 18:18 |
| `sari-1705` · nobody expected | a bus without signal drives it; a bus listed for nothing drives it; the start rule rejects a real trip (two pins for one bus) |

## What is fake

Positions, ranges and the other departures' buses come from the toy model in `src/engine.js`. `src/timeline.js` scripts the one departure each scenario is about and runs the expected-vehicle rule over it minute by minute. Geometry, timetable, plates and vehicles are real.

## checks/

Each script replays the expected-vehicle rule from branch `research/expected-vehicle-accuracy` (commit `e5b27cb`): set `EVA_DIR` to that folder and `RING_EXTRACT_DIR` to the 2-min garage-dwell state, built as in [listed-vehicle-not-driving](../listed-vehicle-not-driving/README.md). Outputs are in `checks/out/`.

- `departure_delay.py`: how late the app can first say "departed" (the first fix over 150 m from the first stop), and for a grace of 1–5 min, how many ghost buses shown at its end turn out wrong, by period and line.
- `waiting_at_first_stop.py`: expected buses still within 150 m of the first stop at +2 min, and what each did next.
- `rider_by_place.py`: of departures still shown as waiting or continuing at +0:30 … +5:30, the share that turn out ghost buses, split by where the expected bus is.
- `traces.py`: five vehicles' fixes, minute by minute, around a departure they were expected for, which the round-2 outcomes are scripted from.
