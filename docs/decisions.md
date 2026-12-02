# Design decisions

## As-of time is first-class

A forecast is only meaningful relative to what was known when it was obtained. FORELUME stores both snapshot/as-of and valid timestamps and the database rejects a valid time at or before as-of. This makes “what did the model say then?” a queryable fact rather than a later reconstruction.

## One ingest core, thin wrappers

Source fetching, parsing, validation, raw persistence, and loading belong in `lib/`. Lambda, CLI, and GitHub Actions are small entry points. This minimizes moving parts for the AWS sandbox and preserves a working fallback if one platform becomes unavailable.

## Raw data is saved before parsing

Raw responses are the recovery source. Saving a wrapper before parsing means a source response can be replayed after logic or database failures. S3 is the primary deployment store; the PostgreSQL fallback is useful for local work and constrained environments.

## Score against persistence, not only other models

A model that cannot beat “conditions stay the same” is not demonstrably useful. FORELUME therefore calculates baseline error from the latest observation available shortly before each forecast snapshot and shows it next to model MAE.

## Respect the measurement floor

METAR temperatures arrive as whole degrees, so a very small measured temperature error cannot imply high precision. The dashboard and findings documentation must state the approximate 0.5°C error floor and include sample sizes.
