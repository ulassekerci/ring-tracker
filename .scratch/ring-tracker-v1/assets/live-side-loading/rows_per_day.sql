-- Logged rows per service day in the legacy logs, ring_history and ring_archive together, since 2026-02-16.
-- A legacy row is close to one per new fix, so this is the size of the record a restart reads to rebuild today.
-- Read-only. Run: psql "$LEGACY_DATABASE_URL" -X -f rows_per_day.sql > out/rows_per_day.txt
with r as (
  select (timestamp at time zone 'Europe/Istanbul' - interval '6 hours')::date as service_day, count(*) as n
  from (select timestamp from ring_history union all select timestamp from ring_archive) x
  where timestamp >= '2026-02-16'
  group by 1
)
select count(*) as days,
       percentile_cont(0.5) within group (order by n) as p50,
       percentile_cont(0.9) within group (order by n) as p90,
       max(n) as max
from r;

with r as (
  select (timestamp at time zone 'Europe/Istanbul' - interval '6 hours')::date as service_day, count(*) as n
  from (select timestamp from ring_history union all select timestamp from ring_archive) x
  where timestamp >= '2026-02-16'
  group by 1
)
select service_day, n from r order by n desc limit 5;
