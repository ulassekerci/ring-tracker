-- One row per departure of each service day with a timetable, as the derivation made it from the record.
-- `line` is the line's id and `departure` the departure time. A tracked one is a trip: the vehicle that
-- started it, its leave-event as `started_at`, and how it ended. One that arrived has its arrival as
-- `finished_at`, and a lost one has none. A departure no vehicle started is a ghost bus, or blind where a
-- blind spot covers it. A run of the derivation replaces the rows of the days it derives.
create table trips (
  id integer generated always as identity primary key,
  service_day date not null,
  line text not null,
  departure timestamptz not null,
  status text not null check (status in ('tracked', 'ghost_bus', 'blind')),
  plate text,
  started_at timestamptz,
  finished_at timestamptz,
  ended text check (ended in ('arrived', 'lost')),
  unique (service_day, line, departure),
  check (
    case when status = 'tracked' then plate is not null and started_at is not null and ended is not null
    else plate is null and started_at is null and ended is null end
  ),
  check ((finished_at is not null) = (ended is not distinct from 'arrived'))
);
