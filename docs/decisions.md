# Design decisions

## As-of time is first-class

A forecast is only meaningful relative to what was known when it was obtained. FORELUME stores both snapshot/as-of and valid timestamps and the database rejects a valid time at or before as-of. This makes “what did the model say then?” a queryable fact rather than a later reconstruction.

## One ingest core, thin wrappers

Source fetching, parsing, validation, raw persistence, and loading belong in `lib/`. The CLI (`scripts/run-ingest.ts`), run by GitHub Actions, is a small entry point. This keeps scheduling separate from data logic, so changing the scheduler does not change the pipeline. (An unused Lambda wrapper also exists in `lambda/`.)

## Raw data is saved before parsing

Raw responses are the recovery source. Saving a wrapper before parsing means a source response can be replayed after logic or database failures. The deployment stores wrappers in the PostgreSQL `raw_payload` table in Neon (`RAW_STORE=db`); the code's S3 mode is not used.

## Score against persistence, not only other models

A model that cannot beat “conditions stay the same” is not demonstrably useful. FORELUME therefore calculates baseline error from the latest observation available shortly before each forecast snapshot and shows it next to model MAE.

## Respect the measurement floor

METAR temperatures arrive as whole degrees, so a very small measured temperature error cannot imply high precision. The dashboard and findings documentation must state the approximate 0.5°C error floor and include sample sizes.
