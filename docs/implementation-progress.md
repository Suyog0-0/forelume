# Implementation progress

Last updated: 6 Dec 2026 (Asia/Kathmandu)

> **Note (18 Dec 2026):** this is a dated record. AWS (Lambda, EventBridge, S3) was later dropped from the plan; GitHub Actions is now the ingestion scheduler and its schedules are enabled. See `architecture.md` for the current deployment.

This record distinguishes committed code from account-specific actions. It does not mark a deployment or database exercise complete unless it was actually run.

| Roadmap part | Code/documentation state | Verified | Remaining manual work |
|---|---|---|---|
| 0. Tooling and setup | Complete repository setup: package manifest/lockfile, environment template, Vite entry, ignore rules, scripts. | Node 24.3.0 detected; dependencies installed. | Docker/PostgreSQL availability and account/sandbox checklist. |
| 1. Database | Migrations, seed, role template, migration runner, and git-ignored Neon environment file configured. | Neon migrations applied; 1 station and 3 models seeded; initial ingestion inserted 336 METAR and 216 forecast records. | Verify API reads, idempotency, and DQ output against the hosted database. |
| 2. Pipeline | Source adapters, retries, raw store, validation, idempotent loader, source check, CLI, replay/checksum utilities implemented. | `npm run check` passed: VNKT 48/48; all 3 models required fields. Unit tests passed. | Run local/Neon ingestion and inspect real rows/DQ output. |
| 3. AWS collection | Lambda wrapper and disabled GitHub fallback workflow implemented. | `npm run build:lambda` passed. | S3/IAM/Lambda/EventBridge setup, Lambda test events, and automated collection. |
| 4. API/dashboard | Read-only comparison reads Kathmandu Airport's METAR from DHM's live MFD feed and uses NOAA AWC's live VNKT METAR with the stored report as fallback. The comparison is presented as a responsive source table with report times, freshness, signed difference, and absolute gap. | Current localhost comparison returned HTTP 200 with DHM 13 °C and AWC 14 °C, both current and 30 minutes apart; signed gap −1.0 °C and absolute gap 1.0 °C. All six API routes returned HTTP 200 JSON and `/` returned HTTP 200 HTML. Strict typecheck, Vite production build, and `git diff --check` passed. Browser automation host was unavailable, so no screenshot review was possible. | Deploy the current local change before expecting it on Vercel. The scoreboard still has no scored rows. Remove/rename `.env.neon` to use the local database configured in `.env`. |
| 5. Vercel | Deployment requirements documented; server-side Neon variables are configured. | Previous Production deployment for commit `3fc21c0` was READY and its five API endpoints returned HTTP 200 JSON. The current local comparison changes have not been deployed. | Deploy the current source-comparison fix. Remove the temporary Automation Protection Bypass secret created by `vercel curl` after verification. |
| 6. Proof layer | Demo SQL, replay/checksum utilities, roles template, data dictionary/decisions docs present. | Unit tests cover helpers; no database evidence exists. | Run constraints, point-in-time, replay, tuning, roles, and restore drills; save real evidence. |
| 7. Monitoring | Health and disabled fallback workflows present. | Workflow not run. | Configure SNS/CloudWatch and GitHub `SITE_URL`; test alerts/health. |
| 8. Docs/demo | README, architecture, steps, context, dictionary, decisions, findings template, and portable `.ai/` context/memory automation written. | Context validation, memory creation/validation/index/search/summary/conflict checks, and documented-decision checks passed. | Add real finding, screenshot, evidence, rehearsal, and teardown record. |
| 9. TypeScript migration | Frontend, API handlers, database/data access, ingestion/adapters, scripts, tests, config, and context utilities migrated to `.ts`/`.tsx`; strict compiler settings include tests and reject JavaScript. | Typecheck, 10 tests, Vite build, Lambda bundle, memory/context checks, audit, and Vercel Production deployment passed. | No source migration work remains. Local database availability and current data freshness remain environment/operations tasks. |

## Verification log

