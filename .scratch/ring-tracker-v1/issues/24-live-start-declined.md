# Does the live side confirm a start, and what does the map show when a start turns out not to be a trip?

Type: grilling
Status: open

## Question

Live commits a start when the vehicle leaves the 150 m radius, and the map says "departed 20:32" from then on ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). Two checks can still decline the start afterwards: the 60%-of-farthest-stop check within 25 min, and the trajectory geometry at `doguYurtlar`.

The tickets disagree on where the 60% check runs:

- [Should a trip's start require a fix within 150 m of the first stop?](13-trip-start-near-first-stop.md) makes it nightly-only. A vehicle that leaves the radius and turns back to the garage stays a tracked trip live, and only the nightly run declines it.
- [How is a start's line decided without upstream colors?](18-start-line-without-colors.md) has live run it as step 5, and says nothing is published before the confirm point.
- The geometry stays nightly either way. It answers about 4 min after the confirm point, and gets 6 starts a year wrong live.

Questions:

- Does live run the 60% check, and when does it take a start back? When the vehicle enters the garage, at 25 min, or once it can no longer reach 60%?
- When a start is taken back while the departure's window is open, what does the map show? The departure becomes due or a ghost bus by the 3-min rule, and the vehicle a grey "?" or nothing, in the garage. How does the row read?
- How often does it happen, and how long after "departed" does the map find out? Measure on the logs: leave-events that fail the 60% check, per line and year, and the time from the leave-event to when the failure is known.
- The sequencing cap closes an open trip after 40 min live. Does anything the map shows depend on that?
