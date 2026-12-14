# Troubleshooting — known pitfalls and verified fixes

Only verified issues with root causes. Add an entry only after confirming the cause and fix in this repository.

## Environment

**`npm run api` fails to bind or double-starts the API.**
`npm run dev` already starts Vite and the API together. Run `npm run api` only when the API is needed on its own. Default port from `API_PORT` (5000 unless `.env` overrides).

**Local DB "connection refused" on 127.0.0.1:5433.**
`.env` points at a local Postgres that may not be running, but a git-ignored `.env.neon` overrides matching keys with the Neon URL. Rename/remove `.env.neon` to target the local DB; keep it to use Neon. Never commit either file.

## TypeScript / build

**Vercel function build fails with missing Node type diagnostics (e.g. TS2688).**
`tsconfig.json` deliberately omits an explicit Node type-library pin and includes tests so Vercel's isolated function transpiler can build handlers. Do not add a `types` pin or split the config without re-verifying a Vercel deployment.

**React error #62 (minified) in production.**
A `style` prop received a string instead of an object. Verified fix: shared components must pass `CSSProperties` objects (see `src/components/ui/StatusBadge.tsx` `toneStyles`). Search for string-valued dynamic styles when it reappears: `rg 'style=\{?["\`]' src/`.

**Large chunk warning from Vite.**
Recharts produces a non-fatal large-client-chunk warning; pages/charts are code-split via lazy imports. Acceptable — do not add bundler workarounds for it.

## Pipeline / data

**Re-ingested METAR shows "unchanged" instead of new rows.**
Observation records update only when raw METAR text changes — this is intended idempotency, not a bug. Verify with `npm run checksum -- <ISO timestamp>` before/after a replay.

**Scoreboard empty despite ingested data.**
Scored pairs require a forecast whose `valid_utc` matches an observation time exactly (`mv_forecast_error`). Freshly ingested forecasts cannot score until their valid time passes and an observation exists. With a short dataset the scoreboard is legitimately empty.

**DHM source unavailable.**
The DHM MFD feed uses the Node global WebSocket (Node ≥ 22.6 required). `/api/report-comparison` falls back to the stored DB report for the NOAA side only; the comparison is intentionally withheld when pairing rules (≤2 h old, ≤60 min apart) fail.

## Memory / context automation

**`npm run memory:*` scripts fail.**
They run on native type stripping (`node --experimental-strip-types`) — Node ≥ 22.6 required. Memory filenames must match `memory-YYYY-MM-DD-HH-mm-ss.md` in UTC; `npm run memory:validate` reports naming/metadata errors.

## Vercel deployment protection

A `vercel curl` run previously created a "Protection Bypass for Automation" project secret. Deployment protection remains enabled; remove the bypass in Vercel Project Settings → Deployment Protection after protected verification.
