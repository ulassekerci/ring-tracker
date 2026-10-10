-- One row per trip and position in its line's stop order, as the derivation timed it from the record: when
-- the trip reached the stop there and when it departed it. `position` counts from 0, the line's first stop,
-- so a stop the line visits twice has two rows. `stop` is the id of the stop at that position, as the line's
-- stop order had it when the row was derived. A time the record doesn't give is null: the first stop has no
-- reached time and the last no departed time, and a stop between them lacks the one whose two fixes are
-- over 60 s apart. A stop with neither time has no row. A trip's rows go when the trip does, so a run of the
-- derivation replaces the rows of the days it derives.
create table stop_passages (
  trip_id integer not null references trips (id) on delete cascade,
  position integer not null,
  stop text not null,
  reached_at timestamptz,
  departed_at timestamptz,
  primary key (trip_id, position),
  check (reached_at is not null or departed_at is not null)
);
