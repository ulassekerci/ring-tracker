# How does the user change a timetable without disrupting service?

Type: grilling
Status: open

## Question

Today a timetable change is an edit to `data/schedule.json`, committed and pushed, which redeploys. The user asked whether v1 should have an interface for it instead ([How does the user find out the map is on the wrong timetable?](28-unannounced-schedule.md)).

- **What does a deploy do to service?** Nobody knows yet. Find out on Dokploy before deciding anything: how many polls the logger misses, what the map shows meanwhile, and whether a change to `data/` alone has to restart the logger at all. Code changes deploy too, so a deploy has to be safe either way.
- **Where do timetables live?**
  - Files in git, built into the image, as now.
  - Files mounted on the server and reloaded when they change.
  - Rows in Postgres, edited through an interface.
- **How does a change reach the running system?** The live side needs it at once: an entry added mid-day changes what the map shows today. The nightly run needs it to rebuild past days whose timetable changed.
- **What the user wants from an interface**: to edit from the phone when the email arrives, and to see when the next unknown stretch is. The morning reminder could link to it.
- **What an interface costs**: a login, forms for each line's departures in weekday and weekend blocks, and the checks the loader does on a file (entries that don't overlap, departure windows that don't collide). It reopens [What shape should the schedule file have?](04-schedule-file-shape.md), and loses the change history git gives a file.
- **Is it v1?** Or does v1 keep the file, with a deploy that doesn't cut service, and get the interface later?
- **What does it cover**: `schedule.json` only, or `semesters.json` and `vehicles.json` too?
