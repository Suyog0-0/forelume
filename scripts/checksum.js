// Prints counts and checksums for a replay or restore comparison.
// Usage: node --env-file=.env.neon scripts/checksum.js 2026-12-01T00:00:00Z
import { getPool } from "../lib/db.js";

const since = process.argv[2];
if (!since) {
  console.error("Usage: node --env-file=.env scripts/checksum.js <since, e.g. 2026-12-01T00:00:00Z>");
  process.exit(1);
}
const pool = getPool("admin");
const obs = await pool.query(
  `SELECT count(*)::int AS n,
          md5(coalesce(string_agg(
            to_char(report_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '|' || station_id || '|' ||
            coalesce(temp_c::text, '') || '|' || coalesce(dewpoint_c::text, '') || '|' ||
            coalesce(wind_speed_kt::text, '') || '|' || raw_metar,
            ',' ORDER BY station_id, report_time), '')) AS checksum
   FROM observation WHERE report_time >= $1`,
  [since],
);
const forecast = await pool.query(
  `SELECT count(*)::int AS n,
          md5(coalesce(string_agg(
            station_id || '|' || model_id || '|' ||
            to_char(as_of_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '|' ||
            to_char(valid_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '|' ||
            coalesce(temp_c::text, '') || '|' || coalesce(dewpoint_c::text, '') || '|' || coalesce(wind_speed_kt::text, ''),
            ',' ORDER BY station_id, model_id, as_of_utc, valid_utc), '')) AS checksum
   FROM forecast WHERE as_of_utc >= $1`,
  [since],
);
console.log("observation:", obs.rows[0]);
console.log("forecast:   ", forecast.rows[0]);
await pool.end();
