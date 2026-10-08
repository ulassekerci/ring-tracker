-- The time of the last successful poll, which the logger keeps as it goes. One row, and none before the
-- logger's first successful poll.
create table last_successful_poll (
  only_row boolean primary key default true check (only_row),
  polled_at timestamptz not null
);
