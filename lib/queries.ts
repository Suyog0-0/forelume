import type { QueryResultRow } from "pg";
import { getPool } from "./db.ts";
import { logApiFailure } from "./diagnostics.ts";
import type { CompareResponse, ForecastPoint, ForecastSeries, HealthResponse, IngestRun, LatestResponse, Observation, OpsResponse, ScoreRow, Variable, Station } from "../src/contracts";

const COLUMNS: Record<Variable, string> = { temp: "temp_c", dew: "dewpoint_c", wind: "wind_speed_kt" };
export async function getWeatherAnalysis(input: { mode: "history" | "forecast" | "locations"; variable: Variable; icaos: string[]; from: string; to: string; lead: number }) {
  const column = COLUMNS[input.variable];
  const start = new Date(input.from); const end = new Date(input.to);
  if (input.icaos.length === 0 || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start || end.getTime() - start.getTime() > 366 * 86400000) return { mode: input.mode, variable: input.variable, stations: [], series: [], message: "Choose a valid period of up to one year." };
  const pool = getPool("reader");
  const stations = await pool.query<Station & QueryResultRow>("SELECT station_id, icao, name, lat, lon, elev_m FROM station WHERE icao = ANY($1::text[]) ORDER BY array_position($1::text[], icao)", [input.icaos]);
  if (input.mode === "forecast") {
    const result = await pool.query(`SELECT DISTINCT ON (s.icao, m.code, f.valid_utc) s.icao, s.name, m.code AS model_code, m.label AS model_label, f.as_of_utc AS issued_at, f.valid_utc AS t, f.lead_hours, f.${column} AS forecast, o.actual, o.actual_t FROM forecast f JOIN station s ON s.station_id=f.station_id JOIN model m ON m.model_id=f.model_id LEFT JOIN LATERAL (SELECT obs.report_time AS actual_t, obs.${column} AS actual FROM observation obs WHERE obs.station_id=f.station_id AND obs.${column} IS NOT NULL AND obs.report_time BETWEEN f.valid_utc - interval '30 minutes' AND f.valid_utc + interval '30 minutes' ORDER BY abs(extract(epoch FROM (obs.report_time - f.valid_utc))), obs.report_time DESC LIMIT 1) o ON true WHERE s.icao=ANY($1::text[]) AND f.valid_utc >= $2 AND f.valid_utc <= $3 AND f.lead_hours BETWEEN $4::int - 1 AND $4::int + 1 ORDER BY s.icao, m.code, f.valid_utc, abs(f.lead_hours - $4::int), f.as_of_utc DESC`, [input.icaos, start.toISOString(), end.toISOString(), input.lead]);
    const rows = new Map<string, Record<string, unknown>>();
    for (const row of result.rows as Array<Record<string, unknown>>) { const key = `${row.icao}:${row.model_code}:${new Date(row.t as string).toISOString()}`; if (!rows.has(key)) rows.set(key, row); }
    return { mode: input.mode, variable: input.variable, stations: stations.rows, series: [...rows.values()], message: "Forecast snapshots use the selected lead (±1 hour). A station report is paired only when it is within 30 minutes of the forecast valid time; unpaired values remain separate." };
  }
  const result = input.mode === "history"
    ? await pool.query(`SELECT s.icao, s.name, o.report_time AS t, o.${column} AS value, 'Selected period' AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2 AND o.report_time <= $3 UNION ALL SELECT s.icao, s.name, o.report_time + interval '1 year' AS t, o.${column} AS value, 'Previous year' AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2::timestamptz - interval '1 year' AND o.report_time <= $3::timestamptz - interval '1 year' ORDER BY t`, [input.icaos, start.toISOString(), end.toISOString()])
    : await pool.query(`SELECT s.icao, s.name, o.report_time AS t, o.${column} AS value, s.icao AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2 AND o.report_time <= $3 ORDER BY s.icao, o.report_time`, [input.icaos, start.toISOString(), end.toISOString()]);
  return { mode: input.mode, variable: input.variable, stations: stations.rows, series: result.rows, message: input.mode === "history" ? "Observed METAR records for the selected period are overlaid with the same dates one year earlier. Coverage depends on retained station records; this is not a climate archive." : "Location comparison includes only stations with observations stored in Forelume." };
}
const minutesSince = (timestamp: Date | string): number => Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

