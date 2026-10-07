# What does the live side load at start-up and after each nightly run?

Type: grilling
Status: resolved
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

## Answer

**Nothing about today is stored. After a restart the backend rebuilds today from the record, and it holds the history its estimates learn from in memory, reloading it whenever a nightly run finishes.** The backend is the live side and the API together: the process that holds today's state and answers phones. The user wants it split from the logger. Settled over two rounds with the user. Row counts: [`rows_per_day.sql`](../assets/live-side-loading/rows_per_day.sql) → [`out/rows_per_day.txt`](../assets/live-side-loading/out/rows_per_day.txt).

### At start-up

In this order:

1. **`data/`**: timetables, semester dates, vehicles and route data, from the image's files ([How does the user change a timetable without disrupting service?](35-timetable-editing.md)). A file it can't load stops the start.
2. **History and the replay's results**, from Postgres, as the last finished nightly run stored them.
3. **Today**, rebuilt from the record.

Until all three are done it answers "not ready", which the page treats as no connection ([How do phones get live positions and estimates from the server?](30-serving-phones.md)).

### Today, after a restart

- **Rebuilt from the record, from 06:00.** The backend reads the service day's observations, listings and blind spots and runs them through the rules it runs live, in time order, with the clock at each moment in turn. Out come the trips in progress, the open trips that sequencing reads, the expected vehicles, which departures are due or ghost buses, the starts taken back, and each vehicle's stop passages so far today, which the pace reads.
  - Listings already open at 06:00 are read too.
  - What the clock decides is decided as it was then. An expected vehicle that hadn't started 3 min after its departure time is judged by the fix that was its latest at that moment.
- **No copy of today's state is saved.** A restart under new files or new rules gives today as those files and rules see it.
- **The nightly run doesn't run again.** A restart only reads what the last run stored, and never starts one.
- **How long**: expected about a second, measured when built. There is no hard limit and nothing is built to shorten it.
  - A service day's record is small. Legacy rows per service day since 2026-02-16, close to one per new fix: median 2,507, p90 4,950. The largest ordinary days have about 5,500, and 2026-09-15 has 11,112.
  - The research replays go through a year of trips in 7–10 s.
- **What riders see when it crashes.** Example: the backend stops at 15:00 and is down for a minute. Phones show "No connection" from 15:00:10 and lose their pins and rows at 15:01:00. The next answer brings back what the map showed at 15:00, moved on by a minute. A deploy doesn't show: the new backend starts before the old one stops ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)).

### A gap in the record

- **A restart gets no rule of its own.** A gap is what the logger's rules make it ([What should the new logger store?](05-logger-storage.md)). Under 10 s without a successful poll, nothing is recorded and listings carry on. From 10 s it is a blind spot: every listing closes at the last successful poll, and vehicles still listed afterwards get new listings. The logger writes this at the first successful poll after it. The backend acts earlier, once the last successful poll is 10 s old.
- **A backend restart leaves no gap** once the logger is its own process: the logger keeps writing. Only a logger that stops for 10 s or more makes one.
- **Across a blind spot**, whatever caused it:
  - A vehicle listed before and after keeps what it had. Its trip goes on as a tracked trip, by the rule for a bus listed again on the route ahead within 15 min ([How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md)). If it was expected for a departure, it still is. The listing that opens after the blind spot assigns nothing by itself.
  - A vehicle first seen after it is expected for nothing: nobody knows when upstream listed it. It can still start a departure.
  - A start inside it counts: the leave-event pairs the vehicle's last fix before the blind spot with its first one after.
  - A departure nobody started is a ghost bus on the map as usual, and is stored as blind by the nightly run.
- **Example.** Polling stops at 14:00:00 and is back at 14:00:40. One bus is mid-trip on the 13:40 Sarı-Kırmızı, and another has been listed since 13:52 to drive the 14:00. Both listings close at 14:00:00 and new ones open at 14:00:40. The 13:40 goes on as a tracked trip. The waiting bus is still expected for the 14:00, and if it was at the first stop at 13:59:50 and is 300 m down the road at 14:00:40, it has started it.

### History

- **Held in memory**: the stop passages of past tracked trips, trip by trip, each with its line, departure, service day and plate.
  - The last 182 days, which a departure's profile reads ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
  - One week more, 189 days in all. The pace asks how a vehicle drove over its last 7 service days against what was usual at the time ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)). Example: on 4 Oct it looks at a trip of 27 Sept. What was usual on 27 Sept comes from the 182 days before that day, back to 29 March. Today's own profiles reach back only to 5 April.
  - For a line and semester status with fewer than 8 trips in the 182 days, all of its history.
