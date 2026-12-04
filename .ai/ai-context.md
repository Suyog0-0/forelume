# FORELUME Current Context

## Product and architecture

FORELUME evaluates configured numerical weather-model forecasts against observed weather at Kathmandu's Tribhuvan International Airport (VNKT). It is a forecast-verification study, not a forecasting service.

The detailed architectural authority is [../architecture.md](../architecture.md); the status-aware build roadmap is [../steps.md](../steps.md). Do not introduce a competing architecture without documenting the reason and updating those documents.

The implemented design is a raw-first Node.js ingestion core used by a Lambda wrapper and local scripts; PostgreSQL stores point-in-time forecast snapshots, observations, runs, and data-quality issues. React/Vite supplies the dashboard and Vercel-compatible API handlers serve read-only queries. Storage and schedules are UTC; the UI renders `Asia/Kathmandu` time.

## Verified implementation state — 2026-12-03

- Repository code, migrations, source adapters, raw-store fallback, Lambda wrapper, read API, dashboard, workflows, and recovery/proof utilities exist as uncommitted project work.
- `npm.cmd run test` was re-run successfully: 6 passing tests.
- `npm.cmd run build:lambda` was re-run successfully and produced `dist-lambda/index.js`.
- `npm.cmd run check` was re-run successfully: VNKT returned 48/48 recent reports and all three configured models returned 96 hourly values with temperature, dew point, and wind data.
- Vite now uses Rollup's WebAssembly replacement because local Application Control blocks Rollup's native Windows binary. `npm.cmd run dev` started successfully and the local dashboard returned HTTP 200; `npm.cmd run build` also passed.
- A git-ignored `.env.neon` now exists locally with the supplied Neon direct and pooled connection configuration. It includes the aliases consumed by the application (`DATABASE_URL`, `DATABASE_URL_DIRECT`, and `DATABASE_URL_READONLY`) plus `RAW_STORE=db` and the AWC endpoint. Credentials are intentionally not recorded in this context or any tracked file.
- Neon migrations and seed are verified against the configured database: both schema migrations applied and 1 station plus 3 models were seeded. Initial ingestion is also verified: 336 METAR records and 216 forecast records were inserted. AWS, Vercel, monitoring, and proof/recovery drills remain unverified until their account-specific operations are run. The local Neon file is not a deployment result.

See [../docs/implementation-progress.md](../docs/implementation-progress.md) for the roadmap table. It must be updated only with observed results.

## Code conventions

- Strict TypeScript ES modules; retain thin wrappers in `lambda/` and `scripts/`, with shared ingest logic in `lib/`.
- Use the database pool for its boundary: writer for ingestion, reader for the API, admin for migration/recovery tooling.
- Whitelist SQL identifiers and bind values. Keep request parameters clamped before queries.
- Save raw source wrappers before parsing whenever `RAW_STORE` is enabled; raw replay must remain safe to repeat.
- Add focused database-free tests for reusable logic when practical. Do not claim a provider or cloud verification that was not run.

## Current priorities

1. Verify dashboard/API reads and idempotency against the configured Neon database.
2. Provision and verify AWS Lambda/EventBridge/S3, Vercel environment variables, deployment, and monitoring with supplied authorized accounts.
3. Complete the database proof evidence and data-supported findings only after data has accumulated.
