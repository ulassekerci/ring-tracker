-- Which stops do trips report, by schedule / day type / color-line? Read-only; prints a table.
-- Used to test whether temporary-schedule weekend trips colored Sarı-Kırmızı or Mor follow the gray routes.
-- Shows every address reported by >=15% of the category's trips. Service day = local time - 6 h.
WITH r AS (
  SELECT trip_id, color, address, "timestamp" AS ts FROM ring_history WHERE "timestamp" >= '2026-02-16'
  UNION ALL
  SELECT trip_id, color, address, "timestamp" AS ts FROM ring_archive WHERE "timestamp" >= '2026-02-16'
), c AS (
  SELECT trip_id, color, address, (ts AT TIME ZONE 'Europe/Istanbul') - interval '6 hours' AS svc FROM r
), k AS (
  SELECT trip_id, address,
    CASE
      WHEN svc::date BETWEEN '2026-07-13' AND '2026-09-13' AND extract(isodow FROM svc) >= 6 THEN 'temp weekend '
      WHEN svc::date BETWEEN '2026-07-13' AND '2026-09-13' THEN 'temp weekday '
      WHEN extract(isodow FROM svc) >= 6 THEN 'default weekend '
      ELSE 'default weekday '
    END ||
    CASE color
      WHEN '#FFFF57' THEN 'SK' WHEN '#FF0000' THEN 'SK' WHEN '#9600CD' THEN 'MOR'
      WHEN '#737373' THEN CASE WHEN svc::time < '13:05' THEN 'GS' ELSE 'GA' END
      ELSE color END AS cat
  FROM c
), tc AS (
  SELECT cat, count(DISTINCT trip_id) AS n FROM k GROUP BY cat
), ac AS (
  SELECT cat, address, count(DISTINCT trip_id) AS trips FROM k GROUP BY cat, address
)
SELECT ac.cat, tc.n AS cat_trips,
  string_agg(ac.address || ' ' || round(100.0 * ac.trips / tc.n) || '%', ', ' ORDER BY ac.trips DESC) AS addresses
FROM ac JOIN tc USING (cat)
WHERE ac.trips >= 0.15 * tc.n
  AND ac.cat IN ('temp weekend SK', 'temp weekend MOR', 'temp weekday SK', 'temp weekday MOR',
                 'default weekend GS', 'default weekend GA', 'default weekday SK', 'default weekday MOR')
GROUP BY ac.cat, tc.n
ORDER BY ac.cat;
