## GET https://ring.metu.edu.tr/ring.json

Returns the current positions and status of all METU campus rings that are actively running. This is the live vehicle feed used to power ring-tracking maps.

### Authentication
None required.

### Parameters
None. The endpoint always returns the full set of currently running vehicles.

### Request Example
```http
GET /ring.json HTTP/1.1
Host: ring.metu.edu.tr
```

```bash
curl https://ring.metu.edu.tr/ring.json
```

### Response

**200 OK**

Returns a JSON array of vehicle objects.

> **Gotcha:** when no rings are currently running (e.g. outside service hours), the endpoint does **not** return an empty array (`[]`). It returns an empty page/body instead. Clients must handle an empty or non-JSON response as "no vehicles running," not treat it as a parse error.

```json
[
  {
    "lat": "39.907168",
    "lng": "32.784343",
    "addr": "ODTU A1 Kapisi",
    "dir": 0,
    "sp": "15",
    "clr": "#9600CD",
    "ago": 0.2,
    "key": "YDYO - ODTU A1 Kapisi - purple",
    "id": "06 DF 8064",
    "stops": []
  }
]
```

### Response Fields

| Field   | Type      | Description |
|---------|-----------|--------------|
| `lat`   | `string`  | Latitude of the vehicle's last known position. |
| `lng`   | `string`  | Longitude of the vehicle's last known position. |
| `addr`  | `string`  | Name of the last stop the vehicle passed or is at. |
| `dir`   | `number`  | Heading index (not degrees), bucketed into 45° increments (0, 45, 90, ... 315). |
| `sp`    | `string`  | Vehicle speed in km/h. |
| `clr`   | `string`  | Hex color associated with the vehicle's current route section. There is no driver input, just upstream prediction. |
| `ago`   | `number`  | Age of the position fix, in minutes, in steps of 0.1 (i.e. 6-second resolution). `0.2` means the fix is 12 seconds old. This does not climb indefinitely for a given vehicle — see notes below on how/when unreachable trackers actually get dropped. |
| `key`   | `string`  | Composite string in the form `"previous stop - last stop - color"`. Color is lowercase english. |
| `id`    | `string`  | Vehicle's license plate. Acts as a stable identifier for the vehicle across requests. |
| `stops` | `Stop[]`  | Was intended to hold upcoming stop ETAs. Effectively dead: the ETA feature was removed from the official frontend too, so this isn't a "sometimes flaky" field waiting on a fix — treat it as permanently unsupported and don't build on it. |

### Notes / Gotchas
- **Empty response ≠ empty array.** When no rings are running, the body is empty rather than `[]`. Parse defensively (e.g. treat empty/whitespace body or a JSON parse failure as zero vehicles) instead of assuming valid JSON is always returned.
- **`lat`/`lng`/`sp` are strings**, not numbers — cast before doing math or comparisons.
- **`stops` is permanently abandoned.** The ETA feature was pulled from the official frontend as well, don't build against it at all.
- **No documented rate limit.** In practice, polling at 1 request/second has been run continuously for a year without issue, so that's a reasonable ceiling to treat as "safe." That said, it's a shared university service, so don't poll faster than you actually need.
- **Vehicles disappear from the array** when they stop running (end of shift/route), rather than being marked inactive — track vehicles by `id` and handle their disappearance as "no longer running," not as an error.
- **There is an undocumented deadline for unreachable trackers.** Unreachable vehicles do get dropped from the array, its exact mechanism is unknown — possibly a heartbeat/keepalive from the tracker rather than pure fix age. Observed drop times so far: 126 s, and 216–282 s on the trips lost in Aug–Sep 2026. Treat this as noisy/variable rather than a fixed threshold, and don't hardcode any of these numbers as a cutoff.
- **Parked/stationary vehicles do NOT drop from the array.** The GPS trackers reduce their reporting cadence when stationary, down to a minimum of once every 300 seconds — but unlike unreachable trackers, they stay present in the array with a growing `ago` value rather than disappearing. So a high `ago` alone is not a reliable signal that a vehicle is gone; a vehicle can simply be parked and slow to report.

- **Upstream lists vehicles on its own timetable.** A vehicle appears about 8 minutes before the departure upstream expects it to drive, usually while still in the garage, even if its tracker was already reporting. It disappears within about 30 seconds of arriving back at its line's first stop. At A2 Metro that's often 125–200 m before the stop, as it heads to the garage. A vehicle driving back-to-back trips stays in the array between them.
- **That timetable isn't always right.** On default weekdays it expects Sarı-Kırmızı departures at both 17:00 and 17:05. Only 17:05 is real, so it lists an extra bus at about 16:52 that often never leaves the garage.
- **Upstream colors also can be wrong.** From Nov 2025 to Jan 2026 a ring bus ran a temporary extra service with its own route, and `clr` showed it as Sarı-Kırmızı. Do not trust colors blindly, they are just upstream predictions.
- **`addr` and `key` come from upstream's own stop detection, which isn't trusted.** Work out stops from positions and route geometry instead.

### Error Responses
A structured error body have not been observed. If the service is down, expect a non-200 status or a connection failure, handle defensively.