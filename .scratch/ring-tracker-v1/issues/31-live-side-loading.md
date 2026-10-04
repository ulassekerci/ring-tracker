# What does the live side load at start-up and after each nightly run?

Type: grilling
Status: open
Blocked by: 29, 35

## Question

Nothing derived is stored during the day ([What should the new logger store?](05-logger-storage.md)). The live side holds today's state in memory, and reads history that the nightly run derives. What does it load, from where, and when?

- **Today's state after a restart.** Trips in progress, open trips for sequencing, assigned and continuing buses, departures not yet due, and each vehicle's stop passages so far today, which the pace reads ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)). Does it replay today's stored observations and listings through the live rules from 06:00? How long may that take, and what does the map show meanwhile? The restart's own gap is a blind spot: what do listings and open trips do across it?
- **History.** The profile reads past trips' stop passages trip by trip, for the p10–p90 range, not only a median curve ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)). The pace reads each vehicle's last 7 service days. Does the live side load these per line and status once a night, precompute profiles per departure, or query Postgres per estimate?
- **The replay's results**, from the Postgres table the nightly run rewrites ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)): per line and semester status, the scored-trip count and whether estimates show; the range factors. The 3-min wait and the 6-min mark are fixed numbers, not results.
- **The switch at 06:00.** When the nightly run finishes, how does the live side pick up the new history without a restart? What does it use if the nightly run fails or is late?
- **Timetables and vehicles.** Read from wherever [How does the user change a timetable without disrupting service?](35-timetable-editing.md) puts them, and picked up when they change, such as an entry added mid-day.

## Comments

From [How do phones get live positions and estimates from the server?](30-serving-phones.md):

- **Until today's state is rebuilt, the server answers "not ready".** The page treats that as no connection: a banner once its newest answer is 10 s old, and pins and rows removed at 60 s. How long a rebuild may take is measured against those two numbers.
- **The live response is rebuilt from the live state at most once a second**, and only when something changed. New history after the nightly run, or a timetable change, reaches phones through it. Nothing else tells the page.
- **Route data is a second response**, built from the stops, lines, paths and vehicles in `data/`. It has no version: a page gets a change when it next loads.

From [How does the user change a timetable without disrupting service?](35-timetable-editing.md):

- **Timetables, semester dates and vehicles are read from the image's files at start-up**, and never change while the system runs. A change is a deploy, so the live side takes it by restarting, as it takes a code change.
- **A restart mid-day rebuilds today from 06:00 under the files it starts with.** An entry pushed at 14:00 covers the morning too: buses already on a trip get their line and estimates at once. The live side needs no other way to take a new timetable.
- **Restarts happen mid-day.** A push to `main` deploys at once, at any hour. Timetable pushes are about six a year, usually the evening before a break starts. Code pushes come on top.