- **About 3,000 trips and 85,000 stop passages**, a few MB (an estimate from the trip counts and a default weekday's 1,166 stop passages over 44 departures).
- **The backend builds every profile itself**, with the code the nightly replay scores. No profile is stored.
- **The replay's results come with it**: per line and semester status, the scored-trip count and whether estimates show, and the range factors ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)). History and results are read together, so both are from the same run.
- **182 and 365 days are two windows.** An estimate learns from the last 182 days. The nightly replay scores the last 365, and the backend reads only its results.

### When a nightly run finishes

- **A run writes everything in one transaction**: trips, stop passages, each day's timetable fingerprint, the replay's results, and a row saying that the run finished and when. A reader gets the previous run whole or the new one whole, never half of one.
- **The backend reloads history and results when it learns of a newer finished run.** It learns the way it learns of a new fix: the run sends a Postgres notification, and the backend also reads every 3 s ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)).
- **A reload isn't a restart.** Today's state stays as it is. Every estimate is recomputed at once, and the live response changes once.
- **A run started by hand is picked up the same way.** Example: a rule change is pushed, and at 15:00 the user starts a run so that past days are derived under the new rule. When it finishes, the running backend reads the new history. A line can start or stop showing estimates at that moment.
- **From 06:00 until the reload**, the backend holds history up to the day before yesterday. Nothing is driving then: no timetable has a departure before 08:30, so no bus is listed before about 08:20, and the last departure is 00:30.

### A run that fails

- **The backend keeps what it has.** Example: Tuesday's 06:00 run crashes. Tuesday's estimates miss Monday's trips: 1 day of 182 for the profile, 1 of 7 for a vehicle's pace. Riders see no difference.
- **The next run makes it up.** A run derives every past service day that was never derived, along with those whose fingerprint no longer matches ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)). Monday is back on Wednesday morning.
- **The user is told.** When no run has finished since 06:00, the 09:00 check sends one more ntfy message, every morning until one finishes:

  > The nightly run didn't finish this morning. The map is still using history up to Sun 4 Oct.

### With no finished run at all

On a fresh database no line has 30 scored trips, so none shows estimates: tracked buses show stops left and ghost buses have no pin. Estimates appear by themselves once the import and a first nightly run are in, so the map needs no order of its own at cutover.

### What the logger has to write

A rebuild has to know who was listed when the logger stopped.

- **A listing's row is written when the listing opens**, not when it closes.
- **The time of the last successful poll is kept in Postgres as the logger goes.** After a crash, the blind spot starts there.

### Rejected

- **Saving today's state and restoring it.** A saved copy is wrong after a timetable or rule change, and it is a second way to arrive at today.
- **A rule of its own for a restart's gap**, such as ignoring gaps under a minute.
- **Profiles built by the nightly run and stored.** A second way to build a profile, kept in step with the first. The range needs the past trips one by one anyway.
- **Asking Postgres on every estimate.**
- **Loading the last 365 days for the profile.** The record was just under a year long when the profile was tuned, so all history was in effect 365 days: Gri Sabah out of semester had a ghost-bus arrival p90 of 5.1 min, against 3.7 with 182.
- **Reloading at a fixed time**, such as 07:30. A late run or one started by hand would be missed.
- **The nightly run restarting the backend.**
- **Saying nothing when a run fails.** A bug that breaks one run breaks every run, so history would go stale night after night with no sign.
- **A hard limit on the rebuild.**

### What changes elsewhere

- **[What should the new logger store?](05-logger-storage.md)**: a missed night is made up by the next run, a listing's row is written when it opens, and the last successful poll's time is kept.
- **[How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)**: the 09:00 check has a second message, and a day never derived counts like one whose fingerprint doesn't match.

### Left to other tickets

- **[How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)**: how the backend learns a run finished, how new fixes reach it once the logger is split off, and how a starting backend carries on from the last row it read.

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **New fixes, listing changes, blind spots and a finished run all reach the backend by one read**: everything after the last row it read, and whether any listing it holds open has closed. A row from before today's 06:00 is skipped, so the history an import adds never reaches today. Rows it adds for today itself are read like any others, later than they happened. A restart puts today back in time order, and the switch has one after the import ([How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?](34-cutover.md)). It runs when a Postgres notification arrives and every 3 s regardless. At start-up the same read is asked from 06:00.
- **Two timers in the backend start the nightly run at 06:05 and the 09:00 check**, each as its own process.
- **A deploy starts the new backend first**, and `/health` says healthy only once today is rebuilt.
