# 57: Estimates for departures that haven't started

Status: ready-for-agent
Blocked by: 45, 52

## What to build

A stop sheet says when each coming bus will be at the stop: minutes when it is within an hour, a clock time when it is later.

- **The backend loads history** and the replay's results at start-up, from the last finished nightly run, and loads them again when a newer run finishes.
- **A line shows estimates** only when the replay's results say so.
- **A departure no vehicle has started** is counted from its departure time: the departure time plus the profile's median time to each stop.

A ghost bus's pin, range and rows come with [59](59-ghost-buses-on-the-map.md). Until then its row keeps reading "running · position unknown". The rows of waiting and due buses come from [56](56-assigned-buses-waiting-and-due.md): whichever of the two tickets is built second checks them together.

Rules and numbers: [part 6](../spec.md#6-live-rules), Start-up and reading the record; [part 5](../spec.md#5-the-predictor), The profile and the first two Estimates lines; [part 7](../spec.md#7-the-two-responses-and-the-page), the stop times in the live response, and the Not departed yet and Due rows of The stop sheet. Detail: [What does the live side load at start-up and after each nightly run?](31-live-side-loading.md), [When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md).

## Acceptance criteria

Loading:

- [ ] Start-up now goes: `data/`, then history and the replay's results from the last finished nightly run, then today. `/health` is healthy only after all three.
- [ ] History is the stop passages of past tracked trips with their line, departure, service day and plate, for the last 189 days. A line and semester status with under 8 trips in 182 days gets all its history.
- [ ] The backend builds every profile itself, with the code the replay scores. No profile is stored.
- [ ] History and results are read together, so both are from the same run.
- [ ] The backend learns of a newer finished run by notification or on its 3 s read. It then reloads history and results without restarting. Today's state stays, every estimate is counted again, and the response changes once.
- [ ] A run started by hand is picked up the same way.
- [ ] After a failed run the backend keeps what it has. With no finished run at all, no line shows estimates.
- [ ] How long the start-up takes with a year of history is measured and reported.

The response:

- [ ] On a line whose estimates show, a departure that hasn't started adds the likely time at every stop passage a rider can board and at the trip's last stop: its departure time plus the profile's median time to the stop.
- [ ] It adds no range.
- [ ] A line says that its estimates don't show only while that is so. A departure on such a line has no stop times.
- [ ] A departure with no profile has no stop times.

The page:

- [ ] Under "Not departed yet", a row shows minutes when the bus is within an hour, and "~22:05" when later.
- [ ] The page counts minutes down from the times it holds and the backend's `Date`. It rounds to minutes itself.
- [ ] Rows are in time order. A row with no arrival time is placed by its departure time.
- [ ] A line whose estimates don't show keeps its rows from [45](45-departures-on-the-stop-sheet.md).
- [ ] With [56](56-assigned-buses-waiting-and-due.md) built: a waiting row leads with minutes to the stop. A due row leads with minutes as if the bus departed now. The page does that sum: it moves the departure's stop times so that the first stop's is now.
- [ ] Tests cover: a start-up with no finished run, a reload after a run, and a line that starts and stops showing estimates across a reload.
- [ ] Checked in a phone-sized browser window against a local Postgres holding the imported record and a finished nightly run.
