# CLAUDE.md — Forelume agent entry point

Forelume ("Forecasts, illuminated by reality") verifies numerical weather-model forecasts against observed METAR reports at Kathmandu's Tribhuvan International Airport (VNKT). It is a forecast-verification study, not a forecasting service. React/Vite dashboard + Vercel serverless read-only API + Neon PostgreSQL, ingesting from NOAA AWC and Open-Meteo via a raw-first TypeScript pipeline.

## Non-negotiable rules

- Strict TypeScript ES modules, Node.js >= 22.6. No `any`, `@ts-ignore`, or `@ts-expect-error` to silence real errors.
- Preserve the architecture: raw-first ingestion, point-in-time forecasts (`valid_utc > as_of_utc`), idempotent upserts, reader/writer/admin pool separation.
- Use `getPool("writer" | "reader" | "admin")` for its intended boundary only. Whitelist SQL identifiers; bind values as parameters.
- Storage and scheduling are UTC; the UI renders `Asia/Kathmandu` (NPT). Never fabricate weather data, timestamps, or scores.
- Do not claim database, Neon, Vercel, GitHub Actions, or alarm verification without running the account-specific operation.
- Never commit or push without explicit user authorization. Never put secrets in tracked files.

## Before touching code

1. Run `git status --short`; preserve pre-existing uncommitted work.
2. Load the right context for the task — `npm run context:load -- <task>` where task is `frontend`, `api`, `database`, `pipeline`, `weather`, `testing`, `deployment`, or `full`. Or read files directly:
   - **Frontend** (src/, React, charts, styling): `.ai/architecture/frontend.md` + `.ai/rules.md`
   - **API** (api/, serverless handlers): `.ai/architecture/backend.md` + `.ai/rules.md`
   - **Database** (db/, lib/db.ts, migrations): `.ai/architecture/backend.md`
   - **Pipeline / ingestion** (lib/, lambda/, scripts/): `.ai/architecture/backend.md` + `.ai/rules.md`
   - **Weather logic** (comparison, freshness, units): `.ai/domain/weather.md`
   - **Testing or validation**: `.ai/rules.md` + `.ai/troubleshooting.md`
3. The architectural authority is `architecture.md` (root) and the build roadmap is `steps.md`. Do not introduce competing architecture without updating those documents.

## Validation commands

| Command | Purpose |
|---|---|
| `npm run typecheck` | Strict TypeScript check (must pass) |
| `npm test` | Node test runner, database-free tests |
| `npm run build` | Vite production build |
| `npm run build:lambda` | Lambda bundle |
| `npm run security:check` | Security hygiene checks |
| `npm run context:validate` | AI documentation integrity |
| `npm run check` | Live upstream source check (no DB writes) |

Run the smallest relevant subset; report only observed results.

## Documentation maintenance

- After meaningful sessions: create a memory record (`npm run memory:create -- --session "..." --category "..."`), complete it, then run `npm run memory:validate` and `npm run context:index`.
- Durable architecture decisions go in `docs/decisions.md` and `.ai/memory/architecture.md`.
- When architecture changes, update the relevant `.ai/architecture/*.md` file in the same change.

## Known pitfalls

See `.ai/troubleshooting.md` — notably: `npm run dev` already starts the API (do not also run `npm run api`); `.env.neon` overrides `.env` locally; Vercel's function transpiler has no Node type-library pin.
