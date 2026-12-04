# FORELUME repository rules

- Runtime code uses strict TypeScript with ES modules. Keep Vercel API handlers compatible with Vercel's TypeScript function discovery and avoid adding a separate API build step.
- Local launch commands load `.env` followed by `.env.neon` when present; do not copy environment values into tracked files. `npm run dev` starts the API and Vite together, so do not start a second API with `npm run api` at the same time.
- Keep core ingest logic in `lib/`; wrappers in `lambda/` and `scripts/` must stay thin.
- Save raw responses before parsing when `RAW_STORE` is enabled.
- Preserve forecast point-in-time semantics: `valid_utc` must be after `as_of_utc`; do not score with later information.
- Use `getPool("writer")`, `getPool("reader")`, or `getPool("admin")` for their intended database boundary.
- Whitelist database column names; bind values through PostgreSQL parameters.
- Keep code paths idempotent where a source wrapper can be replayed.
- Do not claim database, AWS, Neon, Vercel, alarm, or recovery success without running the account-specific operation.
- Add a focused test for reusable logic when practical. Run `npm run test` and a relevant build after application changes.
- Document durable architecture changes in `ai-context.md` and `.ai/memory/architecture.md`.
