# How do phones get live positions and estimates from the server?

Type: grilling
Status: open

## Question

The logger polls upstream every second. Each vehicle produces a new fix every 16–30 s while driving, and the map's pins, rows and sheets change with them ([What should the new logger store?](05-logger-storage.md)). How does that reach a rider's phone?

- **Push or poll.** A JSON endpoint the page polls every few seconds, server-sent events, or WebSocket? Does anything the map shows need to arrive faster than a fix does?
- **Pins move between fixes.** A tracked pin glides along the route from its latest fix, and turns into a ghost bus once that fix is 60 s old ([How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md)). Does the page move it from the latest fix, its time and the profile ahead, or does the server send a position every second?
- **What is sent.** The whole network's live state is small: at most about ten vehicles, the day's remaining departures and their estimates per stop. Send all of it and let the page render any stop, or ask per stop?
- **Where the estimates are computed.** On the server once per fix, or in the page from profiles it downloads?
- **Load.** How many riders at the busiest minute? Does the university's own map, or any earlier app, give a number? What does the Oracle server have to spare?
- **Caching.** Can every rider get the same response, served from a cache or a CDN, and how old may it be?
- **A phone that comes back** after being locked, or a server restart: what does the page show while it catches up?
