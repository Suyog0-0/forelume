# Implementation progress

Last updated: 2 Dec 2026 (Asia/Kathmandu)

This record distinguishes committed code from account-specific actions. It does not mark a deployment or database exercise complete unless it was actually run.

| Roadmap part | Code/documentation state | Verified | Remaining manual work |
|---|---|---|---|
| 0. Tooling and setup | Complete repository setup: package manifest/lockfile, environment template, Vite entry, ignore rules, scripts. | Node 24.18.0 detected; dependencies installed. | Docker/PostgreSQL availability and account/sandbox checklist. |
| 1. Database | Migrations, seed, role template, and migration runner implemented. | Static review and Lambda/client build only; no database migration run. | Start local PostgreSQL; run/inspect local and Neon migrations. |
| 2. Pipeline | Source adapters, retries, raw store, validation, idempotent loader, source check, CLI, replay/checksum utilities implemented. | `npm run check` passed: VNKT 48/48; all 3 models required fields. Unit tests passed. | Run local/Neon ingestion and inspect real rows/DQ output. |
| 3. AWS collection | Lambda wrapper and disabled GitHub fallback workflow implemented. | `npm run build:lambda` passed. | S3/IAM/Lambda/EventBridge setup, Lambda test events, and automated collection. |
| 4. API/dashboard | API handlers, local adapter, React dashboard, responsive styles, empty/error/stale states implemented. Rollup is configured to use the WebAssembly package in this environment. | `npm.cmd run dev` started and served HTTP 200; `npm.cmd run build` passed. | Start API/database and exercise all endpoints and dashboard against data. |
| 5. Vercel | Deployment requirements documented. | Not run. | Configure secret and deploy publicly. |
| 6. Proof layer | Demo SQL, replay/checksum utilities, roles template, data dictionary/decisions docs present. | Unit tests cover helpers; no database evidence exists. | Run constraints, point-in-time, replay, tuning, roles, and restore drills; save real evidence. |
| 7. Monitoring | Health and disabled fallback workflows present. | Workflow not run. | Configure SNS/CloudWatch and GitHub `SITE_URL`; test alerts/health. |
| 8. Docs/demo | README, architecture, steps, context, dictionary, decisions, findings template, and portable `.ai/` context/memory automation written. | Context validation, memory creation/validation/index/search/summary/conflict checks, and documented-decision checks passed. | Add real finding, screenshot, evidence, rehearsal, and teardown record. |

## Verification log

| Command/check | Observed result |
|---|---|
| `npm.cmd run test` | 6 tests passed, 0 failed. |
| `npm.cmd run build` | Passed after configuring `@rollup/wasm-node`; Recharts produces a size warning only. |
| `npm.cmd run build:lambda` | Re-run successfully: esbuild generated `dist-lambda/index.js`. |
| `npm.cmd run check` with public network access | Re-run successfully: VNKT returned 48/48 reports (newest 14 minutes old); ECMWF IFS, NCEP GFS, and DWD ICON each returned 96 valid hourly values with all requested fields. |

## Important implementation decisions

- `v_scoreboard` uses a separate sample count for each scored variable rather than a single count that could include null-valued pairs.
- A unique DQ index plus `ON CONFLICT DO NOTHING` keeps an immutable raw-wrapper replay from duplicating quality logs without requiring writer `DELETE` permission.
- `insertMany` treats an empty batch as a no-op, preventing invalid empty `INSERT` SQL.
- The GitHub fallback cron uses valid five-field GitHub cron syntax and remains commented out until AWS fails.

## External blockers

No database URL, local PostgreSQL service, AWS sandbox session, Neon project, Vercel project, or GitHub repository secret was supplied in this workspace. No `.env` or `.env.neon` exists; Docker access failed at the local named pipe. Those operations are intentionally not attempted or represented as complete.
