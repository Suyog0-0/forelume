# FORELUME

## Forecasts, illuminated by reality.

FORELUME is a weather-forecast verification product for Kathmandu’s Tribhuvan International Airport (VNKT). It collects official airport observations and model forecast snapshots, preserves each source response for replay, and measures how close each model was to what actually happened.

The aim is deliberately practical: not to create another forecast, but to answer a better question—**which forecast is most useful at this airport, at this lead time, compared with simply assuming the weather will not change?**

> Current scope: one airport, three upstream models, and a short collection period. Results are a Kathmandu study, not seasonal or regional conclusions.

## What it does

- Collects VNKT METAR observations every 30 minutes and one forecast snapshot per configured model every three hours.
- Saves raw API responses before parsing, so rows can be replayed after a parsing or database failure.
- Validates source quirks, range limits, timestamps, and duplicate records before an idempotent PostgreSQL upsert.
- Keeps both **as-of** time (when a model was fetched) and **valid** time (when it predicts), preventing hindsight in scores.
- Scores temperature, dew point, and wind speed against airport observations and a persistence baseline.
- Provides a React dashboard, read-only API, pipeline-health panel, GitHub Actions ingestion and health check, and recovery/demo utilities.

## Architecture

```mermaid
flowchart LR
    GH1["GitHub Actions ingest<br/>METAR :10/:40, forecasts every 3 h"] --> FN["scripts/run-ingest.ts"]
    FN -->|fetch| AWC["NOAA Aviation Weather<br/>METAR API"]
    FN -->|fetch one model at a time| OM["Open-Meteo forecast API"]
    FN -->|raw wrapper first| RAW[("raw_payload table<br/>in Neon")]
    FN -->|validate + idempotent upsert| DB[("Neon PostgreSQL")]
    UI["React dashboard<br/>on Vercel"] --> API["Vercel API functions<br/>read-only"]
    API --> DB
    GH2["GitHub Actions<br/>hourly health check"] -.-> API
```

Deployment uses three services: GitHub Actions schedules and runs ingestion and the health check, Neon PostgreSQL stores the data and the raw payloads (`RAW_STORE=db`), and Vercel hosts the dashboard and API. The repository still contains an unused Lambda wrapper (`lambda/`) and an S3 raw-store mode; neither is part of the deployment. The data model and operational rules are in [architecture.md](architecture.md); status against the implementation roadmap is in [docs/implementation-progress.md](docs/implementation-progress.md).

### Data flow

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant I as Ingest runner
    participant W as Weather source
    participant R as Raw store
    participant P as PostgreSQL
    participant D as Dashboard API

    S->>I: metar or forecast mode
    I->>W: fetch source data
    I->>R: save wrapper JSON first
    I->>P: validate, log issues, and upsert
    I->>P: refresh scored-pair materialized view
    D->>P: read latest, comparison, score, and ops data
