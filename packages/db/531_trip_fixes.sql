-- One row per tracked trip that has any: the fixes the trip's projection kept, from its leave-event on, as the
-- derivation left them. `times` are the fixes' times in their order, and `progress` how far along its line's
-- path the trip was at each, in metres, as the path was when the row was derived. A fix the projection didn't
-- keep, off the path, isn't there, and neither is one from after the first fix of the garage stay a trip was
-- lost to. The replay estimates the trip from each. A trip's row goes when the trip does, so a run of the
-- derivation replaces the rows of the days it derives.
create table trip_fixes (
  trip_id integer primary key references trips (id) on delete cascade,
  times timestamptz[] not null,
  progress double precision[] not null,
  check (cardinality(times) > 0 and cardinality(times) = cardinality(progress))
);
