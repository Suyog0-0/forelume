-- Each forecast joined to the airport report at its valid time.
-- The persistence baseline is the newest observation in the two hours before the forecast snapshot.
CREATE MATERIALIZED VIEW mv_forecast_error AS
SELECT f.station_id,
       f.model_id,
       m.code  AS model_code,
       m.label AS model_label,
       f.as_of_utc,
       f.valid_utc,
       f.lead_hours,
       CASE WHEN f.lead_hours < 6  THEN '00-06h'
            WHEN f.lead_hours < 12 THEN '06-12h'
            WHEN f.lead_hours < 24 THEN '12-24h'
            WHEN f.lead_hours < 48 THEN '24-48h'
            ELSE '48-72h' END AS lead_bucket,
       f.temp_c        - o.temp_c        AS temp_err,
       f.dewpoint_c    - o.dewpoint_c    AS dew_err,
       f.wind_speed_kt - o.wind_speed_kt AS wind_err,
       p.temp_c        - o.temp_c        AS persist_temp_err,
       p.dewpoint_c    - o.dewpoint_c    AS persist_dew_err,
       p.wind_speed_kt - o.wind_speed_kt AS persist_wind_err
FROM forecast f
JOIN model m ON m.model_id = f.model_id
JOIN observation o ON o.station_id = f.station_id AND o.report_time = f.valid_utc
LEFT JOIN LATERAL (
  SELECT o0.temp_c, o0.dewpoint_c, o0.wind_speed_kt
  FROM observation o0
  WHERE o0.station_id = f.station_id
    AND o0.report_time <= f.as_of_utc
    AND o0.report_time > f.as_of_utc - interval '2 hours'
  ORDER BY o0.report_time DESC
  LIMIT 1
) p ON true
WITH DATA;

CREATE INDEX mv_forecast_error_idx ON mv_forecast_error (model_code, lead_bucket);

-- Counts are per variable, so the dashboard never labels missing values as scored pairs.
CREATE VIEW v_scoreboard AS
SELECT model_code,
       model_label,
       lead_bucket,
       count(temp_err)::int AS temp_n,
       round(avg(abs(temp_err))::numeric, 2)::float8         AS temp_mae,
       round(avg(temp_err)::numeric, 2)::float8              AS temp_bias,
       round(avg(abs(persist_temp_err))::numeric, 2)::float8 AS temp_mae_persistence,
       count(dew_err)::int AS dew_n,
       round(avg(abs(dew_err))::numeric, 2)::float8          AS dew_mae,
       round(avg(dew_err)::numeric, 2)::float8               AS dew_bias,
       round(avg(abs(persist_dew_err))::numeric, 2)::float8  AS dew_mae_persistence,
       count(wind_err)::int AS wind_n,
       round(avg(abs(wind_err))::numeric, 2)::float8         AS wind_mae,
       round(avg(wind_err)::numeric, 2)::float8              AS wind_bias,
       round(avg(abs(persist_wind_err))::numeric, 2)::float8 AS wind_mae_persistence
FROM mv_forecast_error
GROUP BY model_code, model_label, lead_bucket;

-- Allows the least-privilege ingest role to refresh the materialized view.
CREATE FUNCTION refresh_forecast_error() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS
$$ REFRESH MATERIALIZED VIEW mv_forecast_error $$;

REVOKE ALL ON FUNCTION refresh_forecast_error() FROM PUBLIC;
