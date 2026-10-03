# How do phones get live positions and estimates from the server?

Type: grilling
Status: resolved

## Question

The logger polls upstream every second. Each vehicle produces a new fix every 16–30 s while driving, and the map's pins, rows and sheets change with them ([What should the new logger store?](05-logger-storage.md)). How does that reach a rider's phone?

- **Push or poll.** A JSON endpoint the page polls every few seconds, server-sent events, or WebSocket? Does anything the map shows need to arrive faster than a fix does?
- **Pins move between fixes.** A tracked pin glides along the route from its latest fix, and turns into a ghost bus once that fix is 60 s old ([How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md)). Does the page move it from the latest fix, its time and the profile ahead, or does the server send a position every second?
- **What is sent.** The whole network's live state is small: at most about ten vehicles, the day's remaining departures and their estimates per stop. Send all of it and let the page render any stop, or ask per stop?
- **Where the estimates are computed.** On the server once per fix, or in the page from profiles it downloads?
- **Load.** How many riders at the busiest minute? Does the university's own map, or any earlier app, give a number? What does the Oracle server have to spare?
- **Caching.** Can every rider get the same response, served from a cache or a CDN, and how old may it be?
- **A phone that comes back** after being locked, or a server restart: what does the page show while it catches up?

## Answer

**The page asks one address every 3 s and gets the whole network in one response, the same bytes for every phone. The server decides every state and estimate; the page counts down, moves pins and shows when it has lost contact.** Settled over four rounds with the user. Size measurement: [`size.py`](../assets/serving-phones/size.py) → [`out/size.txt`](../assets/serving-phones/out/size.txt).

### Delivery

- **The page polls every 3 s while it is visible.** It stops while hidden and asks at once when it comes back. It keeps asking every 3 s through failures.
- **One response holds the whole network.** No request per stop: a stop sheet opens from what the page already holds.
- **The server rebuilds and compresses it at most once a second**, right after an upstream poll and only when something changed, and serves that copy from memory.
- **An ETag lets an unchanged answer come back with no body.** With two or three buses driving, a fix lands every 6–12 s, so about one poll in three carries a body: roughly 50 KB a minute per phone instead of 160 (an estimate).
- **The ETag is a weak one, in double quotes, and the server matches it ignoring the `W/` prefix.** Cloudflare turns a strong ETag into a weak one whenever it recompresses a response for a phone, and removes one that isn't quoted ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)).
- **It changes only on a new fix or a state change.** Some state changes come from the server's own clock: a departure time passing, the 3-min wait ending, a fix turning 60 s old, the service day rolling over at 06:00. Each changes the response once.
- **It holds times, never values that depend on the clock**: no minutes left, no fix age, no position of a gliding pin. Those would change every second and the ETag would never match.
- **The server's time travels in the `Date` header**, which an unchanged answer carries too. The page counts down from it, not from the phone's clock.
- **A field that is rarely true is sent only while it is true.**
- **Size.** A default weekday has 44 departures and 1,166 stop passages a rider can board. All of it is about 21 KB, 8 KB compressed, on mock numbers. It shrinks as departures finish. A weekend day is about 4 KB.

### Who does what

- **The server decides every state and estimate**, once per fix, with the code the nightly replay scores. The page never changes a state by itself.
- **The page does what follows from its clock**: it counts minutes down, moves pins, and says which stops a ghost bus is between.
- **Pins glide, tracked and ghost alike.** A pin sits where its estimate puts the bus now, along the path. The page gets the latest fix, where it is along the path, and the estimated time at every stop ahead.
- **A new fix that corrects a pin moves it there in about a second**, backwards included. The pin always agrees with the rows.

### What the live response holds

- **The day**: timetable known, a named holiday, or timetable unavailable ([What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md)).
- **Each vehicle shown**: plate, make, doors, its latest fix and that fix's time, where it is along its path, and what it is: tracked, waiting or unmatched.
- **Each remaining departure of the service day**: line, time, state, its vehicle or expected vehicle, and for every stop passage a rider can board ([Which stops and passages get an arrival row?](25-arrival-estimate-stops.md)) the likely time, the range and the "!" mark.
- **Each line**: whether estimates show, and once it has finished, its first departure tomorrow.
- **The version of the route data.**
- **Upstream can't be reached**, only while that is so.

### Route data

