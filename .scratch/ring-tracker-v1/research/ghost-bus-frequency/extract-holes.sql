-- Every polling hole > 180 s inside a logged trip, with where it happened.
-- Output: data/holes.csv via extract.sh. Read-only.
COPY (
  WITH r AS (
    SELECT 'h' AS src, trip_id, plate, color, "timestamp" AS ts, lat, lng, address FROM ring_history
    UNION ALL
    SELECT 'a' AS src, trip_id, plate, color, "timestamp" AS ts, lat, lng, address FROM ring_archive
  ), g AS (
    SELECT r.*,
      lag(ts) OVER w AS prev_ts, lag(lat) OVER w AS prev_lat, lag(lng) OVER w AS prev_lng,
      lag(address) OVER w AS prev_address,
      min(ts) OVER (PARTITION BY src, trip_id) AS trip_t0,
      max(ts) OVER (PARTITION BY src, trip_id) AS trip_t1
    FROM r
    WINDOW w AS (PARTITION BY src, trip_id ORDER BY ts)
  )
  SELECT src, trip_id, plate, color,
    extract(epoch FROM prev_ts)::bigint AS hole_start,
    extract(epoch FROM ts - prev_ts)::int AS hole_secs,
    extract(epoch FROM prev_ts - trip_t0)::int AS since_trip_start,
    extract(epoch FROM trip_t1 - ts)::int AS until_trip_end,
    prev_lat || ',' || prev_lng AS p_before, lat || ',' || lng AS p_after,
    prev_address AS a_before, address AS a_after
  FROM g
  WHERE ts - prev_ts > interval '180 seconds'
  ORDER BY hole_start
) TO STDOUT WITH CSV HEADER;
