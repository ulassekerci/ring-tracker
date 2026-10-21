-- One row per blind spot: a stretch of 30 s or more that no successful poll covers. It runs from the last
-- successful poll before it to the first one after, which writes the row. `why` is for debugging:
-- `logger` when the logger wasn't running, and otherwise what stopped the first poll in the blind spot.
create table blind_spots (
  id integer generated always as identity primary key,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  why text not null check (why in ('logger', 'upstream', 'postgres'))
);
