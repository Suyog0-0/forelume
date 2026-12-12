# FORELUME Specification

This is a concise companion to the authoritative [architecture](../architecture.md) and [build guide](../steps.md), not a replacement for either.

## Required behavior

1. Capture VNKT METAR observations every 30 minutes and forecast snapshots for the configured models every three hours.
2. Save raw source responses before parsing; use S3 in deployment and PostgreSQL raw storage as the local/fallback option.
3. Validate known source quirks and ranges, preserve run lineage, and make raw-wrapper replay idempotent.
4. Store forecast `as_of_utc` and `valid_utc`, reject invalid forecast times, and score only against exact observed valid times.
5. Show temperature, dew point, and wind accuracy by lead time with MAE, bias, persistence baseline, and sample sizes.
6. Provide read-only latest, comparison, scoreboard, operations, and health endpoints plus a responsive dashboard.
7. Support demonstrable constraints, raw replay, checksums, query tuning, least-privilege roles, and recovery drills.
8. Show the latest DHM Nepal MFD and NOAA AWC Kathmandu airport METAR temperature reports in a readable, responsive table. Calculate signed and absolute differences only when both reports are no older than two hours and timestamps are within 60 minutes. Label the result as report disagreement; do not claim it proves which source is wrong.

## Constraints

- UTC is the storage and scheduler timezone; `Asia/Kathmandu` is for presentation only.
- No secrets, account URLs, raw private payloads, or real role passwords are version controlled.
- A single-airport, short-period study must not make seasonal, regional, or commercial claims.
- External-provider, database, cloud, and deployment work is complete only after it is executed and recorded as such.
