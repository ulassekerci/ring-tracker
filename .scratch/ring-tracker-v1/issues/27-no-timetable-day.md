# What does the map show on a holiday or a day with no known timetable?

Type: prototype
Status: open

## Question

On a holiday, and on a day an `unknown` temporary schedule covers, the map shows live data only: no ghost buses and no arrival estimates ([What shape should the schedule file have?](04-schedule-file-shape.md)). Today, 2026-09-25, is one: September 2026 runs on a timetable nobody has until 09-27.

- **There are no departures to match.** Without a timetable no start becomes a trip, and upstream colors aren't trusted ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)). So every listed vehicle outside the garage on campus is an unmatched vehicle, a grey "?" titled "Unknown Ring" ([What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md)). Is a map of grey pins what riders should see, or may upstream's color name the line on these days only, as a guess? How wrong were the colors on holidays and `unknown` days in the logs?
- **How does the map say there are no estimates today?** Where does it say it, and does it name the holiday or say the timetable is unknown?
- **The stop sheet.** It has no departures to list. What does a stop show: nothing, the vehicles nearby, or a note?
- **The line finishing and starting.** On a normal day a finished line reads "first tomorrow 18:00". Does a holiday's eve or the day after show tomorrow's first departure?
- The last prototype is on branch `prototype/waiting-bus-after-departure` and can be extended.
