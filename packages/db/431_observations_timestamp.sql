-- The backend reads a service day's observations by the time of their poll, when it rebuilds today.
create index observations_timestamp on observations (timestamp);
