# Weather domain knowledge

Domain rules implemented in Forelume. Verify against source before relying on specifics: `src/simpleComparison.ts`, `src/weatherTruth.ts`, `src/weather.ts`, `lib/sources/`.

## Sources

| Source | Role | Notes |
|---|---|---|
| NOAA Aviation Weather Center (AWC) | Official VNKT METAR observations | Keyed by `reportTime` not `receiptTime`; `rawOb` required to store; custom User-Agent; retries transient 429/5xx up to 3× |
| Open-Meteo | Numerical forecasts (ECMWF IFS, GFS, ICON config-driven) | One model per call; hourly temp/dew/wind in knots; accepts plain and model-suffixed keys |
| DHM Nepal (MFD aviation feed) | Independent Nepali METAR for cross-check | Node global WebSocket; only used by `/api/report-comparison`, never ingested/scored |
| PostgreSQL archive | Stored observations + forecast snapshots | Fallback when live fetches fail |

## Normalisation rules (AWC METAR)

| Source value | Stored as |
|---|---|
| `wdir: "VRB"` | `wind_variable = true`, null direction |
| zero direction + zero speed | null direction (calm) |
| numeric visibility (SM) | metres, rounded to nearest 100 m |
| visibility `6+` | `10000` m + `visibility_capped = true` |
| `altim` hPa | `pressure_hpa` (context only, never scored) |

## Freshness semantics

- `classifyReportFreshness` (src/simpleComparison.ts): ≤45 min "Recent", ≤90 "Getting old", ≤180 "Outdated", else "Very outdated".
- Dashboard staleness thresholds: 90 min stale callout (comparison), 120 min for `/api/health` fresh/stale.
- Report age measured from **report time**; AWC source age from **receipt time**. These are different clocks — never conflate them.
- Open-Meteo blended feed omits a model-run timestamp; model metadata exists only where the DB stores it (migration 003).

## Comparison / scoring logic

- `buildSimpleComparison(weather, nowMs)` builds a unified ±24 h series keyed by exact timestamp (forecast at :00 NPT, METAR at :15/:45 NPT — both kept, never merged). Aligned current diff: forecast within ±30 min of latest obs. 24 h agreement: each past forecast matched to nearest unused obs within ±20 min; means reported only from ≥3 matched pairs, within-2 °C percentage from ≥6.
- `pickNewestObservation` / `resolveCanonicalHeroReading` (weatherTruth.ts): hero temperature follows the newest valid airport report; falls back to forecast current cleanly.
- Verification (`mv_forecast_error`, `v_scoreboard`): score by lead time against the observation at the exact valid time and against persistence (most recent observation in the 2 h before `as_of_utc`). Never score with later information.
- Both DHM and AWC values are airport METARs: a difference measures **report disagreement** and cannot establish which source is wrong. Withhold comparisons when sources are missing, stale (>2 h), or >60 min apart.

## Timezones and units

- Storage/scheduling UTC; UI renders `Asia/Kathmandu` (NPT, UTC+5:45) — `formatNpt`/`formatNptDetailed` in `src/time.ts`.
- `parseNptIso` treats naive timestamps as `+05:45` (Open-Meteo returns naive NPT strings).
- Units: UI wind km/h (converted from kt ×1.852 for METAR obs; Open-Meteo wind fetched in knots for the archive); visibility metres (SM ×1609 → nearest 100 m); temps °C throughout. `temp-bar` ranges and chart units come from data, never invented.

## Data integrity invariants

- Never present missing/incomplete archive data as complete; show explicit unavailable/delayed states.
- Do not declare a model the winner without sufficient sample size (UI gates at n<5).
- No mock/fabricated weather data anywhere in the UI or tests.
