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
  - A request with no answer after 3 s is abandoned and counts as no answer. That is the poll interval, so requests can't pile up.
- **One response holds the whole network.** No request per stop: a stop sheet opens from what the page already holds.
- **The server rebuilds and compresses it at most once a second**, and only when something changed, and serves that copy from memory.
- **An ETag lets an unchanged answer come back with no body.** With two or three buses driving, a fix lands every 6–12 s, so about one poll in three carries a body: roughly 20 KB a minute per phone instead of 70 (an estimate).
- **The ETag is a weak one, in double quotes, and the server matches it ignoring the `W/` prefix.** Cloudflare turns a strong ETag into a weak one whenever it recompresses a response for a phone, and removes one that isn't quoted ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)).
- **It changes only on a new fix or a state change.** Some state changes come from the server's own clock: a departure time passing, the 3-min wait ending, a fix turning 60 s old, the service day rolling over at 06:00. Each changes the response once.
- **It holds times, never values that depend on the clock**: no minutes left, no fix age, no position of a gliding pin. Those would change every second and the ETag would never match.
- **The server's time travels in the `Date` header**, which an unchanged answer carries too. The page counts down from it, not from the phone's clock.
- **A field that is rarely true is sent only while it is true.**
- **Size.** A default weekday has 44 departures and 1,166 stop passages a rider can board. With three departures in progress, all of it is about 9 KB, 3.4 KB compressed, on mock numbers. It shrinks as departures finish. A weekend day is about 1.9 KB.

### Who does what

- **The server decides every state and estimate**, once per fix, with the code the nightly replay scores. The page never changes a state by itself.
- **The page does what follows from its clock**: it counts minutes down, moves pins, says which stops a ghost bus is between and counts a due departure from now.
- **How a row reads is the page's job**: its wording, its rounding, and the "!" next to a range more than 6 min wide. The mark reads the numbers the rider sees ([When does the replay rerun, and how does a line near a bar stay put?](29-replay-reruns.md)), and only the page has those: it rounds the range to minutes from its own clock.
- **Pins glide, tracked and ghost alike.** A pin sits where its estimate puts the bus now, along the path, all the way to the trip's last stop. The page gets the point the estimates count from and the estimated time at every stop ahead, the last stop included.
- **On a line whose estimates don't show, a tracked pin sits on its latest fix.** There are no times to glide on. "N stops away" comes from where that fix is along the path.
- **A new fix that corrects a pin moves it there in about a second**, backwards included. The pin always agrees with the rows.

### What the live response holds

Only what a pin, a row or a sheet shows. Anything that is the same on an ordinary day is left out.

- **Each vehicle shown**: its plate. Only a vehicle upstream lists is shown.
  - A waiting or unmatched vehicle adds where its latest fix is and when it was listed. A tracked bus doesn't: its pin is placed from its departure, and its sheet has no "Listed at".
  - A waiting bus also says where its latest fix is: inside the garage polygon, within 150 m of its departure's first stop, or anywhere else ([How should the map show a waiting or continuing bus once its departure time has passed?](16-waiting-bus-after-departure-time.md)). One fix inside the polygon is enough here, with no 2-min stay. The page holds no garage outline.
  - An unmatched vehicle that lost a departure names it, while that departure's window is open: "It was due to drive the 20:30 Mor Ring and hasn't departed." Meanwhile it also says where its latest fix is, as a waiting bus does.
  - What a vehicle is isn't sent. A tracked departure's vehicle is tracked, an expected vehicle on no trip is waiting, and a vehicle no departure names is unmatched.
- **Each departure of the service day that hasn't finished**, in progress or still to come: line, departure time, state (not departed, due, tracked or ghost bus), its vehicle or the listed vehicles expected for it, and the likely time at every stop passage a rider can board ([Which stops and passages get an arrival row?](25-arrival-estimate-stops.md)) and at the trip's last stop.
  - Expected vehicles come nearest the departure's first stop first, by their latest fix, and a row describes the first. An expected vehicle upstream doesn't list isn't named: with no other, the row says nothing about a bus.
  - The last stop gets no row. Its time moves the pin and fills "The 14:30 bus should be back by 15:22 to drive it."
  - A departure in progress, tracked or ghost, adds the range at each of those stop passages. One that hasn't departed doesn't: its rows show one number.
  - A due departure keeps its stop times as counted from its departure time. The page moves them so that the first stop's is now.
  - A tracked departure adds the point its estimates count from, a place along the path and a time: its latest fix. A ghost bus that lost its tracking keeps its last fix there, and the response names no vehicle for it ([How should the map show a tracked bus that loses its tracking mid-trip?](23-tracking-lost-mid-trip.md)). A ghost bus that never started counts from its departure time.
  - A tracked departure adds when it started, for "departed 20:32, 2 min late".
  - On a line whose estimates don't show, a departure has no stop times. A ghost bus there leaves the response when it is finished, by the range the backend doesn't send.
- **A line, only when there is something to say**:
  - that its estimates don't show;
  - once it has no departure left today, its next first departure and the service day that is on. That isn't always tomorrow: the default timetable runs four lines on weekdays and the two Gri lines at weekends. Before a day with no timetable it is left out. A line with no departure at all today says nothing.
- **The day, only when today or tomorrow has no timetable** ([What does the map show on a holiday or a day with no known timetable?](27-no-timetable-day.md)):
  - today: the holiday's name or "timetable unavailable", the date the timetable is back and each line's first departure that day, for "Timetable back Mon 28 Sept: Sarı-Kırmızı Ring first 09:00 …". With no later day with a timetable entered, the date and the first departures are left out;
  - tomorrow: the same kind and name, for "No timetable tomorrow (Cumhuriyet Bayramı)".
- **Upstream can't be reached**, only while that is so.