| Command/check | Observed result |
|---|---|
| `npm.cmd run test` | 6 tests passed, 0 failed. |
| `npm.cmd run build` | Passed after configuring `@rollup/wasm-node`; Recharts produces a size warning only. |
| `npm.cmd run build:lambda` | Re-run successfully: esbuild generated `dist-lambda/index.js`. |
| `npm.cmd run check` with public network access | Re-run successfully: VNKT returned 48/48 reports (newest 14 minutes old); ECMWF IFS, NCEP GFS, and DWD ICON each returned 96 valid hourly values with all requested fields. |
| `node --env-file=.env.neon scripts/migrate.js` | Passed with Neon network access: migrations `001_init.sql` and `002_views.sql` applied. |
| `node --env-file=.env.neon scripts/seed.js` | Passed: 1 station and 3 models seeded. |
| `node --env-file=.env.neon scripts/run-ingest.js metar 168` | Passed: 336 METAR records inserted; raw wrapper stored in PostgreSQL. |
| `node --env-file=.env.neon scripts/run-ingest.js forecast` | Passed: 216 forecast records inserted; 72 existing records skipped; raw wrapper stored in PostgreSQL. |
| `npm run test`, `npm run build`, `npm run context:validate`, `git diff --check` | Passed: 6 tests, production Vite build, context validation, and whitespace validation. |
| TypeScript migration checks (4 Dec 2026) | `npm run typecheck`, `npm test` (10 tests), `npm run build`, `npm run build:lambda`, `npm run memory:validate`, `npm run context:validate`, `npm run context:decisions`, and `git diff --check` passed. Vite reports its existing large-client-chunk warning. |
| Report comparison feature (4 Dec 2026) | Added the `/api/report-comparison` handler, validated DHM's public page format, added typed source contracts and a responsive comparison panel below forecast analysis. | `npm run typecheck` and `npm run build` passed. After replacing the old local API process, the normal localhost page returned HTTP 200 and all six API paths returned HTTP 200 JSON. DHM currently returned no Kathmandu airport `T_1H` sample; AWC's stored report was older than two hours, so `difference_c` was null as designed. | Refresh the source data and wait for DHM airport temperatures to become available. Do not interpret the signed discrepancy as which source is wrong; the sources report different averaging windows. |
| Report comparison source and UI fix (6 Dec 2026) | Replaced the empty DHM surface page parser with DHM MFD's live Kathmandu Airport `METAR_CODED` feed. Added live NOAA AWC lookup with the latest stored record as fallback. Reworked the report panel into a readable source table and paired-difference summary, including a mobile stacked layout and explicit waiting states. | DHM adapter returned a valid airport report; AWC live adapter returned four VNKT reports. The final localhost `/api/report-comparison` returned HTTP 200 with DHM 13 °C, AWC 14 °C, reports 30 minutes apart, signed gap −1.0 °C, and absolute gap 1.0 °C. All six API routes returned HTTP 200 JSON and the page HTTP 200 HTML. Typecheck, production build, and diff check passed. The browser automation host was unavailable. | Deploy to Vercel to publish the updated handler and frontend. Confirm the function runtime supports the global WebSocket API. |
| Dependency audit (4 Dec 2026) | `npm audit` initially found one low-severity esbuild development-server advisory. Updated esbuild to 0.28.2; the repeated audit reported zero vulnerabilities, and typecheck, tests, both builds, and `git diff --check` passed again. |
| TypeScript runtime check (4 Dec 2026) | Initial `.env`-only calls returned 500 because its PostgreSQL target at `127.0.0.1:5433` is not running. A stale API process on port 5001 was also found and stopped. After updating dev/API env-file precedence, combined `npm run dev` served the page and all five endpoints returned HTTP 200 JSON; standalone `npm run api` health also returned HTTP 200. The underlying Neon queries return latest, compare (46 observed points, 3 models), scoreboard (0 rows), ops (2 runs), and health (`stale`). |
| GitHub/Vercel deployment (4 Dec 2026) | Commits `427d867`, `b96683d`, `cd379c3`, and `3fc21c0` pushed to `main`. Vercel deployed `3fc21c0` as Production `READY`; build logs show Vite and all API functions complete without the earlier Node typings diagnostics. Public `forelume.vercel.app` returned the expected page and 200 JSON for health/latest/compare/scoreboard/ops. |

## Important implementation decisions

- `v_scoreboard` uses a separate sample count for each scored variable rather than a single count that could include null-valued pairs.
- A unique DQ index plus `ON CONFLICT DO NOTHING` keeps an immutable raw-wrapper replay from duplicating quality logs without requiring writer `DELETE` permission.
- `insertMany` treats an empty batch as a no-op, preventing invalid empty `INSERT` SQL.
- The GitHub fallback cron uses valid five-field GitHub cron syntax and remains commented out until AWS fails.

## External blockers

The Neon connection configuration is available in the local git-ignored `.env.neon` file. Neon migration, seed, ingestion, and read queries are verified as recorded above. AWS, alarms, and real evidence capture remain unverified. The dev/API commands prefer `.env.neon` over `.env` for matching variables; remove/rename `.env.neon` to use local PostgreSQL. Credentials are deliberately excluded from this tracked progress record. The branch preview alias is SSO protected; deployment verification used the public project domain and Vercel CLI. The CLI created one automation bypass secret during the check; remove it in Vercel Project Settings → Deployment Protection. Docker and other account-specific operations are not represented as complete without observed results.
