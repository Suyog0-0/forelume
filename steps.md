# FORELUME build guide and implementation status

This is the repository’s status-aware execution guide. It follows the supplied build roadmap in order; detailed code now lives in the corresponding files rather than being repeated here. See [docs/implementation-progress.md](docs/implementation-progress.md) for the verified state at the end of the latest implementation session.

## Part 0 — Local tools, accounts, and project setup

1. Install Node.js 22.6+ (Node 22 LTS is the intended baseline for local TypeScript type stripping), Git, Docker Desktop, a PostgreSQL viewer, and `pg_dump`/`pg_restore`. The bundled Lambda output targets Node 20.
2. Create GitHub, Neon, Vercel, and AWS sandbox access. Confirm current plan limits and whether the work is permitted by upstream free-use terms.
3. Run `npm ci`, copy `.env.example` to `.env`, and start the local PostgreSQL container from the README.
4. Record AWS sandbox results in `docs/sandbox-check.md` before relying on EventBridge or Lambda.

**Done when:** `npm run dev` loads locally and the sandbox table contains actual results.

## Part 1 — Database and migrations

1. Start local PostgreSQL and use `npm run migrate` then `npm run seed`.
2. Check that `station` contains VNKT, `model` contains the configured models, and `schema_migration` contains both migrations.
3. Create Neon, copy pooled/direct URLs to a git-ignored `.env.neon`, then run the migration and seed TypeScript scripts with `node --experimental-strip-types --env-file=.env.neon scripts/migrate.ts` and `scripts/seed.ts`.

**Done when:** local and Neon schemas exist, are seeded, and display two applied migrations.

## Part 2 — Pipeline verification

1. Run `npm run check`; investigate any source/model failure before ingesting.
2. Run `npm run ingest -- metar 168` and `npm run ingest -- forecast` against local PostgreSQL.
3. Repeat the METAR command and confirm idempotent new/updated/unchanged counts. Inspect `ingest_run`, `dq_issue`, and raw wrappers.
4. Wait for forecasts to become observable, then inspect `v_scoreboard`.

**Done when:** source checks pass, the duplicate METAR run is safe, and DQ results are understood.

## Part 3 — AWS deployment and collection

1. Validate one ingest against Neon from the laptop.
2. Create a private, encrypted raw S3 bucket and a minimal Lambda role.
3. Build `lambda/ingest.ts` with `npm run build:lambda`, upload `lambda.zip`, use `index.handler`, set the documented environment variables, memory, timeout, and no VPC.
4. Run the `check`, seven-day METAR, forecast, and repeat-METAR Lambda test events.
5. Configure both EventBridge schedules. Only enable scheduled GitHub fallback if AWS scheduling or Lambda cannot run.

**Done when:** Neon receives an automated `ingest_run` every 30 minutes and backfill exists.

## Part 4 — API and dashboard

1. Run the local Express adapter and Vite in separate terminals.
2. Verify the live card, comparison controls, scoreboard samples/baseline, operations panel, and malformed compare parameters.

**Done when:** all UI/API checks work against live database data.

## Part 5 — Vercel deployment

1. Push only safe files; confirm `.env` is not staged.
2. Import the Vite project in Vercel and configure the read-only database URL.
3. Verify `/api/health`, `/api/latest`, and dashboard loading on the public URL.

**Done when:** the public dashboard is reachable and shows live data.

## Part 6 — Database proof layer

1. Run the point-in-time and constraint demonstration SQL, saving real screenshots.
2. Perform a checksum → deletion → raw replay → checksum drill and record results.
3. Run the local scratch-table tuning exercise, compare plans/timings, and clean up `fe_big`.
4. Create and test writer/API reader roles.
5. Perform a timed dump/restore to a second Neon project and compare checksums.

**Done when:** Must-item evidence lives under `docs/evidence/` and represents actual runs.

## Part 7 — Monitoring

1. Create and confirm SNS email notifications.
2. Configure Lambda error and invocation-freshness CloudWatch alarms; test and restore a deliberately wrong raw-bucket setting.
3. Set `SITE_URL` in GitHub, run the external health check, and retain its result.

**Done when:** one alert test and one healthy external check have completed.

## Part 8 — Findings, demo, and teardown

1. Write only data-supported findings with sample sizes in `docs/findings.md`.
2. Rehearse the eight-minute demo, warm Neon before it, and retain a video plan B.
3. If the project ends: disable schedules, delete Lambda/S3/alarms/logs, disable workflows, then remove hosted data/services only after the demo is no longer needed.

**Done when:** the demo has been rehearsed twice and evidence/findings accurately match the data.

## Never skip

Do not drop the 30-minute collection loop, as-of design, database constraints, raw replay, tuning example, scoreboard baseline, or health check. If time is constrained, defer presentation polish, optional docs, restore drill, least-privilege roles, and chart controls in that order.
