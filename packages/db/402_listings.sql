-- One row per vehicle per listing: the first and the last poll that showed the plate. The row is written
-- when the listing opens, with `unlisted_at` empty, and completed once, when it closes.
create table listings (
  id integer generated always as identity primary key,
  plate text not null,
  listed_at timestamptz not null,
  unlisted_at timestamptz
);
