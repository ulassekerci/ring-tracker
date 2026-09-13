-- Logger activity per UTC minute across both tables (for logger-downtime detection).
-- Output: data/minutes.csv via extract.sh.
COPY (
  WITH r AS (
    SELECT plate, color, "timestamp" AS ts FROM ring_history
    UNION ALL
    SELECT plate, color, "timestamp" AS ts FROM ring_archive
  )
  SELECT extract(epoch FROM date_trunc('minute', ts))::bigint AS minute,
    count(*) AS n,
    count(DISTINCT plate) AS plates,
    string_agg(DISTINCT color, '|') AS colors
  FROM r
  GROUP BY 1
  ORDER BY 1
) TO STDOUT WITH CSV HEADER;
