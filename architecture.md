# FORELUME architecture

Status: implementation specification and current-code reference.  
Scope: a Kathmandu (VNKT) weather forecast-verification study, not a forecasting system.

## Purpose

FORELUME repeatedly captures what three numerical weather models predicted and what Kathmandu airport subsequently reported in its official METAR. It then evaluates each forecast by lead time against both reality and a no-change (persistence) baseline.

### Goals

1. Ingest official METAR observations every 30 minutes and model forecasts every three hours.
2. Store forecast **as-of** time and **valid** time so scoring is point-in-time correct.
3. Preserve raw source payloads before parsing, enabling replay.
4. Provide a live dashboard and read-only API for current data, comparison, scorecards, and operations.
5. Demonstrate database constraints, idempotency, lineage, tuning, recovery, and least privilege.

### Intentional non-goals

- Training or serving a new weather forecast model.
- Making seasonal or regional claims from one airport and a short collection period.
- Supporting airports other than VNKT until they are independently checked.
- Commercial use without confirming upstream and hosting terms.

## System design

```mermaid
flowchart LR
  METAR["NOAA Aviation Weather<br/>METAR API"] --> IN["Ingest core<br/>plain Node functions"]
  OM["Open-Meteo<br/>one model per call"] --> IN
  SCH["GitHub Actions ingest.yml<br/>METAR :10/:40, forecasts :17 every 3 h"] --> CLI["scripts/run-ingest.ts"]
  CLI --> IN
  IN --> RAW["raw_payload table<br/>in Neon"]
  IN --> PG[("PostgreSQL / Neon")]
  WEB["React dashboard"] --> VF["Vercel read-only API"]
  VF --> PG
  VF --> DHM["DHM live aviation METAR feed"]
  VF --> AWC["AWC live METAR API"]
  GH["GitHub Actions health.yml<br/>hourly"] -.-> VF
```

Deployment uses GitHub Actions for scheduled and manual ingestion and the health check, Neon PostgreSQL for the data and raw payloads, and Vercel for the dashboard and read-only API. The ingest core in `lib/` is plain Node functions, so `scripts/run-ingest.ts` (the entry point GitHub Actions uses) is a thin caller. The repository also contains an unused Lambda wrapper (`lambda/ingest.ts`) and an S3 raw-store mode; neither is deployed.

## Schedules and modes

| Scheduler | Expression | Event | Purpose |
|---|---|---|---|
| GitHub Actions `ingest.yml` | `10,40 * * * *` | `metar 24` | Captures reports after the expected `:00` and `:30` publication times, with a 24-hour lookback. |
| GitHub Actions `ingest.yml` | `17 */3 * * *` | `forecast` | Captures each configured model every three hours; the lookback argument does not apply. |
| GitHub Actions `health.yml` | `23 * * * *`, and hourly by cron-job.org | `metar 24`, then — | First collects airport reports through `ingest.yml`, then calls `/api/health` and fails unless it reports `fresh`. |

GitHub starts scheduled runs on a best-effort basis: runs can start late or be skipped under load. The 24-hour METAR lookback lets the next run recover reports missed during a gap of up to a day. GitHub starts `ingest.yml` only every two to four hours in practice, too seldom for the 120-minute limit, so the hourly health check brings its own collection; if that fails, the check still runs and reports what it finds. Both workflows can also be started manually; `ingest.yml` takes a `metar` or `forecast` mode input.

`scripts/run-ingest.ts` modes:

- `metar [hours]` (default 3 hours; the workflow passes 24): fetch a deliberately overlapping window. Reports already stored are counted as unchanged, not duplicated.
- `forecast`: fetch a four-day response per model and retain only future values up to 72 hours ahead.
- `metar 168`: one-time seven-day backfill, the most the AWC API window allows.
- Upstream checks without any write: `npm run check`.

## Source handling

### Observations

The Aviation Weather Center response is keyed by `reportTime`, not `receiptTime`, because receipt can precede report by one or two minutes. `rawOb` is required for an observation to be stored. A custom User-Agent is sent, requests retry transient 429/5xx/network failures up to three times, and the endpoint base is configurable through `AWC_BASE`.

The dashboard's read-only source-comparison endpoint subscribes to DHM's public MFD aviation feed and reads the `METAR_CODED` report for Kathmandu Airport. It parses the METAR temperature group from that report. NOAA's latest VNKT METAR is fetched from the live Aviation Weather Center API, with the latest stored database report as a fallback if the live request fails. Neither source is ingested into or scored against the forecast tables by this comparison route. A signed and absolute difference is returned only when both reports are no older than two hours and their timestamps differ by no more than 60 minutes. Both values are airport METAR reports; a difference measures report disagreement and cannot establish which source is wrong. The UI shows each source's value, timestamp, freshness, and a clear waiting state when a pair is not eligible.

The DHM source uses the Node.js global `WebSocket`; the package therefore declares Node.js 22.6 or newer for local scripts and serverless functions.

Specific normalization rules:

| Source value | Stored representation |
|---|---|
| `wdir: "VRB"` | `wind_variable = true`, null direction |
| zero direction and zero speed | null direction (calm) |
| numeric visibility in statute miles | metres, rounded to the nearest 100 m |
| visibility such as `"6+"` | `10000` m and `visibility_capped = true` |
| `altim` in hPa | `pressure_hpa`; context only, never scored |

### Forecasts

Open-Meteo is called once per model with hourly temperature, dew point, and wind speed in knots, a UTC/GMT response, and four forecast days. The code accepts both plain hourly keys and model-suffixed keys. Model codes are configuration, not constants in pipeline logic; `npm run check` should be run whenever sources may have changed.

