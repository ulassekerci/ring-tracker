-- The factors of the range, as the last nightly run's replay fitted them: `f_low` scales the side of a range
-- before its estimate and `f_high` the side after it. Each row holds the ones that apply to its line and
-- semester status, which are its own or the pooled ones: for a ghost bus's estimates and for a tracked bus's,
-- and for an estimate up to 10 min ahead and for one beyond. A row from before the replay fitted them has 1s.
alter table replay_results
  add column ghost_f_low_up_to_10_min double precision not null default 1,
  add column ghost_f_high_up_to_10_min double precision not null default 1,
  add column ghost_f_low_beyond double precision not null default 1,
  add column ghost_f_high_beyond double precision not null default 1,
  add column tracked_f_low_up_to_10_min double precision not null default 1,
  add column tracked_f_high_up_to_10_min double precision not null default 1,
  add column tracked_f_low_beyond double precision not null default 1,
  add column tracked_f_high_beyond double precision not null default 1;
