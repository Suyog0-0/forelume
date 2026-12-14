# Forelume current context

## Product

Forelume evaluates configured numerical weather-model forecasts against observed weather at Kathmandu's Tribhuvan International Airport (VNKT). A forecast-verification study, not a forecasting service. Scope: one airport, three upstream models, short collection period — no seasonal or regional claims.

Authorities: [../architecture.md](../architecture.md) (architecture), [../steps.md](../steps.md) (roadmap), [../docs/implementation-progress.md](../docs/implementation-progress.md) (verified progress table). Do not introduce competing architecture without updating those documents.

## Knowledge base

- Architecture: [architecture/frontend.md](architecture/frontend.md) (React/Vite app), [architecture/backend.md](architecture/backend.md) (API, pipeline, DB, deployment).
- Domain rules: [domain/weather.md](domain/weather.md).
- Binding rules: [rules.md](rules.md). Pitfalls: [troubleshooting.md](troubleshooting.md). Decision index: [decisions.md](decisions.md).
- Task loading: `npm run context:load -- frontend|api|database|pipeline|weather|testing|deployment|full`.

## Verified implementation state — 2026-12-15

- Strict TypeScript throughout (src, api, lib, scripts, tests). `npm run typecheck` passes with 0 errors; `npm test` passes (47 database-free tests); `npm run build` and `npm run build:lambda` pass; `npm run security:check` passes (72 files). Vite retains a non-fatal large-client-chunk warning (Recharts).
- Full UI/UX redesign of both pages landed: design-token system (`src/styles/tokens.css`, `src/styles/ui.css`), shared comparison design between Simple and Detailed pages, consistent source colors (orange `--obs-color` = airport observation, blue `--fc-color` = Open-Meteo forecast).
- React production error #62 (string passed to `style` prop) root-caused to a shared component and fixed; `StatusBadge` now passes `CSSProperties` objects. See [troubleshooting.md](troubleshooting.md).
- The `/api/report-comparison` route reads DHM's live MFD `METAR_CODED` report and fetches live NOAA AWC VNKT METAR (stored DB report as fallback), computing signed/absolute gaps only when both reports are ≤2 h old and ≤60 min apart.
- Neon migrations 001–003 and seed verified (1 station, 3 models); initial ingestion inserted 336 METAR and 216 forecast records. Sample staleness and empty scoreboard are data-availability facts, not defects.
- Local run behaviour: `npm run dev` starts Vite and the API together (do not also run `npm run api`); env loading is `.env` then `.env.neon` (overrides matching keys), then shell env.
- Not yet verified (require account access): AWS Lambda/EventBridge/S3 collection, CloudWatch alarms, proof/recovery drills, current-commit Vercel deployment.

## Code conventions

- Strict TypeScript ES modules; thin wrappers in `lambda/` and `scripts/`, shared logic in `lib/`.
- Node.js ≥ 22.6 (native type stripping + DHM WebSocket). Vercel runtime must meet this minimum.
- Database pools by boundary: writer = ingestion, reader = API, admin = migration/recovery.
- Whitelist SQL identifiers, bind values, clamp request parameters before queries.
- Raw source wrappers saved before parsing whenever `RAW_STORE` is enabled; replay stays safe to repeat.
- Focused database-free tests for reusable logic when practical. Never claim an un-run verification.

## Current priorities

1. Refresh observations/forecasts so health is fresh and the scoreboard accumulates scored pairs.
2. Provision and verify AWS Lambda/EventBridge/S3 and monitoring with authorized accounts.
3. Complete database proof evidence and data-supported findings only after data accumulates.
