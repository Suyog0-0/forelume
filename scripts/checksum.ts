import { getPool } from "../lib/db.ts";

const since = process.argv[2];
if (!since || Number.isNaN(Date.parse(since))) throw new Error("Usage: npm run checksum -- <valid ISO timestamp>");
const pool = getPool("admin");
try {
  const obs = await pool.query<{ n: number; checksum: string }>(`SELECT count(*)::int AS n, md5(coalesce(string_agg(to_char(report_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '|' || station_id || '|' || coalesce(temp_c::text, '') || '|' || coalesce(dewpoint_c::text, '') || '|' || coalesce(wind_speed_kt::text, '') || '|' || raw_metar, ',' ORDER BY station_id, report_time), '')) AS checksum FROM observation WHERE report_time >= $1`, [since]);
  const forecast = await pool.query<{ n: number; checksum: string }>(`SELECT count(*)::int AS n, md5(coalesce(string_agg(station_id || '|' || model_id || '|' || to_char(as_of_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '|' || to_char(valid_utc AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') || '|' || coalesce(temp_c::text, '') || '|' || coalesce(dewpoint_c::text, '') || '|' || coalesce(wind_speed_kt::text, ''), ',' ORDER BY station_id, model_id, as_of_utc, valid_utc), '')) AS checksum FROM forecast WHERE as_of_utc >= $1`, [since]);
  console.log("observation:", obs.rows[0]); console.log("forecast:   ", forecast.rows[0]);
} finally { await pool.end(); }
