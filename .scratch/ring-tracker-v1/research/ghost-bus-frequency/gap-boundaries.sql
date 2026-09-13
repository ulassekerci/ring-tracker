-- Trips on either side of the two long multi-line zero-row runs, with row ids (read-only).
-- Run: ./q.sh -f gap-boundaries.sql > gap-boundaries.txt
\echo '== 2026-01-17 evening .. 2026-02-12 (Jan-Feb gap and restart week)'
WITH r AS (
  SELECT 'h' AS src, id, trip_id, plate, color, address, "timestamp" AS ts FROM ring_history
  WHERE "timestamp" BETWEEN '2026-01-17 18:00+00' AND '2026-02-12 07:00+00'
  UNION ALL
  SELECT 'a', id, trip_id, plate, color, address, "timestamp" FROM ring_archive
  WHERE "timestamp" BETWEEN '2026-01-17 18:00+00' AND '2026-02-12 07:00+00'
)
SELECT src, trip_id, plate, color, min(id) AS min_id, max(id) AS max_id, count(*) AS rows,
  min(ts AT TIME ZONE 'Europe/Istanbul') AS first_local, max(ts AT TIME ZONE 'Europe/Istanbul') AS last_local,
  (array_agg(address ORDER BY ts))[1] AS first_addr, (array_agg(address ORDER BY ts DESC))[1] AS last_addr
FROM r GROUP BY 1, 2, 3, 4 ORDER BY first_local;

\echo '== 2026-07-05 evening .. 2026-07-13 morning (Jul 6-12 gap)'
WITH r AS (
  SELECT 'h' AS src, id, trip_id, plate, color, address, "timestamp" AS ts FROM ring_history
  WHERE "timestamp" BETWEEN '2026-07-05 17:00+00' AND '2026-07-13 07:30+00'
  UNION ALL
  SELECT 'a', id, trip_id, plate, color, address, "timestamp" FROM ring_archive
  WHERE "timestamp" BETWEEN '2026-07-05 17:00+00' AND '2026-07-13 07:30+00'
)
SELECT src, trip_id, plate, color, min(id) AS min_id, max(id) AS max_id, count(*) AS rows,
  min(ts AT TIME ZONE 'Europe/Istanbul') AS first_local, max(ts AT TIME ZONE 'Europe/Istanbul') AS last_local,
  (array_agg(address ORDER BY ts))[1] AS first_addr, (array_agg(address ORDER BY ts DESC))[1] AS last_addr
FROM r GROUP BY 1, 2, 3, 4 ORDER BY first_local;
