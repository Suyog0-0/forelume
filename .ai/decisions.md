# Architectural decisions (ADR-style index)

The long-form rationale lives in `docs/decisions.md` (authoritative). This index gives agents a quick map of *why* things are the way they are. Do not restate these here; do not contradict them.

| Decision | Why | Where |
|---|---|---|
| As-of time is first-class (`valid_utc > as_of_utc` enforced) | A forecast only means something relative to what was known when it was obtained; prevents hindsight scoring | `docs/decisions.md`, `db/migrations/001_init.sql` |
| One ingest core in `lib/`, thin wrappers in `lambda/` + `scripts/` | Minimal moving parts; portable across Lambda / CLI / GitHub Actions | `lib/pipeline.ts` |
| Raw responses saved before parsing | Recovery source; replay after logic or DB failures | `lib/rawstore.ts` |
| Score against persistence baseline | A model that can't beat "no change" isn't demonstrably useful | `v_scoreboard` in `db/migrations/002_views.sql` |
| Respect the ~0.5 °C METAR measurement floor | Whole-degree inputs cannot imply sub-degree precision | `docs/decisions.md`, UI copy |
| PostgreSQL fallback raw store (`RAW_STORE=db`) | Works locally and in constrained environments without S3 | `lib/rawstore.ts` |
| Read-only API with reader/writer/admin pool split | Least privilege; API role is SELECT-only | `lib/db.ts`, `db/roles.sql` |
| Hash-based routing, lazy page chunks | Two experiences without a router dependency; fast first paint | `src/App.tsx` |
| Source colors: orange = airport observation, blue = Open-Meteo forecast | Consistent source identity across cards, charts, legends | `src/styles/tokens.css` (`--obs-color`, `--fc-color`) |
| Shared comparison builder (`src/simpleComparison.ts`) | Simple + Detailed pages share one comparison implementation; logic testable DB-free | `src/simpleComparison.ts`, `test/simple-comparison.test.ts` |
| Vercel-transpiled API functions, no Node type-library pin in tsconfig | Keeps Vercel's isolated TypeScript function build working (TS2688 fix) | `.ai/troubleshooting.md` |

## Adding a decision

When a durable technical decision is made: add the long-form entry to `docs/decisions.md`, then a one-row summary here. Update the matching `.ai/architecture/*.md` in the same change.
