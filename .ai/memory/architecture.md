# FORELUME architecture decisions

## Raw-first ingestion

Save the complete source wrapper before parsing. This permits replay after parser/database failures and makes the raw payload the source of truth. Deployed ingestion stores it in the PostgreSQL `raw_payload` table in Neon (`RAW_STORE=db`).

## Point-in-time scoring

Every forecast keeps `as_of_utc` and `valid_utc`; PostgreSQL enforces `valid_utc > as_of_utc`. Scores join only the observation at the forecast’s valid time. The persistence baseline is the newest observation in the two hours before as-of time.

## Thin wrappers, portable core

The CLI, run by GitHub Actions, calls shared `lib/` functions. Changing the scheduler should require changing only the wrapper/schedule, not rewriting data logic.

## Read/write separation

Pipeline code uses the writer pool. Dashboard API code uses a reader pool and can receive a distinct read-only URL. The role template reserves DELETE-free writer and SELECT-only API boundaries.

## UTC storage, Nepal display

All database values and schedule expressions stay in UTC. The React dashboard uses `Asia/Kathmandu` at display time only, avoiding mixed-zone storage errors.

## Hosted PostgreSQL connection boundaries

Neon uses a direct connection for migrations and administrative scripts and a pooled connection for the local API and deployed read API. The local `.env.neon` file may contain these account credentials, but credentials must never be copied into tracked context, examples, frontend variables, or deployment documentation. Vercel receives only the required server-side database variables through its environment settings.
