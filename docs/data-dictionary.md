# Data dictionary

All timestamps are `timestamptz` and are stored in UTC. Units below describe the stored value, not necessarily the upstream presentation.

## `station`

| Column | Meaning / unit |
|---|---|
| `station_id` | Internal numeric primary key. |
| `icao` | Four-character ICAO airport code. |
| `name` | Human-readable airport name. |
| `lat`, `lon` | WGS84 decimal degrees. |
| `elev_m` | Airport elevation in metres. |

## `model`

| Column | Meaning / unit |
|---|---|
| `model_id` | Internal numeric primary key. |
| `code` | Configured upstream model identifier. |
| `label` | Display label. |

## `ingest_run`

| Column | Meaning / unit |
|---|---|
| `run_id` | UUID that joins all rows from one source wrapper. |
| `kind` | `metar` or `forecast`. |
| `started_at`, `finished_at` | Run timestamps. |
| `status` | `running`, `ok`, `partial`, or `failed`. |
| `rows_parsed`, `rows_inserted`, `rows_updated`, `rows_unchanged`, `rows_rejected` | Processing counters. |
| `raw_ref` | `s3:` or `db:` reference to the saved wrapper. |

## `observation`

| Column | Meaning / unit |
|---|---|
| `station_id`, `report_time` | Natural primary key: airport and official report timestamp. |
| `temp_c`, `dewpoint_c` | Air/dew-point temperature in °C. |
| `wind_dir_deg`, `wind_variable`, `wind_speed_kt` | Wind direction in degrees, variable-direction flag, and speed in knots. |
| `visibility_m`, `visibility_capped` | Visibility in metres and whether a capped maximum was reported. |
| `pressure_hpa` | Altimeter pressure in hPa; context only. |
| `weather_text`, `flight_category` | Source weather and flight-category strings. |
| `raw_metar` | Required original METAR text. |
| `receipt_time` | Source receipt timestamp for lineage. |
| `run_id`, `inserted_at` | Loading lineage and database insert time. |

## `forecast`

| Column | Meaning / unit |
|---|---|
| `station_id`, `model_id` | Airport/model references. |
| `as_of_utc` | When FORELUME fetched this forecast snapshot. |
| `valid_utc` | UTC hour the forecast describes. |
| `lead_hours` | Stored generated lead from valid minus as-of time. |
| `temp_c`, `dewpoint_c`, `wind_speed_kt` | Forecast values in °C / °C / knots. |
| `run_id`, `inserted_at` | Loading lineage and insert time. |

## Supporting and derived relations

| Relation | Meaning |
|---|---|
| `dq_issue` | Data-quality rule, optional detail, source run, and creation time. |
| `raw_payload` | Fallback raw-store key, JSON body, and save time. |
| `mv_forecast_error` | Materialized exact-time forecast/observation pairs with model and persistence errors. |
| `v_scoreboard` | Per-model/lead-bucket MAE, bias, persistence MAE, and non-null variable pair count. |
