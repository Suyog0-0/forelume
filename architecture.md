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
  SCH1["EventBridge<br/>:10 and :40 UTC"] --> L["mvr-ingest Lambda"]
  SCH2["EventBridge<br/>every 3 hours"] --> L
  L --> IN
  IN --> RAW["S3 raw JSON<br/>or raw_payload table"]
  IN --> PG[("PostgreSQL / Neon")]
  WEB["React dashboard"] --> VF["Vercel read-only API"]
  VF --> PG
  VF --> DHM["DHM live aviation METAR feed"]
  VF --> AWC["AWC live METAR API"]
  GH["GitHub Actions\nfallback + health check"] -.-> IN
  GH -.-> PG
```

The ingest core is intentionally portable. Lambda, a command-line script, and GitHub Actions call the same functions; moving off an AWS sandbox is a wrapper change rather than a pipeline rewrite.

## Schedules and modes

| Scheduler | Expression | Event | Purpose |
|---|---|---|---|
| EventBridge `mvr-metar` | `cron(10,40 * * * ? *)` | `{"mode":"metar"}` | Captures reports after the expected `:00` and `:30` publication times. |
| EventBridge `mvr-forecast` | `cron(15 0/3 * * ? *)` | `{"mode":"forecast"}` | Captures each configured model every three hours. |
| GitHub Actions `ingest.yml` | `10,40 * * * *` | `metar 12` | METAR ingest with a 12-hour lookback, because GitHub can start scheduled runs hours late or skip them. |
| GitHub Actions `ingest.yml` | `17 */3 * * *` | `forecast` | Forecast ingest; the lookback argument does not apply. |

`mvr-ingest` runs with 256 MB, a two-minute timeout, and **no VPC** so it can reach public data sources and Neon. It supports:

- `metar` (default): fetch a deliberately overlapping window: three hours by default, 12 hours from the GitHub Actions workflow. Reports already stored are counted as unchanged, not duplicated.
- `forecast`: fetch a four-day response per model and retain only future values up to 72 hours ahead.
- `check`: test upstream sources only; no raw save or database write.
- `metar` with `hours: 168`: one-time seven-day backfill.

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

Set `RAW_STORE=s3` in AWS, `db` for a PostgreSQL fallback, or `none` only when a raw replay guarantee is not required. The raw source is saved before parsing or database processing. If the database is unavailable with S3 storage, data remains available for later replay.

## Validation and idempotency

| Condition | Behaviour |
|---|---|
| Missing/unparseable report time or raw METAR | Skip and record `dq_issue`. |
| Observation over 10 minutes in the future | Skip and log. |
| Temperature, dew point, or wind outside limits | Store null for that value and log. |
| Dew point more than 1°C over temperature | Null dew point and log. |
| Forecast valid time not after as-of or beyond 72h | Skip and count; do not create a quality issue. |
| Bad payload or one failed model/source | Log; run becomes `partial`. |
| Every fetch failed | Record `failed`; Lambda throws for alarm visibility. |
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
- CloudWatch should alarm on Lambda errors and two hours without an invocation.
- The GitHub Actions health check calls `/api/health` hourly, providing a monitor outside the AWS sandbox.
- `scripts/replay.ts` reloads saved raw wrappers; `scripts/checksum.ts` compares before/after counts and checksums.
- The database proof exercises use a local scratch table for `EXPLAIN ANALYZE`, separate writer/reader roles, and a tested `pg_dump`/`pg_restore` recovery drill.

## Security boundary

The Lambda role should have CloudWatch log permissions and only `s3:PutObject` under its own raw bucket prefix. Credentials belong in Lambda, Vercel, or GitHub secret settings—never the repository or logs. After the proof layer is applied, ingest uses an INSERT/UPDATE-only writer role and the deployed dashboard uses an API role with SELECT only.

## Known limits and external decisions

- Provider terms, model IDs, free-plan limits, and service availability must be checked at the time of deployment.
- The AWS sandbox might prevent outbound Lambda access or delete resources between sessions; test `{"mode":"check"}` immediately after deploy.
- Vercel Hobby cron is not the scheduler; EventBridge is primary and GitHub Actions is fallback.
- A short, single-airport dataset must display sample sizes and avoid seasonal/general claims.
