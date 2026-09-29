# How does the user find out the map is on the wrong timetable?

Type: grilling
Status: open

## Question

When a break gets no announcement, the map keeps the default schedule. It shows a ghost bus for every departure nobody drives, until the user adds an `unknown` entry to `data/schedule.json` ([What shape should the schedule file have?](04-schedule-file-shape.md)). It happened twice in 2026: 07-01..07-12 and 09-14..09-27.

- **What signal gives it away?** On the wrong timetable, departures go undriven and buses leave first stops outside every window, as positioning runs ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)). Measure both on the two `unknown` periods and on ordinary days, per service day and by time of day. How early in a day would each signal have fired, and how often does it fire on a normal day?
- **Who acts on it?**
  - The nightly derivation or the live side alerts the user, who edits the file. Through what channel?
  - Or the live side also stops showing ghost buses and estimates by itself once the signal fires, and says why. Can a rule do that without hiding real ghost-bus days? Ghost buses are 31% of departures, and a dead tracker can take a whole day ([How common are ghost buses, and are they whole days or scattered trips?](02-ghost-bus-frequency.md)).
- **After the fact.** Once an `unknown` entry is added, the nightly run can rebuild the range to drop its trips. Does the user need anything beyond that?
- Lean on upstream's behaviour, which won't change, rather than on driver habits, which can. [How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md) rejected a rule for resting on where drivers wait.

## Comments

From [What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md):

- **The user adds each temporary schedule as soon as its email arrives.** This ticket is left with the breaks no email announces.
