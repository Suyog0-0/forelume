# FORELUME implementation context

## Overview

FORELUME verifies weather forecasts at Kathmandu’s VNKT airport. It stores official METAR observations, snapshots configured Open-Meteo models, and calculates error against both observations and a persistence baseline.

## Stack

- Strict TypeScript ES modules; Node 20 target for the bundled Lambda output. Local TypeScript scripts require Node 22.6+ type stripping.
- PostgreSQL via `pg`; Neon is the intended hosted database.
- React, Vite, and Recharts for the dashboard.
- Express only as the local adapter for Vercel-compatible API handlers.
- GitHub Actions for scheduled and manual ingestion (`ingest.yml`) and the hourly health check (`health.yml`); Neon PostgreSQL for data and raw payloads; Vercel for the dashboard and API. No AWS resources are deployed; `lambda/` is unused code.

## Architecture

`lib/pipeline.ts` owns fetching, raw-first persistence, validation, idempotent writes, DQ logs, and score refresh. `lambda/ingest.ts` and `scripts/run-ingest.ts` are thin callers. API files call query helpers in `lib/queries.ts` using the reader pool. PostgreSQL migrations define integrity rules and the scored-pair materialized view.

All storage/scheduling timestamps are UTC. The UI formats timestamps in `Asia/Kathmandu` only. Forecast records retain `as_of_utc` and `valid_utc`; database constraints enforce that valid time is in the future relative to as-of time.

## Key patterns

- Environment configuration: `.env.example` is safe to commit; `.env*` is ignored except the example file.
- Local dev/API configuration: both commands load `.env`, then `.env.neon` when present. `.env.neon` overrides matching file values; shell environment variables override both. `npm run dev` starts Vite and the API together; use `npm run api` by itself only when starting the API separately.
- Raw storage modes: `db` (deployment and local), `none`, and an unused `s3` mode.
- Natural keys: observations use `(station_id, report_time)`; forecasts use `(station_id, model_id, as_of_utc, valid_utc)`.
- API parameters: validate using `lib/params.ts`; never interpolate untrusted fields into SQL.
- Dashboard: components fetch their own bounded read endpoints; `App` refreshes current observation and ops data each minute.

## Confirmed verification

On 4 Dec 2026 in the project workspace: strict type-checking and 10 tests passed; Vite and Lambda builds passed; dependency audit reported zero vulnerabilities. Local `npm run dev` served the page and all five proxied API routes returned HTTP 200 JSON. The public Vercel deployment for commit `3fc21c0` is READY and its API endpoints return JSON. The available dataset is stale and has no scored pairs; AWS and monitoring operations remain unverified.

## Dashboard UI

The dashboard has light and dark themes driven by design tokens (`src/styles/tokens.css`) and shared primitives in `src/components/ui/`. See `.ai/memory/architecture.md` for the structure. The dashboard and API have been checked against the configured Neon data; current freshness and scoreboard limitations are recorded in `docs/implementation-progress.md`.

## TypeScript migration

Application, API, database, ingestion, CLI, test, and context-automation sources use `.ts`/`.tsx`. `tsconfig.json` enables strict checks, excludes JavaScript, and includes tests. Node scripts run with `--experimental-strip-types`; the Lambda bundle is built from `lambda/ingest.ts`.

## Constraints

- Only VNKT is confirmed.
- Do not make seasonal claims from short-lived data.
- Use the configured data providers according to their current terms.
- Never commit secrets or real role passwords.