```

## Stack

| Layer | Technology | Responsibility |
|---|---|---|
| Dashboard | React, Vite, Recharts | Shows the latest METAR, chart, scoreboard, and operations panel in Nepal time. |
| API | Vercel serverless functions / local Express adapter | Serves read-only dashboard endpoints from PostgreSQL. |
| Ingest | Node.js ES modules (`scripts/run-ingest.ts`) | Fetches, validates, stores raw data, and loads database rows. |
| Scheduling | GitHub Actions (`ingest.yml`) | Runs METAR ingestion at `:10` and `:40` UTC with a 24-hour lookback, and forecasts every three hours. GitHub starts scheduled runs on a best-effort basis. |
| Raw source of truth | PostgreSQL `raw_payload` table | Preserves each pre-parse JSON wrapper for replay. |
| Database | PostgreSQL (Neon in deployment) | Enforces constraints, stores lineage, and calculates forecast errors. |
| Monitoring | GitHub Actions (`health.yml`) | Hourly check that `/api/health` reports fresh data. |

## Repository layout

```text
api/                    Vercel-compatible read-only API handlers
config/                 Station and model configuration
db/migrations/          Versioned PostgreSQL schema and scoring view
db/demo/                Point-in-time, constraint, and tuning exercises
docs/                   Architecture support, decisions, dictionary, progress
lambda/                 Lambda entry point (not used by the deployment)
lib/                    Database, ingestion, raw-store, source, and query logic
scripts/                Migrations, seed, ingest, replay, checksum, local API
src/                    React dashboard
test/                   Fast, database-free unit tests
.github/workflows/      Scheduled ingestion, health check, and security checks
```

## Data model and scoring

The primary database entities are:

- `station` and `model`: small, seeded dimensions.
- `ingest_run`: one row per source wrapper, including processing counts and final status.
- `observation`: METAR facts keyed by `(station_id, report_time)`.
- `forecast`: model snapshot values keyed by `(station_id, model_id, as_of_utc, valid_utc)`.
- `dq_issue`: bounded data-quality log linked to a run.
- `raw_payload`: PostgreSQL fallback raw store.
- `mv_forecast_error`: a materialized forecast/observation join with persistence errors.
- `v_scoreboard`: MAE, bias, baseline MAE, and variable-specific sample counts.

Error is **forecast − observation**. MAE is mean absolute error; bias is mean signed error. Scores are grouped into 00–06h, 06–12h, 12–24h, 24–48h, and 48–72h lead buckets. A forecast is scored only when an observation exists at the exact valid hour. The persistence baseline holds the latest observation available within two hours before the forecast’s as-of time constant.

Temperature, dew point, and wind speed are scored. Wind direction, visibility, and pressure are stored for context but not scored. Because METAR temperature reports are whole degrees, temperature error has an approximate 0.5°C measurement floor.

## Quick start

### Prerequisites

- Node.js 22.6+ for local TypeScript stripping (Node 22 LTS is the intended baseline)
- npm and Git
- Docker Desktop and PostgreSQL client tools for the local database path
- A Neon project for hosted data, and Vercel and GitHub accounts for deployment

### Install

```powershell
npm ci
Copy-Item .env.example .env
```

Start a local PostgreSQL 17 container once:

```powershell
docker run --name forelume-postgres -e POSTGRES_PASSWORD=localpass -e POSTGRES_DB=forelume -p 5432:5432 -d postgres:17
```

On later sessions, use `docker start forelume-postgres`.

Create the schema and seeded station/model rows:

```powershell
npm run migrate
npm run seed
```

### Verify sources and ingest locally

```powershell
npm run check
npm run ingest -- metar 168
npm run ingest -- forecast
```

The second METAR ingest should create no new observation rows unless the source corrected a METAR. A new forecast snapshot is expected to insert rows because it has a new as-of time.

### Run the dashboard

Run the combined local dashboard and API with one command:

```powershell
npm run dev
```

Vite prints the dashboard address and the API listens on `API_PORT` (5000 by default; this workstation uses 5001). Vite forwards `/api/*` to that API. `npm run api` starts only the API and is for running it separately; do not run it alongside `npm run dev`, because the combined command already starts the API.

The dev server and `npm run api` load `.env` first, then `.env.neon`; matching values in `.env.neon` take precedence. This lets local reads use the available Neon database when `.env` still points to an unstarted local PostgreSQL service. Both files are git-ignored. To use local PostgreSQL instead, remove or rename `.env.neon` and start the database configured in `.env`.

To use Neon rather than local PostgreSQL, create a git-ignored `.env.neon` from `.env.example`, set pooled and direct connection strings, then run:

```powershell
node --experimental-strip-types --env-file=.env.neon scripts/migrate.ts
node --experimental-strip-types --env-file=.env.neon scripts/seed.ts
npm run api
```

## Environment variables

| Variable | Required | Purpose |
|---|---:|---|
| `DATABASE_URL` | Yes for pipeline/API | Pooled PostgreSQL URL used by writers and by default readers. |
| `DATABASE_URL_DIRECT` | Yes for migration/recovery tools | Direct PostgreSQL URL; local development can reuse `DATABASE_URL`. |
| `DATABASE_URL_READONLY` | Recommended in deployment | Optional least-privilege URL used by API readers. |
| `API_PORT` | No | Local Express API port; defaults to `5000` and is set to `5001` locally to avoid macOS AirPlay port conflicts. |
| `RAW_STORE` | Yes | `db` (used locally and by GitHub Actions) or `none`. The code also accepts `s3`, which the deployment does not use. |
| `RAW_BUCKET` | Only when `RAW_STORE=s3` | Not used by the deployment. |
| `AWC_BASE` | No | Configurable NOAA AWC API base; defaults to `https://aviationweather.gov/api/data`. |

Never commit `.env`, `.env.neon`, database URLs, AWS credentials, or a `roles.sql` file with real passwords.

## HTTP API

All endpoints are read-only and are available locally through the Express adapter or in production as Vercel functions.

| Endpoint | Description |
|---|---|
| `GET /api/latest` | Latest valid observation, its age, and the next six forecast hours per model. |
| `GET /api/compare?variable=temp&lead=6&hours=48` | Observed series plus forecasts near a selected lead time. Valid variables: `temp`, `dew`, `wind`. |
| `GET /api/scoreboard?variable=temp` | MAE, bias, persistence MAE, and sample size by model/lead bucket. |
| `GET /api/ops` | Latest ingest runs, freshness, 24-hour completeness, rejects, and row counts. |
| `GET /api/health` | `{ status: "fresh" | "stale" }` for external monitoring. |

Invalid `variable`, `lead`, and `hours` parameters safely fall back to defaults instead of becoming SQL input.

## Deployment outline

1. Create a Neon database and apply migrations/seed using its direct and pooled connection URLs.
2. Import the repository into Vercel as a Vite project. Add `DATABASE_URL_READONLY` (or `DATABASE_URL` until least-privilege roles are created) and deploy.
3. Add the GitHub repository secrets (Settings → Secrets and variables → Actions): `DATABASE_URL` (Neon writer URL) for `ingest.yml`, and `SITE_URL` (the deployed `https://` base URL) for `health.yml`. The workflows stop with an error naming any missing secret.
4. Keep both workflows enabled. `ingest.yml` runs METAR ingestion at `:10` and `:40` UTC with a 24-hour lookback and forecasts at `:17` every three hours; `health.yml` runs hourly. Both can also be started manually (Actions → workflow → Run workflow). GitHub starts scheduled runs on a best-effort basis and may delay or skip them; the 24-hour METAR lookback recovers missed reports on the next run.

The dashboard and Vercel API use one origin, so no CORS configuration or public database access is required.

## Database proof and recovery tools

The repository includes the materials required by the database proof layer:

- `db/demo/01_as_of.sql`: demonstrates point-in-time forecast correctness.
- `db/demo/02_constraints.sql`: shows range, future-forecast, and foreign-key rejection.
- `db/demo/03_tuning_setup.sql`: creates a local-only scratch table for `EXPLAIN ANALYZE` indexing evidence.
- `scripts/replay.ts`: rebuilds rows from saved raw wrappers.
- `scripts/checksum.ts`: compares row counts and deterministic checksums before/after replay or restore.
- `db/roles.sql`: templates separate `ingest_writer` and `api_reader` roles. Replace placeholders locally; do not commit real passwords.

Run evidence exercises against your own database and record actual commands, timings, screenshots, and checksums under `docs/evidence/`. This repository does not pretend those account-specific drills have already run.

## Implementation status

The code foundation, dashboard, workflows, database schema, recovery tools, and project documentation are in the repository. Automated tests, production dashboard build, and live source verification have passed in this workspace. Rollup uses its WebAssembly replacement locally because Windows Application Control blocks its native binary. The current external-account work—local database migration/ingest, Neon, Vercel, GitHub Actions, alarms, and real evidence capture—is tracked precisely in [docs/implementation-progress.md](docs/implementation-progress.md).

## Attribution and limits

- Airport observations: [NOAA Aviation Weather Center](https://aviationweather.gov/).
- Forecast data: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) and its underlying forecast models.

Open-Meteo’s free-use terms and Vercel Hobby’s terms must be checked with the current provider documentation and confirmed with the project mentor before any company-associated use. Model identifiers can change; run `npm run check` before relying on a deployment.

## Weather comparison workspace

The dashboard now includes a comparison workspace for historical observations, forecast verification, and station-to-station overlays. It reads station inventory and timestamps from PostgreSQL rather than presenting a fixed list. Historical mode overlays the selected dates with the same dates one year earlier; location mode plots selected station observations together; forecast mode filters retained forecast snapshots by lead and joins observations at the exact valid timestamp. A missing actual value is left unscored.

Current data coverage is deliberately explicit: the checked-in station configuration seeds VNKT only, and the recurring ingestion pipeline collects AWC METARs plus Open-Meteo forecast snapshots for configured stations. This is a short-running operational archive, not a decades-long historical climate dataset. Nepalese city coverage, international city coverage, long-range observations (such as NOAA/NCEI or NASA POWER), ERA5 reanalysis, METAR history, TAF forecasts, visibility, and pressure forecast verification require separate source integrations and station onboarding. The UI reports only stations present in the database and does not synthesize missing records. All stored and queried timestamps are UTC; chart labels use Nepal local time to match the existing dashboard.
