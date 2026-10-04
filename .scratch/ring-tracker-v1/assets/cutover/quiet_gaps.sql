-- How often does a vehicle's tracker go quiet for 2 to 5.5 min in the legacy logs?
-- Upstream drops an unreachable tracker after about 2-5 min, and the import treats a
-- silence under 330 s as one listing. So these silences are the most that could be
-- "dropped and listed again within 330 s" under the new logger.
-- Read-only. Run: psql "$LEGACY_DATABASE_URL" -f quiet_gaps.sql
-- From 2026-02-17, where the record has no id holes.

\pset footer off

create temp view steps as
with r as (
  select plate, timestamp t, lat::float8 la, lng::float8 lo from ring_history where timestamp >= '2026-02-17'
  union all
  select plate, timestamp, lat::float8, lng::float8 from ring_archive where timestamp >= '2026-02-17'),
g as (
  select plate, t, la, lo,
         lead(t) over w nt, lead(la) over w nla, lead(lo) over w nlo
  from r window w as (partition by plate order by t))
select plate, t,
       extract(epoch from nt - t) gap,
       111320 * sqrt(power(nla - la, 2) + power((nlo - lo) * cos(radians(la)), 2)) moved,
       (t at time zone 'Europe/Istanbul' - interval '6 hours')::date service_day
from g where nt is not null;

\echo == silences of 120-330 s between consecutive rows of one vehicle
select count(*) filter (where gap between 120 and 330)                   as quiet_120_330s,
       count(*) filter (where gap between 120 and 330 and moved > 100)   as moved_over_100m,
       count(*) filter (where gap between 120 and 330 and moved <= 100)  as stood_still,
       count(distinct service_day)                                       as service_days
from steps;

\echo == by month
select to_char(date_trunc('month', t), 'YYYY-MM') as month,
       count(*) filter (where gap between 120 and 330 and moved > 100)  as moved_over_100m,
       count(*) filter (where gap between 120 and 330 and moved <= 100) as stood_still,
       count(distinct service_day)                                      as service_days
from steps group by 1 order by 1;
