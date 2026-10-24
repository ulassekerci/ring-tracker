-- The new logger's record since the switch: fixes per service day, blind spots with the listings each
-- closed, and buses upstream dropped and listed again within 330 s. Read-only.
-- Run: psql "$DATABASE_URL" -f record.sql > out/record.txt

\pset footer off

\echo == fixes per service day
select (timestamp at time zone 'Europe/Istanbul' - interval '6 hours')::date as service_day,
       count(*) as fixes, count(distinct plate) as plates
from observations where legacy_id is null group by 1 order by 1;

\echo == blind spots, campus time, with the listings each closed
select id, (started_at at time zone 'Europe/Istanbul')::timestamp(0) as started,
       extract(epoch from ended_at - started_at)::numeric(6, 1) as seconds, why,
       (select count(*) from listings where unlisted_at = blind_spots.started_at
          and listed_at >= '2026-10-13 05:52+00') as listings_closed
from blind_spots order by started_at;

\echo == blind spots by length
select min(extract(epoch from ended_at - started_at))::int as from_s,
       max(extract(epoch from ended_at - started_at))::int as to_s, count(*)
from blind_spots
group by width_bucket(extract(epoch from ended_at - started_at), array[10, 12, 15, 20, 25, 30, 35, 60, 120, 3600])
order by 1;

\echo == dropped and listed again within 330 s, not by a blind spot
with l as (
  select plate, listed_at, unlisted_at,
         lead(listed_at) over (partition by plate order by listed_at) as next_listed_at
  from listings where listed_at >= '2026-10-13 05:52+00')
select plate, (unlisted_at at time zone 'Europe/Istanbul')::timestamp(0) as last_seen,
       extract(epoch from next_listed_at - unlisted_at)::int as seconds_gone
from l
where next_listed_at - unlisted_at < interval '330 seconds'
  and not exists (select 1 from blind_spots where started_at = l.unlisted_at)
order by unlisted_at;
