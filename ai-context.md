# FORELUME implementation context

## Overview

FORELUME verifies weather forecasts at Kathmandu’s VNKT airport. It stores official METAR observations, snapshots configured Open-Meteo models, and calculates error against both observations and a persistence baseline.

## Stack

- Node.js ES modules; Node 20 target for the Lambda bundle.
- PostgreSQL via `pg`; Neon is the intended hosted database.
- React, Vite, and Recharts for the dashboard.
- Express only as the local adapter for Vercel-compatible API handlers.
- AWS Lambda/EventBridge/S3 for the primary ingest path; GitHub Actions as fallback and external monitor.

## Architecture

`lib/pipeline.js` owns fetching, raw-first persistence, validation, idempotent writes, DQ logs, and score refresh. `lambda/ingest.js` and `scripts/run-ingest.js` are thin callers. API files call query helpers in `lib/queries.js` using the reader pool. PostgreSQL migrations define integrity rules and the scored-pair materialized view.

All storage/scheduling timestamps are UTC. The UI formats timestamps in `Asia/Kathmandu` only. Forecast records retain `as_of_utc` and `valid_utc`; database constraints enforce that valid time is in the future relative to as-of time.

## Key patterns

- Environment configuration: `.env.example` is safe to commit; `.env*` is ignored except the example file.
- Raw storage modes: `s3`, `db`, or `none`; database is the local/fallback mode.
- Natural keys: observations use `(station_id, report_time)`; forecasts use `(station_id, model_id, as_of_utc, valid_utc)`.
- API parameters: validate using `lib/params.js`; never interpolate untrusted fields into SQL.
- Dashboard: components fetch their own bounded read endpoints; `App` refreshes current observation and ops data each minute.

## Confirmed verification

On 2 Dec 2026 in the project workspace: six unit tests passed; the Vite production build and Lambda esbuild bundle passed; direct NOAA/Open-Meteo source check passed (VNKT 48/48 reports, all three configured models exposed required hourly values). Database, cloud, deployment, and monitoring operations are not yet verified.

## Constraints

- Only VNKT is confirmed.
- Do not make seasonal claims from short-lived data.
- Use the configured data providers according to their current terms.
- Never commit secrets or real role passwords.
