# FORELUME product specification

## Product goal

Provide a small, auditable dashboard that answers how accurately configured weather models predicted conditions at Kathmandu airport, by forecast lead time and against a no-change baseline.

## Functional requirements

1. Collect VNKT METAR observations every 30 minutes and forecast snapshots every three hours.
2. Preserve raw payloads before parsing, in the PostgreSQL `raw_payload` table.
3. Normalize known source quirks and log rejects/data-quality issues without corrupting valid data.
4. Idempotently load observations and forecasts with run lineage and new/updated/unchanged counts.
5. Persist both forecast as-of and valid timestamps, and reject forecasts about the past.
6. Score temperature, dew point, and wind speed at exact observed valid times; display MAE, bias, persistence MAE, and sample sizes.
7. Provide latest observation, comparison, scoreboard, ops, and health endpoints.
8. Show a responsive dashboard with loading, empty, stale, and API-error states.
9. Support raw replay, checksums, database constraints/tuning exercises, and least-privilege role templates.

## Non-functional requirements

- Storage and schedules use UTC; the UI displays Nepal time.
- API access is read-only and inputs are bounded/validated.
- Public source requests use timeouts and bounded retry/backoff.
- Reprocessing a raw wrapper does not create duplicate observations, forecasts, or DQ entries.
- Credentials only come from environment variables or provider secrets.

## User journey

1. A scheduler starts an ingest mode.
2. Ingest saves the raw wrapper, validates records, upserts database rows, and refreshes scores.
3. A visitor opens the dashboard to see the current airport report, forecast/actual comparison, score table, and pipeline health.
4. A project reviewer can demonstrate constraints, point-in-time queries, replay, query tuning, role boundaries, and recovery using repository scripts and SQL.

## Main risks

1. GitHub Actions starts scheduled runs on a best-effort basis and can delay or skip them; the 24-hour METAR lookback and manual `metar 168` backfill recover missed reports.
2. Provider model IDs or terms can change; `npm run check` is required before collection/deployment.
3. A single airport and short dataset can yield small samples; the interface must show sample sizes and documentation must avoid general claims.

## Out of scope

Forecast-model training, multi-airport coverage without validation, commercial use without approval, and seasonal conclusions are out of scope.
