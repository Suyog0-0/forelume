import type { QueryResultRow } from "pg";
import { getPool } from "./db.ts";
import type { CompareResponse, ForecastPoint, ForecastSeries, HealthResponse, IngestRun, LatestResponse, Observation, OpsResponse, ScoreRow, Variable, Station } from "../src/contracts";

const COLUMNS: Record<Variable, string> = { temp: "temp_c", dew: "dewpoint_c", wind: "wind_speed_kt" };
const minutesSince = (timestamp: Date | string): number => Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

async function findStation(icao: string): Promise<Station | null> {
  const result = await getPool("reader").query<Station & QueryResultRow>("SELECT station_id, icao, name, lat, lon, elev_m FROM station WHERE icao = $1", [icao]);
  return result.rows[0] ?? null;
}

export async function getLatest(icao: string): Promise<LatestResponse | null> {
  const station = await findStation(icao);
  if (!station) return null;
  const pool = getPool("reader");
  const observation = await pool.query<Observation & QueryResultRow>(`SELECT report_time, temp_c, dewpoint_c, wind_dir_deg, wind_variable, wind_speed_kt, visibility_m, visibility_capped, pressure_hpa, weather_text, flight_category, raw_metar FROM observation WHERE station_id = $1 AND report_time <= now() + interval '10 minutes' ORDER BY report_time DESC LIMIT 1`, [station.station_id]);
  const forecasts = await pool.query<ForecastPoint & QueryResultRow>(`SELECT DISTINCT ON (m.code, f.valid_utc) m.code, m.label, f.valid_utc, f.temp_c, f.as_of_utc FROM forecast f JOIN model m ON m.model_id = f.model_id WHERE f.station_id = $1 AND f.valid_utc > now() AND f.valid_utc <= now() + interval '6 hours' ORDER BY m.code, f.valid_utc, f.as_of_utc DESC`, [station.station_id]);
  const latest = observation.rows[0] ?? null;
  return { station, observation: latest, age_minutes: latest ? minutesSince(latest.report_time) : null, next_hours: forecasts.rows };
}

interface PointRow extends QueryResultRow { t: Date | string; value: number | null }
interface ModelPointRow extends PointRow { code: string; label: string }
export async function getCompare(icao: string, variable: Variable, lead: number, hours: number): Promise<CompareResponse | null> {
  const station = await findStation(icao); if (!station) return null;
  const column = COLUMNS[variable]; const pool = getPool("reader");
  const observed = await pool.query<PointRow>(`SELECT report_time AS t, ${column} AS value FROM observation WHERE station_id = $1 AND report_time >= now() - make_interval(hours => $2::int) AND report_time <= now() ORDER BY report_time`, [station.station_id, hours]);
  const forecasts = await pool.query<ModelPointRow>(`SELECT DISTINCT ON (m.code, f.valid_utc) m.code, m.label, f.valid_utc AS t, f.${column} AS value FROM forecast f JOIN model m ON m.model_id = f.model_id WHERE f.station_id = $1 AND f.valid_utc >= now() - make_interval(hours => $2::int) AND f.valid_utc <= now() AND f.lead_hours BETWEEN $3::int - 2 AND $3::int + 2 ORDER BY m.code, f.valid_utc, abs(f.lead_hours - $3::int), f.as_of_utc DESC`, [station.station_id, hours, lead]);
  const byModel = new Map<string, ForecastSeries>();
  for (const row of forecasts.rows) { const series = byModel.get(row.code) ?? { code: row.code, label: row.label, points: [] }; series.points.push({ t: new Date(row.t).toISOString(), value: row.value }); byModel.set(row.code, series); }
  return { variable, lead, hours, observed: observed.rows.map((row) => ({ t: new Date(row.t).toISOString(), value: row.value })), models: [...byModel.values()] };
}

export async function getScoreboard(variable: Variable): Promise<{ variable: Variable; rows: ScoreRow[] }> {
  const result = await getPool("reader").query<ScoreRow & QueryResultRow>(`SELECT model_code, model_label, lead_bucket, ${variable}_n AS n, ${variable}_mae AS mae, ${variable}_bias AS bias, ${variable}_mae_persistence AS mae_persistence FROM v_scoreboard ORDER BY lead_bucket, model_code`);
  return { variable, rows: result.rows };
}

export async function getOps(): Promise<OpsResponse> {
  const pool = getPool("reader");
  const [runs, obs24, latest, lastForecast, rejects, counts] = await Promise.all([
    pool.query<IngestRun & QueryResultRow>("SELECT DISTINCT ON (kind) kind, status, started_at, finished_at, rows_parsed, rows_inserted, rows_updated, rows_unchanged, rows_rejected FROM ingest_run ORDER BY kind, started_at DESC"),
    pool.query<{ n: number } & QueryResultRow>("SELECT count(*)::int AS n FROM observation WHERE report_time > now() - interval '24 hours' AND report_time <= now()"),
    pool.query<{ t: Date | null } & QueryResultRow>("SELECT max(report_time) AS t FROM observation WHERE report_time <= now() + interval '10 minutes'"),
    pool.query<{ t: Date | null } & QueryResultRow>("SELECT max(as_of_utc) AS t FROM forecast"),
    pool.query<{ rule: string; n: number } & QueryResultRow>("SELECT rule, count(*)::int AS n FROM dq_issue WHERE created_at > now() - interval '24 hours' GROUP BY rule ORDER BY n DESC"),
    pool.query<OpsResponse["counts"] & QueryResultRow>("SELECT (SELECT count(*) FROM observation)::int AS observations, (SELECT count(*) FROM forecast)::int AS forecasts, (SELECT count(*) FROM mv_forecast_error)::int AS scored_pairs"),
  ]);
  return { last_runs: runs.rows, observations_24h: obs24.rows[0]?.n ?? 0, expected_24h: 48, obs_age_minutes: latest.rows[0]?.t ? minutesSince(latest.rows[0].t) : null, forecast_age_minutes: lastForecast.rows[0]?.t ? minutesSince(lastForecast.rows[0].t) : null, rejects_24h: rejects.rows, counts: counts.rows[0] };
}

export async function getHealth(): Promise<HealthResponse> {
  const result = await getPool("reader").query<{ t: Date | null } & QueryResultRow>("SELECT max(report_time) AS t FROM observation WHERE report_time <= now() + interval '10 minutes'");
  const age = result.rows[0]?.t ? minutesSince(result.rows[0].t) : null;
  return { ok: true, status: age !== null && age <= 120 ? "fresh" : "stale", obs_age_minutes: age };
}