async function findStation(icao: string): Promise<Station | null> {
  const result = await getPool("reader").query<Station & QueryResultRow>("SELECT station_id, icao, name, lat, lon, elev_m FROM station WHERE icao = $1", [icao]);
  return result.rows[0] ?? null;
}

export async function getLatest(icao: string): Promise<LatestResponse | null> {
  const station = await findStation(icao);
  if (!station) return null;
  const pool = getPool("reader");
  const [latest, forecasts] = await Promise.all([
    findLatestObservation(station.station_id),
    pool.query<ForecastPoint & QueryResultRow>(`SELECT DISTINCT ON (m.code, f.valid_utc) m.code, m.label, f.valid_utc, f.temp_c, f.as_of_utc FROM forecast f JOIN model m ON m.model_id = f.model_id WHERE f.station_id = $1 AND f.valid_utc > now() AND f.valid_utc <= now() + interval '6 hours' ORDER BY m.code, f.valid_utc, f.as_of_utc DESC`, [station.station_id]),
  ]);
  return { station, observation: latest, age_minutes: latest ? minutesSince(latest.report_time) : null, next_hours: forecasts.rows, checked_at: new Date().toISOString() };
}

async function findLatestObservation(stationId: number): Promise<Observation | null> {
  const result = await getPool("reader").query<Observation & QueryResultRow>(`SELECT report_time, temp_c, dewpoint_c, wind_dir_deg, wind_variable, wind_speed_kt, visibility_m, visibility_capped, pressure_hpa, weather_text, flight_category, raw_metar, receipt_time FROM observation WHERE station_id = $1 AND report_time <= now() + interval '10 minutes' ORDER BY report_time DESC LIMIT 1`, [stationId]);
  return result.rows[0] ?? null;
}

export async function getLatestObservation(icao: string): Promise<{ station: Station; observation: Observation; age_minutes: number } | null> {
  const station = await findStation(icao);
  if (!station) return null;
  const observation = await findLatestObservation(station.station_id);
  if (!observation) return null;
  return { station, observation, age_minutes: minutesSince(observation.report_time) };
}

export async function getLatestAirportTemperature(icao: string): Promise<{ value_c: number | null; report_time: string } | null> {
  const station = await findStation(icao);
  if (!station) return null;
  const result = await getPool("reader").query<{ report_time: Date | string; temp_c: number | null } & QueryResultRow>(
    "SELECT report_time, temp_c FROM observation WHERE station_id = $1 AND temp_c IS NOT NULL AND report_time <= now() + interval '10 minutes' ORDER BY report_time DESC LIMIT 1",
    [station.station_id],
  );
  const row = result.rows[0];
  return row ? { value_c: row.temp_c, report_time: new Date(row.report_time).toISOString() } : null;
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
  const startedAt = Date.now();
  try {
    const result = await getPool("reader").query<{ t: Date | null } & QueryResultRow>("SELECT max(report_time) AS t FROM observation WHERE report_time <= now() + interval '10 minutes'");
    const age = result.rows[0]?.t ? minutesSince(result.rows[0].t) : null;
    return { api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "connected", latency_ms: Date.now() - startedAt }, status: age !== null && age <= 120 ? "fresh" : "stale", obs_age_minutes: age };
  } catch (error) {
    const value = error as { code?: string; cause?: { code?: string } };
    logApiFailure("health-database-probe", error, startedAt);
    return { api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "unavailable", latency_ms: Date.now() - startedAt, code: value.code ?? value.cause?.code ?? null }, status: "unavailable", obs_age_minutes: null };
  }
}
