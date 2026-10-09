-- The legacy import carries on after the highest legacy id it has written, and writes none twice. The logger's
-- own observations have no legacy id and aren't in the index.
create unique index observations_legacy_id on observations (legacy_id) where legacy_id is not null;