- **Stops, lines, paths and where each stop sits along its path come as a second response**, about 20 KB compressed. The page fetches it once per load, and again when the live response names a newer version.
- **The server works out where each stop sits**, with the out-and-back rule it already has ([Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md)). The page only places a point at a distance along a path.
- **The page holds no vehicle file.** Make and doors ride in the live response.

### Losing contact

- **With our server.** Once the newest answer is 10 s old, a banner reads "No connection · last updated 16:52:10" and everything stops and turns grey: tracked pins, ghost pins and rows. At 60 s old, pins and rows are removed; the banner and the stop dots stay. The next answer brings everything back.
- **A restarting server and a Cloudflare error page count as no answer.** Until today's state is rebuilt the server answers "not ready" ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
- **With upstream, while our server is fine.** 10 s without a successful upstream poll starts a blind spot and closes every listing, so every tracked bus becomes a ghost bus carried on from its last fix. A banner says "Live positions unavailable right now. Showing estimates." The user has never seen upstream fail, but METU's network rarely does, and our server sits outside it.

### Load

- **500 to 1,000 phones at the busiest minute**, the user's guess. Nobody has a count.
- **That is up to 333 requests a second**, each a copy from memory, and about 21 Mbit/s if every one carried the full 8 KB.
- **The server** has 4 arm64 OCPU, 24 GB of memory, 4 Gbit/s and 200 GB of storage.

### Cloudflare

- **In front, as a firewall**: it hides the server's address and filters traffic. The live response doesn't rely on its cache.
- **Four Cloudflare features are switched off**: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries. Its docs say they can remove an ETag ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)). They rewrite HTML, and the map needs none of them.
- **A lost ETag breaks nothing, but every poll then carries a body**: about 160 KB a minute per phone instead of 50.
- **To test once the map is live**:
  - that an unchanged answer comes back through Cloudflare with no body;
  - whether Free honours a cache time of a few seconds set by the server's own headers. Cloudflare's docs give Free a 2-hour minimum for the [cache-time setting](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/) and don't say what happens with [origin headers](https://developers.cloudflare.com/cache/concepts/cache-control/).
- **With its cache on, Cloudflare answers phones' ETags itself.** On a cache miss it doesn't pass the phone's ETag to the server, because it needs the full body to fill its cache. The server then sends one full body per cache time to each Cloudflare location.
- **Campus riders don't share addresses.** METU owns 144.122.0.0/16 and gives every device its own IPv4, so a per-address limit wouldn't lump them together.
- **The firewall and TLS details** are for [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md).

### Not a public API

Both responses are for the map's own page. Their shape can change with any deploy.

### Rejected

- **Server-sent events or WebSocket.** Not for connection limits: there is no SSE limit as such, 1,000 open connections cost file descriptors and tens of MB, and Cloudflare Free allows a stream that sends something every 100 s.
  - A stream can't be compressed once for everybody, so it would have to send only what changed, and the page would have to merge that into its state.
  - It still needs a check that it is connected, and a full copy after every screen lock.
  - It gains 1.5 s on average, on fixes that arrive 16–30 s apart.
  - The page treats each response as the whole state, so switching later wouldn't change how it draws.
- **Polling every 2 s or 5 s.**

  | | extra delay, average | data per phone with every poll carrying a body | requests at 1,000 phones |
  |---|---|---|---|
  | 2 s | 1 s | 240 KB/min | 500/s |
  | 3 s | 1.5 s | 160 KB/min | 333/s |
  | 5 s | 2.5 s | 100 KB/min | 200/s |

- **The page computing estimates.** It would download about 3,000 trips' stop passages for the last 182 days and each vehicle's last 7 days, of the order of 1 MB a day (an estimate). The predictor would run in every browser and on the server for the replay. Riders gain nothing: every new fix still comes from the server.
- **The server sending a position every second.** Five times the traffic, and pins that jump once a second.
- **Gliding on for 60 s without contact.** A tracked pin moving on a prediction nobody can check causes distrust.
- **Freezing without clearing at 60 s.** A phone unlocked after 20 min on a bad connection would show a 20-minute-old grey map.
- **Freezing tracked pins only.** The page would need its own rule for which pins and rows depend on live data.
- **A pin that never moves backwards.** It would sit where the estimates don't put the bus.
- **Route data built into the page.** A page left open across a deploy could hold older paths than the server uses, and the page build would have to place stops along paths itself.
- **A field on every response saying upstream is reachable.**
