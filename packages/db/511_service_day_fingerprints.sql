-- One row per service day the nightly run has derived, with its fingerprint: what the day was derived with.
-- That is `holiday`, `unknown`, or the day's departure list. A run replaces the rows of the days it derives.
create table service_day_fingerprints (
  service_day date primary key,
  fingerprint text not null
);
