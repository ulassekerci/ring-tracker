-- What the replay found of each line in each semester status, as the last nightly run left it: how many of
-- the line's tracked trips it scored there, and whether the line's estimates show there. `line` is the line's
-- id. A run replaces every row, in the one transaction that holds everything it writes.
create table replay_results (
  line text not null,
  in_semester boolean not null,
  scored_trips integer not null,
  estimates_show boolean not null,
  primary key (line, in_semester)
);
