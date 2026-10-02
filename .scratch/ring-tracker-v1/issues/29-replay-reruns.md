# When does the replay rerun, and how does a line near a bar stay put?

Type: grilling
Status: open

## Question

Which estimates show is decided by numbers measured on the logs, and history grows every night:

- **The bars**, per line and semester status: ghost-bus arrival p90 ≤ 4 min, tracked arrival p90 ≤ 2 min up to 10 min ahead and ≤ 4 min beyond, from the walk-forward replay ([Which ghost-bus predictor, and what accuracy is good enough?](06-ghost-bus-predictor.md)).
- **At least 30 scored trips** per line and semester status. Kahverengi, Lacivert and Gri Akşam out of semester have 17–29 today and show no estimates ([Should a ghost bus that passes the arrival bar but fails the position bar show its arrival estimates?](22-split-ghost-bus-bar.md)).
- **The range's 72 factors**, per line, status, horizon and end, which need refitting whenever the profile rule changes or history grows ([What window, trip minimum and range should the predictor's profile use?](21-profile-tuning.md)).
- **The 3-min grace** before a ghost bus shows, measured on spring and Summer School 2026 start delays. `departure_delay.py` re-measures it ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)).

Questions:

- **How often does each rerun**: nightly after the derivation, weekly, at the start and end of each semester, or by hand? Does a new result take effect by itself, or after the user looks at it?
- **Lines on the edge.** Gri Sabah out of semester passes the tracked bar beyond 10 min by 0.05 min. In semester its ghost-bus arrival p90 is 3.7 min over all weeks and 4.2 min on tuning weeks. A rerun can flip either, and a line whose estimates come and go day to day would confuse riders. Is there a margin, a minimum time between flips, or none?
- **Which window does a rerun score?** All history, the last 182 days the profile reads, or the last semester of the same status?
- **Which estimate sets the horizon?** The research replays split tracked estimates at 10 min by ticket 06's unpaced estimate. Split by the paced estimate the map shows, Gri Sabah out beyond 10 min fails at 4.06 min.
- **Where do the results live** for the live side to read: a table the nightly run writes, a file in `data/`, or the code?

## Comments

From [How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md):

- **History can change under the replay.** A late timetable edit re-derives the past days it touches, and the trips the replay scored on them change or go.
- **2025-09-25..09-28 leave the history.** They are out of semester with no entry, so they are treated as unknown. 2026-06-20..06-30 stays, on a `default: true` entry.
