# 57: Estimates for departures that haven't started

Status: resolved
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

- [x] Start-up now goes: `data/`, then history and the replay's results from the last finished nightly run, then today. `/health` is healthy only after all three.
- [x] History is the stop passages of past tracked trips with their line, departure, service day and plate, for the last 189 days. A line and semester status with under 8 trips in 182 days gets all its history.
- [x] The backend builds every profile itself, with the code the replay scores. No profile is stored.
- [x] History and results are read together, so both are from the same run.
- [x] The backend learns of a newer finished run by notification or on its 3 s read. It then reloads history and results without restarting. Today's state stays, every estimate is counted again, and the response changes once.
- [x] A run started by hand is picked up the same way.
- [x] After a failed run the backend keeps what it has. With no finished run at all, no line shows estimates.
- [x] How long the start-up takes with a year of history is measured and reported.

The response:

- [x] On a line whose estimates show, a departure that hasn't started adds the likely time at every stop passage a rider can board and at the trip's last stop: its departure time plus the profile's median time to the stop.
- [x] It adds no range.
- [x] A line says that its estimates don't show only while that is so. A departure on such a line has no stop times.
- [x] A departure with no profile has no stop times.

The page:

- [x] Under "Not departed yet", a row shows minutes when the bus is within an hour, and "~22:05" when later.
- [x] The page counts minutes down from the times it holds and the backend's `Date`. It rounds to minutes itself.
- [x] Rows are in time order. A row with no arrival time is placed by its departure time.
- [x] A line whose estimates don't show keeps its rows from [45](45-departures-on-the-stop-sheet.md).
- [x] With [56](56-assigned-buses-waiting-and-due.md) built: a waiting row leads with minutes to the stop. A due row leads with minutes as if the bus departed now. The page does that sum: it moves the departure's stop times so that the first stop's is now.
- [x] Tests cover: a start-up with no finished run, a reload after a run, and a line that starts and stops showing estimates across a reload.
- [x] Checked in a phone-sized browser window against a local Postgres holding the imported record and a finished nightly run.

## Comments

Built on 2026-10-11:

- **Loading is the `Predictor`**, `apps/backend/src/predictor/predictor.ts`: the history, the lines whose estimates show, and the id of the nightly run both are from. `readPredictor` reads the three in one snapshot of Postgres, on the connection the record is read on, so history and results are from the same run. `Today` is given a new one by `learn`, which makes the service day's departures again and keeps what it read of the record.
- **The backend learns of a newer run from its read of the record**, which now also asks for the newest finished run's id. So a notification and the 3 s read both find it, and a run started by hand is found the same way. A failed run leaves no row in `nightly_runs`, as its transaction ends without one, so the backend sees nothing of it.
- **Reads of the record wait for a reload**, about 0.6 s on this machine (below): the reload is part of the read that found the newer run. The user should know this one.
  - A reload that Postgres doesn't answer holds the next read back for up to 30 s. Today takes no fix in that time, and the last successful poll's time isn't read, so the response keeps what it had. A read of the record gives up after 3 s. The nightly run's own reload comes at about 06:05, when nothing is driving, so this is for a run started by hand.
- **A load that fails** leaves the backend with what it has, and the next read loads again. It is logged once. A load that Postgres hasn't answered in 30 s fails, and the next one waits for the same answer.
- **Which history is read**:
  - Every tracked trip with a stop passage on the last 189 days, counted from the service day of the load.
  - A line and semester status gets all its history when it has under 8 trips on the days from 182 days before the load to 7 days before it. Those are the days that every profile the backend builds has in its 182: today's, and those of the 7 days before for the pace's prior. So each profile has its 8 trips or all of the line's history, as the replay's has. Part 6 says "in 182 days". The user should know this one.
  - A backend that runs through 06:00 counts the new day's stop times from the history it holds. The run at 06:05 brings the next. Until it has, a line and status that has its 8 trips by yesterday's count and not by today's has only its last 189 days, where the replay's profile would be of all its history.
- **The response**:
  - **Stop times are whole seconds after the departure time**: `stopTimes`, one for each stop of the line's stop order. Part 7 says so now. Written this way they keep the response near what [30](30-serving-phones.md) reckoned (below).
  - An unstarted departure has them in every state: not departed, due and ghost bus. A ghost bus's are for [59](59-ghost-buses-on-the-map.md).
  - `lines` has a line only when there is something to say of it. Until now every line said that its estimates don't show.
