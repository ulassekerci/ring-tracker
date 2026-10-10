# 58: Estimates for tracked buses

Status: ready-for-agent
Blocked by: 54, 55, 57

## What to build

A tracked bus's rows say when it will be at the stop, and its pin moves along the road between fixes.

- **The backend estimates each tracked bus once per fix**, from its latest fix, with the pace and the range. It is the code the replay scores.
- **A row** leads with one number, "2 min", with "usually 2–3 min" under it.
- **The pin glides**: it sits where the estimate puts the bus now, and a new fix corrects it in about a second.

On a line whose estimates don't show, nothing changes from [55](55-tracked-buses-on-the-map.md).

Rules and numbers: [part 5](../spec.md#5-the-predictor), the tracked-bus lines of Estimates, The pace and The range; [part 7](../spec.md#7-the-two-responses-and-the-page), Who does what, the tracked lines of the live response, The map, the Tracked row of The stop sheet, and the gliding pin in The page. Detail: [Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md), [What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md), [How do phones get live positions and estimates from the server?](30-serving-phones.md), [How should ghost buses and arrival estimates look on the map?](07-ghost-bus-map-ux.md). The look is on branch `prototype/ghost-bus-map-ux`.

## Acceptance criteria

The backend:

- [ ] It keeps the stop passages of today's trips as fixes come in, by the derivation's rule and code.
- [ ] On each fix of a tracked bus it counts the likely time at every stop passage ahead that a rider can board, and at the trip's last stop: from the fix, with the pace.
- [ ] The pace reads this trip's stop passages so far, the vehicle's earlier trips that service day on any line, and the prior from the 7 service days before.
- [ ] Each of those stop passages gets its range, with the factors of the last finished run.
- [ ] A backend restarted mid-trip gives the same estimates.
- [ ] A tracked departure in the response adds its stop times, the range at each, and the point they count from: its latest fix, as a place along the path and a time.
- [ ] The response holds no minutes and no pin position.

The page:

- [ ] A tracked row reads one number, "2 min", with "usually 2–3 min" under it, and "2 stops away · departed 16:40".
- [ ] The row reads "now" while the bus is at the stop, and drops at its departed stop passage.
- [ ] A range more than 6 min wide, by the numbers the rider sees, gets a "!" next to it.
- [ ] The page counts minutes down from the times it holds and the backend's `Date`. It never changes a state by itself.
- [ ] The pin sits where its estimate puts the bus now, along the path, all the way to the trip's last stop.
- [ ] A new fix that corrects the pin moves it there in about a second, backwards included, so the pin always agrees with the rows.
- [ ] A gliding pin is moved through the marker react-map-gl hands out by ref, not through React props.
- [ ] The pin's colour is the colour of the section the bus is on.
- [ ] On a line whose estimates don't show, the pin sits on its latest fix and the row reads "N stops away".
- [ ] Tests feed a recorded trip through the backend one fix at a time and compare each estimate with the replay's for the same fix.
- [ ] Checked in a phone-sized browser window by feeding a recorded day through a local logger's tables: the pin glides, the minutes count down, and the row reads "now" and drops.

## Comments

Note for the builder, from building 55 on 2026-10-10:

- **A tracked row already reads "now" and drops**, on a line whose estimates don't show. The user asked for it with 55. It reads "now" from 40 m before the stop along the path to 40 m after, in place of "N stops away", and drops beyond that. It is read from the latest fix's place: `isAtStop` and `stopRows` in `apps/web/src/stop-rows.ts`.
  - Here the bus's place is where its estimate puts it now, so the same two should be read from that place, and "now" stands in place of the minutes.
