# Backend, data, and deployment architecture

Vercel serverless API + Neon PostgreSQL + raw-first ingestion core. All storage/scheduling UTC.

## API handlers (`api/`, Vercel functions)

| Route | File | Contract |
|---|---|---|
| `/api/latest` | `latest.ts` | Latest valid VNKT observation, age, next six model hours |
| `/api/compare` | `compare.ts` | Observation line + forecasts around a lead time for temp/dew/wind |
| `/api/scoreboard` | `scoreboard.ts` | Variable-specific MAE, bias, persistence MAE, sample counts |
| `/api/report-comparison` | `report-comparison.ts` | DHM Nepal MFD METAR vs live NOAA AWC VNKT METAR (DB fallback); signed/absolute gap only when both reports ≤2 h old and ≤60 min apart |
| `/api/ops` | `ops.ts` | Last runs, freshness, completeness, DQ issues, row counts |
| `/api/health` | `health.ts` | `fresh` when an airport report is ≤120 min old; else `stale` |
| `/api/nepal-weather`, `/api/nepal-locations` | `nepal-weather.ts`, `nepal-locations.ts` | Open-Meteo forecast + station report for the dashboard |
| `/api/source-performance` | `source-performance.ts` | Source freshness and model-run verification analysis |

Shared plumbing: `api/_http.ts` (request/response types; the underscore keeps Vercel from deploying it as a function), `lib/security.ts` (headers, CORS, methods, rate limits) and `lib/http.ts`. Read-only; uses `DATABASE_URL_READONLY` when available and logs a `reader-pool` warning when it falls back to `DATABASE_URL`. Query params are whitelisted/clamped; column names are never interpolated from unvalidated input.

## Data access (`lib/`)

- `db.ts` — `getPool("writer" | "reader" | "admin")` boundary pools; every non-local connection uses `sslmode=verify-full`.
- `queries.ts`, `sql.ts` — whitelisted-identifier query builders.
- `params.ts` — request parameter clamping.
- `cache.ts` — in-process response cache, at most 25 entries per key family.
- `http.ts` — upstream host allow-list (SSRF guard), timeouts, 2 MB response limit.
- `security.ts` — API request guard; the rate limit is per IPv4 address or IPv6 /64, shared across instances only when Upstash is configured.
- `pipeline.ts` — fetch → save raw → parse → validate → idempotent upsert (single transaction) → refresh scoring view.
- `rawstore.ts` — `RAW_STORE=s3|db|none`; raw wrapper saved before parsing so replay is always possible.
- `sources/` — adapters for AWC METAR, Open-Meteo (one model per call), DHM MFD WebSocket feed.
- `check.ts` — source check without DB writes (`npm run check`).

## Database (`db/`)

- Migrations: `db/migrations/001_init.sql` (stations, models, observations, forecasts, ingest runs, DQ issues, raw payloads), `002_views.sql` (`mv_forecast_error`, `v_scoreboard`), `003_forecast_source_times.sql` (model run/availability metadata).
- `forecast.lead_hours` is a stored generated column. `mv_forecast_error` joins forecasts to the observation at the exact valid time with a lateral lookup for the most recent prior observation (≤2 h). `v_scoreboard` aggregates MAE/bias/persistence MAE per variable.
- CHECK constraints enforce ranges and `valid_utc > as_of_utc`. Natural-key upserts make reprocessing idempotent. Writer role is INSERT/UPDATE-only; API role SELECT-only (`db/roles.sql`).

## Ingestion runners

- GitHub Actions is the only scheduler. `.github/workflows/ingest.yml` runs `scripts/run-ingest.ts` with `RAW_STORE=db`: METAR at `:10`/`:40` UTC with a 24-hour lookback (scheduled runs can start hours late or be skipped), forecasts at `:17` every 3 h; manual runs take a `metar`/`forecast` input. `health.yml` runs hourly (started by cron-job.org; GitHub's own schedule is the fallback): it first calls `ingest.yml` (`workflow_call`) for METAR, then `/api/health`, even if the collection failed. Secrets: `DATABASE_URL`, `SITE_URL`.
- `scripts/run-ingest.ts` modes: `metar [hours]` (default 3, max 168 for a seven-day backfill), `forecast` (4-day response, retain ≤72 h ahead).
- `lambda/ingest.ts` and the S3 raw-store mode are unused code; no AWS resources are deployed.

## Deployment (Vercel)

- `vercel.json` — framework `vite`, build `npm run build`, output `dist/`; security headers incl. strict CSP for `/` and stricter CSP for `/api/*`.
- API functions are transpiled by Vercel's isolated TypeScript pipeline — no Node type-library pin in `tsconfig.json` (do not add one; see troubleshooting).
- Runtime: Node.js >= 22.6 required (type stripping + global WebSocket for DHM).
- Environment (names only; values in provider config, never in repo): `DATABASE_URL`, `DATABASE_URL_POOLED`, `DATABASE_URL_DIRECT`, `DATABASE_URL_READONLY`, `API_PORT`, `RAW_STORE` (`db` in deployment), `AWC_BASE`, `ALLOWED_ORIGINS`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SITE_URL` (GitHub health check). See `.env.example`.
