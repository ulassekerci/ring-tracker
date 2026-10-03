# What does the live side load at start-up and after each nightly run?

Type: grilling
Status: open
Blocked by: 29, 35

## Question

Nothing derived is stored during the day ([What should the new logger store?](05-logger-storage.md)). The live side holds today's state in memory, and reads history that the nightly run derives. What does it load, from where, and when?

- **Today's state after a restart.** Trips in progress, open trips for sequencing, assigned and continuing buses, departures not yet due, and each vehicle's stop passages so far today, which the pace reads ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)). Does it replay today's stored observations and listings through the live rules from 06:00? How long may that take, and what does the map show meanwhile? The restart's own gap is a blind spot: what do listings and open trips do across it?
- **History.** The profile reads past trips' stop passages trip by trip, for the p10–p90 range, not only a median curve ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). The pace reads each vehicle's last 7 service days. Does the live side load these per line and status once a night, precompute profiles per departure, or query Postgres per estimate?
- **The replay's results**, from the Postgres table the nightly run rewrites ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)): per line and semester status, the scored-trip count and whether estimates show; the range factors; the late-start measurement. The 3-min wait and the 6-min mark are fixed numbers, not results.
- **The switch at 06:00.** When the nightly run finishes, how does the live side pick up the new history without a restart? What does it use if the nightly run fails or is late?
- **Timetables and vehicles.** Read from wherever [How does the user change a timetable without disrupting service?](35-timetable-editing.md) puts them, and picked up when they change, such as an entry added mid-day.
