# How often does the expected-vehicle rule get ghost buses wrong?

Type: research
Status: resolved

## Question

[Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md) decided that, live, a departure is a ghost bus from its departure time unless a vehicle is expected to drive it:

- its assigned bus, under the draft rules in that ticket's comments, or
- a continuing bus: a vehicle on a trip of the same line that is expected back at the first stop before the departure's window closes.

If the expected vehicle loses the departure (still in the garage 3 min after departure time, or not started by the end of the window), the departure becomes a ghost bus then.

Nobody has measured how good that call is. Replay it on the legacy logs for spring 2026 and Summer School 2026, as if live:

- **False ghost buses**: departures called a ghost bus that a vehicle then started. How many, and for how long was the wrong ghost bus shown?
- **Missed ghost buses**: departures with an expected vehicle that turned out to be ghost buses. How many, and how long until the rule noticed?
- Split both by line, semester status and which kind of expected vehicle it was.
- The legacy logs have no listings. Infer them as [presence.py](../assets/logger-storage/presence.py) did.
- "Expected back" needs an arrival estimate for the continuing bus's trip. Use the line's median trip duration in that semester status, from departures within ±30 min.
- Which parts of the rule cause most errors? Would a different garage wait (3 min) or listing offset (8 ± 1 min) fix them?
- Is the call good enough to show a ghost bus from its departure time, or does the map need a softer state until the window closes? The answer feeds [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md).

## Comments

From [Did the Sarı-Kırmızı 17:05 departure leave at 17:00 in winter?](09-sari-kirmizi-1705-winter.md):

- **A case this replay can't see: an assigned bus that leaves for another service.** It keeps its departure until the window closes. In Nov 2025–Jan 2026, 06 GE 5352 ran a temporary extra service at about 17:00; whether upstream listed it is unknown.
  - Spring and Summer School have no such runs, and fall 2025's garage rows are only in the 2026-01-18 backup.
  - It's handled in [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md).

## Answer

The draft rule gets about 1 in 16 departures wrong, split evenly between false and missed ghost buses. False ghost buses last about a minute and are fine to show from the departure time. Missed ones mislead for the whole window, so the rule's weak spot is a waiting or continuing bus that never comes. Findings, scripts and outputs: branch `research/expected-vehicle-accuracy` (commit `e5b27cb`), `.scratch/ring-tracker-v1/research/expected-vehicle-accuracy.md`.

- **What was replayed**: 4,816 departures the logs cover, 3,775 in Spring 2026 and 1,041 in Summer School 2026. Holidays, days with no rows and 2026-07-13..14 (hourly service) are excluded.
  - Listings are inferred as `presence.py` did (1,518 against its 1,520). Starts use the rule from [How reliably can a logged trip be matched to its departure?](01-trip-departure-matching.md), on each vehicle's rows from both tables.
  - A continuing bus (a "returning vehicle" in the research files) is one still listed at the departure time. It's expected only for the first departure its return fits before the window closes. Its return is its start plus the line's median trip duration from earlier days. The literal reading, "still on its trip", gives 1,510 false ghost buses.
- **False ghost buses: 174 (3.6%)**, spring 148 (3.9%) and Summer School 26 (2.5%).
  - The wrong ghost bus shows until the vehicle leaves the first stop: p50 1.1 min, p90 2.7 min.
  - Causes:
    - the vehicle was listed only 0–7 min before the departure (96)
    - a vehicle changed line without a new listing, mostly Sarı-Kırmızı 17:35 → Kahverengi 18:20 (26)
    - the vehicle was listed over 15 min early with no trip in between (23)
- **Missed ghost buses: 132 (2.7%)**, spring 96 (2.5%) and Summer School 36 (3.5%).
  - The garage check caught 39 at +3 min. The other 93 were noticed only when the window closed, p50 10 min.
  - Causes:
    - a continuing bus was unlisted after arriving back while an untracked vehicle drove the departure (66)
    - an assigned bus stayed in the garage (34)
- **Garage wait**: 3 min stays. The wait never changes how many ghost buses are missed, only when they're noticed. 1 min adds 28 false ghost buses; 5 min saves 2 and adds 68 wrong minutes.
- **Listing offset**: 8 ± 2 and 8 ± 3 barely help (−8 and −20 false). Accepting any listing opened 0–9 min before the departure fixes 97 false ghost buses and adds 5 missed.
- **Other rule changes the replay supports**, all without upstream colors:
  - A listed vehicle back from a trip on any line is expected for the first departure from the first stop it's nearest to.
  - A vehicle loses the departure if it is unlisted after arriving back, or back in the garage later in the window.
  - With the 0–9 min offset, those three changes get 54 false and 137 missed ghost buses, 76 + 680 wrong minutes, against 174 and 132 with 244 + 1,077.
  - Measured on its own, "loses when over 1.5 km from the first stop at +3 min" cuts 138 wrong minutes and adds 1 false ghost bus. None of 22 such vehicles started.
  - Color decides no assigned bus in these periods. For a vehicle back from a trip, the nearest first stop does as well as color.
- **An unstarted departure is due while a vehicle is expected for it, for at most 3 min past the departure time, and a ghost bus otherwise** ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). No softer state until the window closes.
  - Of departures shown as a ghost bus, a vehicle then starts 13% / 10% at +0:30 (spring / Summer School), 3% / 4% at +1:30 and 1.4% / 1.3% at +2:30.
  - A false ghost bus is on the map during 0.1–0.2% of service time. Holding ghost buses until the window closes would show all 1,168 correct ones 10–20 min late. A 2-min hold removes 146 of the 174 false ones.
- **The state that misleads is a bus waiting at the garage or a continuing bus.** Under the draft rule, a departure still in that state at +2:30 turns out to be a ghost bus 44–55% of the time. How the map should show it is in [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md).
- **Caveats**:
  - Truth is "a tracked vehicle started it", so a missed ghost bus can't be told apart from a departure nobody drove.
  - Start detection reads upstream colors to drop mid-route passes and to tell Kahverengi from Mor at A1 Kapısı. The known bad-color days fall outside these periods.
  - The new logger closes a listing after 10 polls without the plate. A tracker that goes quiet for a few minutes may then open a new listing where the replay's 330 s split kept one.
- **Where it goes next**:
  - Loss conditions for a listed vehicle that doesn't drive: [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md).
  - The 0–9 min offset and vehicles back from a trip on any line: [What should the expected-vehicle rule do with a vehicle that drives a departure it wasn't expected for?](15-unexpected-vehicle-drives-departure.md).
  - The start-rule numbers: [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md).
