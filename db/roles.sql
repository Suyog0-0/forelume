-- Do not commit this file after replacing the placeholder passwords.
-- Run as an administrator: node --experimental-strip-types --env-file=.env.neon scripts/run-sql.ts db/roles.sql
CREATE ROLE ingest_writer LOGIN PASSWORD 'CHANGE_ME_1';
CREATE ROLE api_reader LOGIN PASSWORD 'CHANGE_ME_2';

GRANT USAGE ON SCHEMA public TO ingest_writer, api_reader;

-- The pipeline can write data and logs but cannot DELETE.
GRANT SELECT ON station, model TO ingest_writer;
GRANT SELECT, INSERT, UPDATE ON observation, forecast, ingest_run TO ingest_writer;
GRANT SELECT, INSERT ON dq_issue, raw_payload TO ingest_writer;
GRANT USAGE ON SEQUENCE dq_issue_id_seq TO ingest_writer;
GRANT EXECUTE ON FUNCTION refresh_forecast_error() TO ingest_writer;

-- The public application only reads.
GRANT SELECT ON station, model, observation, forecast, ingest_run, dq_issue, mv_forecast_error, v_scoreboard TO api_reader;
-- Enforced by the server for every session of this role, also behind a connection pooler.
ALTER ROLE api_reader SET default_transaction_read_only = on;
ALTER ROLE api_reader SET statement_timeout = '12s';
