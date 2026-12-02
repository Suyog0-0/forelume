CREATE TABLE station (
  station_id serial PRIMARY KEY,
  icao       text NOT NULL UNIQUE CHECK (icao ~ '^[A-Z]{4}$'),
  name       text NOT NULL,
  lat        double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon        double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  elev_m     int
);

CREATE TABLE model (
  model_id serial PRIMARY KEY,
  code     text NOT NULL UNIQUE,
  label    text NOT NULL
);

CREATE TABLE ingest_run (
  run_id         uuid PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('metar', 'forecast')),
  started_at     timestamptz NOT NULL,
  finished_at    timestamptz,
  status         text NOT NULL CHECK (status IN ('running', 'ok', 'partial', 'failed')),
  rows_parsed    int,
  rows_inserted  int,
  rows_updated   int,
  rows_unchanged int,
  rows_rejected  int,
  raw_ref        text
);

CREATE TABLE observation (
  station_id        int NOT NULL REFERENCES station (station_id),
  report_time       timestamptz NOT NULL,
  temp_c            smallint CHECK (temp_c BETWEEN -60 AND 60),
  dewpoint_c        smallint CHECK (dewpoint_c BETWEEN -80 AND 60),
  wind_dir_deg      smallint CHECK (wind_dir_deg BETWEEN 0 AND 360),
  wind_variable     boolean NOT NULL DEFAULT false,
  wind_speed_kt     smallint CHECK (wind_speed_kt BETWEEN 0 AND 200),
  visibility_m      int CHECK (visibility_m BETWEEN 0 AND 10000),
  visibility_capped boolean NOT NULL DEFAULT false,
  pressure_hpa      smallint CHECK (pressure_hpa BETWEEN 850 AND 1100),
  weather_text      text,
  flight_category   text,
  raw_metar         text NOT NULL,
  receipt_time      timestamptz,
  run_id            uuid REFERENCES ingest_run (run_id),
  inserted_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, report_time)
);

CREATE INDEX observation_time_idx ON observation (report_time);

CREATE TABLE forecast (
  station_id    int NOT NULL REFERENCES station (station_id),
  model_id      int NOT NULL REFERENCES model (model_id),
  as_of_utc     timestamptz NOT NULL,
  valid_utc     timestamptz NOT NULL,
  lead_hours    int GENERATED ALWAYS AS ((extract(epoch FROM (valid_utc - as_of_utc)) / 3600)::int) STORED,
  temp_c        real CHECK (temp_c BETWEEN -60 AND 60),
  dewpoint_c    real CHECK (dewpoint_c BETWEEN -80 AND 60),
  wind_speed_kt real CHECK (wind_speed_kt BETWEEN 0 AND 200),
  run_id        uuid REFERENCES ingest_run (run_id),
  inserted_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (station_id, model_id, as_of_utc, valid_utc),
  CHECK (valid_utc > as_of_utc)
);

CREATE INDEX forecast_valid_idx ON forecast (station_id, valid_utc);

CREATE TABLE dq_issue (
  id         bigserial PRIMARY KEY,
  run_id     uuid REFERENCES ingest_run (run_id),
  rule       text NOT NULL,
  detail     text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A replay of the same immutable raw wrapper must not duplicate its quality log.
CREATE UNIQUE INDEX dq_issue_run_rule_detail_uidx ON dq_issue (run_id, rule, coalesce(detail, ''));

CREATE TABLE raw_payload (
  key      text PRIMARY KEY,
  body     text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now()
);
