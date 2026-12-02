-- Point-in-time question: what did each model say about 18:00 UTC yesterday?
SELECT m.label,
       f.as_of_utc,
       f.valid_utc,
       f.lead_hours,
       f.temp_c AS forecast_c,
       o.temp_c AS observed_c,
       round((f.temp_c - o.temp_c)::numeric, 1) AS error_c
FROM forecast f
JOIN model m ON m.model_id = f.model_id
JOIN observation o ON o.station_id = f.station_id AND o.report_time = f.valid_utc
WHERE f.valid_utc = date_trunc('day', now() - interval '1 day') + interval '18 hours'
ORDER BY m.label, f.lead_hours DESC;
