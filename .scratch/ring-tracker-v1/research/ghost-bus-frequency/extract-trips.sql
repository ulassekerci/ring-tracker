-- One row per logged trip (ring_history and ring_archive together).
-- Output: data/trips.csv via extract.sh. Read-only: a single SELECT wrapped in COPY TO STDOUT.
-- gap = seconds between consecutive polls of the same trip.
COPY (
  WITH r AS (
    SELECT 'h' AS src, trip_id, plate, color, "timestamp" AS ts, service_time, lat, lng, address
    FROM ring_history
    UNION ALL
    SELECT 'a' AS src, trip_id, plate, color, "timestamp" AS ts, service_time, lat, lng, address
    FROM ring_archive
  ), g AS (
    SELECT r.*,
      extract(epoch FROM ts - lag(ts) OVER (PARTITION BY src, trip_id ORDER BY ts, service_time)) AS gap
    FROM r
  )
  SELECT
    src, trip_id,
    min(plate) AS plate, max(plate) AS plate_max,
    count(*) AS n,
    extract(epoch FROM min(ts))::bigint AS t0,
    extract(epoch FROM max(ts))::bigint AS t1,
    min(service_time) AS st0, max(service_time) AS st1,
    (array_agg(color ORDER BY ts))[1] AS c_first,
    (array_agg(color ORDER BY ts DESC))[1] AS c_last,
    string_agg(DISTINCT color, '|') AS colors,
    coalesce(max(gap), 0)::int AS max_gap,
    sum(CASE WHEN gap > 60 THEN 1 ELSE 0 END) AS n_gap60,
    sum(CASE WHEN gap > 180 THEN 1 ELSE 0 END) AS n_gap180,
    (array_agg(lat || ',' || lng ORDER BY ts))[1] AS p_first,
    (array_agg(lat || ',' || lng ORDER BY ts DESC))[1] AS p_last,
    (array_agg(address ORDER BY ts))[1] AS a_first,
    (array_agg(address ORDER BY ts DESC))[1] AS a_last
  FROM g
  GROUP BY src, trip_id
  ORDER BY t0
) TO STDOUT WITH CSV HEADER;
