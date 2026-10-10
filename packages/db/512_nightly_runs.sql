-- One row per nightly run that finished, with when. A run writes it in the one transaction that holds
-- everything it writes, so a run that was cut off has no row.
create table nightly_runs (
  id integer generated always as identity primary key,
  finished_at timestamptz not null
);