- **The page**:
  - **A row that has its stop time leads with it**: "25 min" or "~19:06", over "departs 18:00", as in the prototype. Under "Not departed yet" such a row no longer reads "departs Doğu Yurtlar at 18:00", so it doesn't name the first stop. Part 7 says so now. The user should know this one.
  - **Minutes are to the nearest minute**, and a bus under half a minute from the stop reads "now". "~19:06" is to the nearest minute too, and a row reads it once the bus is more than 60 min from the stop. Part 7 says so now.
  - **The page counts from the backend's time**: the `Date` of the newest answer, and never the phone's clock. So the minutes are at most an ask behind while answers come, and stand still while none does: part 7 has everything stop once the newest answer is 10 s old.
  - **A due row** is counted from now: the stop's time less the first stop's. It reads the same minutes for as long as the departure is due, and "now" at the first stop.
  - **Rows are in the order of their times**, above the heading and under it. A tracked row and a ghost row have no time yet, so they are placed by their departure times until [58](58-estimates-for-tracked-buses.md) and 59.
  - **A ghost bus's row reads "running · position unknown"** on a line whose estimates show too, without the sentence about estimates.
  - A departure with no profile, on a line whose estimates show, reads "departs A1 Kapısı at 20:30" without that sentence.
- **Measured** on this machine against the local Postgres with the imported record: 6,649 tracked trips and 187,711 stop passages, 2025-09-29 to 2026-10-09.
  - **Start-up**: history and the replay's results load in about 0.6 s. That is some 3,000 trips with 84,000 stop passages for the last 189 days. Today was rebuilt 0.78 s after the start, against 0.17 s before this ticket.
  - **Reading the whole year** in place of 189 days took 0.88 s and 22 MB more heap.
  - **Memory**: the heap after a collection is about 10 MB more than before this ticket: the history and today's profiles. Resident memory peaked at 194 MB, at the first load, against 130 MB before. Over five loads one after another, as reloads come, it read 160, 191, 205, 205 and 206 MB while the heap stayed at 24 MB. A reload holds the old history until the new one has come.
  - **The response** on a full weekday in semester, 44 departures each with its stop times: 9,370 bytes, 2,708 gzipped. Before this ticket 3,642 and 351, with every line saying that its estimates don't show. Ticket 30 reckoned 9 KB and 3.4 KB.
- **In the browser**, 375 × 812, against a throwaway copy of the local Postgres: the imported record, nightly run 14, and 2026-10-08's rows copied into the record's tables as a logger writes them, second by second, with the backend's clock set to that day. The backend loaded 3,069 trips in 597 ms.
  - **At 17:40**, Makine Mühendisliği read the tracked 17:35 Sarı-Kırmızı's two rows, then under "Not departed yet" "25 min" over "departs 18:00" for Lacivert, "48 min" for the 18:20 Kahverengi, "55 min" for the 18:30 Lacivert, and "~18:48" for the 18:40 Kahverengi, down to "~00:42" for the 00:30 Mor. The 19:00 Lacivert, "~19:06", came before the 19:00 Kahverengi, "~19:08". No line said anything in `lines`.
  - **The minutes counted down**: 25, 48 and 55 read 24, 47 and 54 some 40 s later.
  - **Waiting**: at 20:24 Rektörlük read "9 min" over "departs 20:30" with the ⏱ and "Bus is waiting at A1 Kapısı, departs at 20:30.", of 06 DV 5326, listed at 20:22. At 20:29:17 it read "4 min".
  - **Due**: from 20:30 it read "3 min" over "due 20:30" with the dotted ⏱ and "Bus is waiting at A1 Kapısı, due to depart now.", and still 3 min at 20:30:36. Rektörlük is two and a half minutes after A1 Kapısı in that profile.
  - **Then tracked**: "2 stops away" and "departed 20:30" with the answer after the start at 20:30:53.
  - **Not seen in the browser**: a reload after a run, and a line that stops showing estimates. Both are in the tests.
- **After the review**: the page counted on by the phone's clock while no answer came, against part 7. It was changed to count from the newest answer's time alone, after the browser check, and the page's tests cover it. The backend's wait for Postgres is one helper for a read and a load, and `Today` is always given its predictor.