### Route data

- **Stops, lines, paths, where each stop sits along its path, and each bus's make and doors come as a second response**, about 20 KB compressed. The page fetches it once per load.
- **It has no version.** Routes change about once in 4–5 years, and the school buys a new bus even more rarely (the user). A page open across such a change holds the old data until it is reloaded.
- **The server works out where each stop sits**, with the out-and-back rule it already has ([Should the projection follow a bus through an out-and-back?](17-turnaround-projection.md)). The page only places a point at a distance along a path.
- **The live response names a vehicle by its plate only.** The page looks up make and doors in the route data.
- **A bus the list doesn't have runs like any other.** The school doesn't announce a new bus, so the user adds it only after seeing one. The list feeds nothing but the Bus and Doors rows of a vehicle sheet: every plate upstream lists is logged ([What should the new logger store?](05-logger-storage.md)), tracked and estimated, at the line's ordinary pace until it has trips of its own ([Does a tracked bus's own pace improve its arrival estimates?](20-own-vehicle-pace.md)). Its sheet leaves those two rows out.

### Losing contact

- **With our server.** Once the newest answer is 10 s old, everything stops and turns grey: tracked pins, ghost pins and rows. At 60 s old, pins and rows are removed; the stop dots stay. The next answer brings everything back.
  - A banner reads "No connection · last updated 16:52:10" once the newest answer is 10 s old and the page has been visible for the last 10 s. Time while the page was hidden doesn't count, so a page that comes back and gets an answer shows no banner.
- **A restarting server, a Cloudflare error page and a request abandoned after 3 s count as no answer.** Until today's state is rebuilt the server answers "not ready" ([What does the live side load at start-up and after each nightly run?](31-live-side-loading.md)).
- **With upstream, while our server is fine.** 10 s without a successful upstream poll starts a blind spot and closes every listing, so every tracked bus becomes a ghost bus carried on from its last fix. A banner says "Live positions unavailable right now. Showing estimates." On a day with no timetable it reads only "Live positions unavailable right now.", under the day's banner. It appears 10–13 s after the last successful poll, and a stopped logger or a stopped Postgres shows it too ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)). The user has never seen upstream fail, but METU's network rarely does, and our server sits outside it.

### Load

- **500 to 1,000 phones at the busiest minute**, the user's guess. Nobody has a count.
- **That is up to 333 requests a second**, each a copy from memory, and about 9 Mbit/s if every one carried the full 3.4 KB.
- **The server** has 4 arm64 OCPU, 24 GB of memory, 4 Gbit/s and 200 GB of storage.

### Cloudflare

- **In front, as a firewall**: it hides the server's address and filters traffic. The live response doesn't rely on its cache.
- **Four Cloudflare features are switched off**: Email Obfuscation, Automatic HTTPS Rewrites, Rocket Loader and Replace insecure JavaScript libraries. Its docs say they can remove an ETag ([ETag headers](https://developers.cloudflare.com/cache/reference/etag-headers/)). They rewrite HTML, and the map needs none of them.
- **A lost ETag breaks nothing, but every poll then carries a body**: about 70 KB a minute per phone instead of 20.
- **To test once the map is live**:
  - that an unchanged answer comes back through Cloudflare with no body;
  - whether Free honours a cache time of a few seconds set by the server's own headers. Cloudflare's docs give Free a 2-hour minimum for the [cache-time setting](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/) and don't say what happens with [origin headers](https://developers.cloudflare.com/cache/concepts/cache-control/).
- **With its cache on, Cloudflare answers phones' ETags itself.** On a cache miss it doesn't pass the phone's ETag to the server, because it needs the full body to fill its cache. The server then sends one full body per cache time to each Cloudflare location.
- **Campus riders probably don't share one address.** METU owns 144.122.0.0/16, and the devices checked on campus Wi-Fi each had their own public IPv4. That doesn't rule out a shared pool. No per-address limit is set, so nothing depends on it.
- **The firewall and TLS**: `api.ringnerede.com` is a proxied record to the server, with a Let's Encrypt certificate on Traefik and Cloudflare on Full (strict). Ports 80 and 443 stay open; the server's address isn't published ([How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md)).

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
  | 2 s | 1 s | 100 KB/min | 500/s |
  | 3 s | 1.5 s | 70 KB/min | 333/s |
  | 5 s | 2.5 s | 40 KB/min | 200/s |

- **The page computing estimates.** It would download about 3,000 trips' stop passages for the last 182 days and each vehicle's last 7 days, of the order of 1 MB a day (an estimate). The predictor would run in every browser and on the server for the replay. Riders gain nothing: every new fix still comes from the server.
- **The server sending a position every second.** Five times the traffic, and pins that jump once a second.
- **Gliding on for 60 s without contact.** A tracked pin moving on a prediction nobody can check causes distrust.
- **Freezing without clearing at 60 s.** A phone unlocked after 20 min on a bad connection would show a 20-minute-old grey map.
- **Freezing tracked pins only.** The page would need its own rule for which pins and rows depend on live data.
- **A pin that never moves backwards.** It would sit where the estimates don't put the bus.
- **Route data built into the page.** The page build would have to place stops along paths itself, with a second copy of the out-and-back rule.
- **A route-data version in every live response.** It would guard a change that comes about once in 4–5 years.
- **A field on every response saying upstream is reachable.**

From [How is v1 split into processes and packages, and deployed on Dokploy?](33-processes-and-packages.md):

- **The backend serves both responses at `api.ringnerede.com`**, and the page is `ringnerede.com`.
- **The backend doesn't poll upstream.** The logger does, and the backend reads what it wrote: on a Postgres notification, and every 3 s regardless.
- **A deploy starts the new backend first**, so "No connection" shows on a crash, not on a deploy.
