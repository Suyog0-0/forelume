# Forelume repository rules

Binding rules for code and architecture. Hierarchy: `.ai-instructions` > `CLAUDE.md` > this file.

## Architecture preservation

- Runtime code is strict TypeScript with ES modules. Keep Vercel API handlers compatible with Vercel's TypeScript function discovery; no separate API build step.
- Keep core ingest logic in `lib/`; `lambda/` and `scripts/` wrappers stay thin.
- Save raw responses before parsing when `RAW_STORE` is enabled.
- Preserve forecast point-in-time semantics: `valid_utc > as_of_utc`; never score with later information.
- Keep ingestion idempotent: a source wrapper can be replayed safely.

## Database

- Use `getPool("writer" | "reader" | "admin")` for its intended boundary only.
- Whitelist database column names; bind values through PostgreSQL parameters.
- Clamp request parameters before queries; never interpolate unvalidated input into SQL.

## Environment and runtime

- Local launch commands load `.env` then `.env.neon` when present; never copy environment values into tracked files.
- `npm run dev` starts the API and Vite together — do not also run `npm run api`.
- Node.js ≥ 22.6 required (native type stripping, DHM WebSocket).

## Code quality

- No `any`, `@ts-ignore`, `@ts-expect-error`, or non-null assertions to suppress genuine errors. Handle nullable weather values explicitly; missing measurements are never zero.
- Add a focused test for reusable logic when practical; never delete or weaken tests to make them pass.
- Do not add dependencies without a clear, stated reason.

## Verification honesty

- Do not claim database, Neon, Vercel, GitHub Actions, alarm, or recovery success without running the account-specific operation.
- Never fabricate weather data, timestamps, scores, or deployment results.
- After application changes run `npm run typecheck`, `npm test`, and `npm run build` (smallest relevant subset is fine; report actual results).

## Documentation

- Durable architecture changes: update the matching `.ai/architecture/*.md` and `docs/decisions.md` in the same change.
- Update `.ai/ai-context.md` "Verified implementation state" only with confirmed, dated facts; correct or remove stale entries when discovered.
- Run `npm run context:validate` after editing context documents.
