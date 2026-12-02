-- Scratch-only table for an EXPLAIN ANALYZE tuning demonstration.
DROP TABLE IF EXISTS fe_big;
CREATE TABLE fe_big AS
SELECT (1 + g % 3) AS model_id,
       (ARRAY['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'])[1 + g % 3] AS model_code,
       timestamptz '2025-01-01' + (g * interval '1 minute') AS valid_utc,
       (g % 72) AS lead_hours,
       (random() * 6 - 3)::real AS temp_err
FROM generate_series(1, 1000000) AS g;
ANALYZE fe_big;
