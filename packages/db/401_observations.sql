-- One row each time a vehicle has a new fix: the fields upstream gave it, with the time of the poll that
-- showed it first. `ago` is in minutes. A row the legacy import wrote has its legacy row's id.
create table observations (
  id integer generated always as identity primary key,
  timestamp timestamptz not null,
  plate text not null,
  lat double precision not null,
  lng double precision not null,
  addr text,
  dir double precision,
  sp double precision,
  clr text,
  ago double precision,
  key text,
  legacy_id integer
);