## Raw-first pipeline

```mermaid
flowchart TD
  F[Fetch results] --> R[Save JSON wrapper]
  R --> P[Parse records]
  P --> V[Validate and normalize]
  V --> U[Upsert rows and DQ issues in one transaction]
  U --> M[Refresh materialized scoring view]
```

Raw object keys follow:

```text
raw/metar/{yyyy}/{mm}/{dd}/{HH}/{run_id}.json
raw/forecast/{yyyy}/{mm}/{dd}/{HH}/{run_id}.json
```

The deployment uses `RAW_STORE=db`, which saves each wrapper to the `raw_payload` table in Neon; `none` is only for cases where a raw replay guarantee is not required. The raw source is saved before parsing or database processing. Each run stores its own wrapper (the key includes the run ID), so overlapping METAR windows store repeated raw reports even though normalized observations are not duplicated.

## Validation and idempotency

| Condition | Behaviour |
|---|---|
| Missing/unparseable report time or raw METAR | Skip and record `dq_issue`. |
| Observation over 10 minutes in the future | Skip and log. |
| Temperature, dew point, or wind outside limits | Store null for that value and log. |
| Dew point more than 1°C over temperature | Null dew point and log. |
| Forecast valid time not after as-of or beyond 72h | Skip and count; do not create a quality issue. |
| Bad payload or one failed model/source | Log; run becomes `partial`. |
| Every fetch failed | Record `failed`; the CLI exits non-zero so the GitHub Actions run fails. |
| Duplicate row in one file | Keep the final record. |

Database `CHECK` constraints repeat numerical range rules and enforce `valid_utc > as_of_utc`. Natural-key upserts make source reprocessing safe. Observation records update only when raw METAR text changes, which permits a METAR correction but otherwise reports an unchanged count. A unique DQ index prevents an exact raw-wrapper replay from duplicating quality logs without giving the writer role `DELETE` permission.

## Data model

```mermaid
erDiagram
  STATION ||--o{ OBSERVATION : reports
  STATION ||--o{ FORECAST : receives
  MODEL ||--o{ FORECAST : produces
  INGEST_RUN ||--o{ OBSERVATION : loaded_by
  INGEST_RUN ||--o{ FORECAST : loaded_by
  INGEST_RUN ||--o{ DQ_ISSUE : records
  STATION { int station_id PK }
  MODEL { int model_id PK }
  INGEST_RUN { uuid run_id PK }
  OBSERVATION { timestamptz report_time PK }
  FORECAST { timestamptz as_of_utc PK
             timestamptz valid_utc PK
             int lead_hours }
  DQ_ISSUE { bigint id PK }
  RAW_PAYLOAD { text key PK }
```

`forecast.lead_hours` is a stored generated column. `mv_forecast_error` joins forecasts to an observation at the exact valid time, and uses a lateral lookup for the most recent observation in the two hours before `as_of_utc`. `v_scoreboard` aggregates MAE, bias, persistence MAE, and a separate non-null pair count for each scored variable.

## Read API and dashboard

| Route | Consumer | Contract |
|---|---|---|
| `/api/latest` | Live card | Latest valid VNKT observation, age, and next six model hours. |
| `/api/compare` | Chart | Observation line and forecasts around a lead time for `temp`, `dew`, or `wind`. |
| `/api/scoreboard` | Scoreboard | Variable-specific MAE, bias, baseline MAE, and sample count. |
| `/api/report-comparison` | Source comparison | DHM Kathmandu airport METAR temperature versus live NOAA AWC VNKT METAR (latest database value as fallback); returns freshness, timestamps, signed difference, and absolute gap only for an eligible pair. |
| `/api/ops` | Operations panel | Last run per kind, freshness, completeness, DQ issues, and row counts. |
| `/api/health` | External monitor | `fresh` when an airport report is 120 minutes old or newer; otherwise `stale`. |

The API is read-only and uses `DATABASE_URL_READONLY` when available. Query parameters are whitelisted/clamped before use; data column names are never interpolated from unvalidated input. UI times render in `Asia/Kathmandu`; storage and scheduling remain UTC.

## Reliability, monitoring, and recovery

- A transient network failure gets three attempts with incremental backoff.
- A later overlapping METAR run can fill a source gap.
- The Ops API exposes data age, run status, rejects, completeness, and row counts.
- A failed ingest run fails its GitHub Actions job, and GitHub notifies the user who last changed the workflow's schedule.
- The GitHub Actions health check calls `/api/health` hourly and fails when the latest airport report is more than 120 minutes old.
- `scripts/replay.ts` reloads saved raw wrappers; `scripts/checksum.ts` compares before/after counts and checksums.
- The database proof exercises use a local scratch table for `EXPLAIN ANALYZE`, separate writer/reader roles, and a tested `pg_dump`/`pg_restore` recovery drill.

## Security boundary

Credentials belong in Vercel environment variables or GitHub Actions repository secrets, never in the repository or logs. After the proof layer is applied, ingest uses an INSERT/UPDATE-only writer role and the deployed dashboard uses an API role with SELECT only.

## Known limits and external decisions

- Provider terms, model IDs, free-plan limits, and service availability must be checked at the time of deployment.
- GitHub Actions is the scheduler. Its scheduled runs are best-effort and can be delayed or skipped; gaps longer than the 24-hour lookback need a manual `metar 168` backfill within seven days.
- Vercel Hobby cron is not the scheduler.
- A short, single-airport dataset must display sample sizes and avoid seasonal/general claims.
