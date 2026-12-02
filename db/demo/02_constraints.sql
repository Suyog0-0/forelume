-- Run each statement separately: each one must be rejected by the database.
INSERT INTO observation (station_id, report_time, temp_c, raw_metar) VALUES (1, now(), 500, 'demo');
INSERT INTO forecast (station_id, model_id, as_of_utc, valid_utc, temp_c)
VALUES (1, 1, now(), now() - interval '1 hour', 10);
INSERT INTO observation (station_id, report_time, raw_metar) VALUES (999, now(), 'demo');
-- Duplicate-key example (uncomment after data exists):
-- INSERT INTO observation (station_id, report_time, raw_metar)
-- SELECT station_id, report_time, 'demo' FROM observation LIMIT 1;
