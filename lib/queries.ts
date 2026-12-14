import type { QueryResultRow } from "pg";
import { cached } from "./cache.ts";
import { getPool } from "./db.ts";
import { logApiFailure } from "./diagnostics.ts";
import { getCanonicalStationSnapshot } from "./station-live.ts";
import type { CompareResponse, ForecastPoint, ForecastSeries, HealthResponse, IngestRun, LatestResponse, Observation, OpsResponse, ScoreRow, SourceFreshnessRun, SourceModelSummary, SourcePerformanceResponse, Variable, Station } from "../src/contracts";
import { median, positiveMinutesBetween, temperatureMetrics, updateIntervals } from "./source-metrics.ts";

const COLUMNS: Record<Variable, string> = { temp: "temp_c", dew: "dewpoint_c", wind: "wind_speed_kt" };
const STATION_CACHE_OPTIONS = { freshMs: 3_600_000, staleMs: 86_400_000, allowStaleOnError: true };
const VALID_MODES = new Set(["history", "forecast", "locations"]);

function columnFor(variable: Variable): string {
  if (!Object.hasOwn(COLUMNS, variable)) throw new Error("Invalid weather variable");
  return COLUMNS[variable];
}

export async function getWeatherAnalysis(input: { mode: "history" | "forecast" | "locations"; variable: Variable; icaos: string[]; from: string; to: string; lead: number }) {
  if (!VALID_MODES.has(input.mode)) throw new Error("Invalid analysis mode");
  const column = columnFor(input.variable);
  const icaos = [...new Set(input.icaos.map((code) => code.trim().toUpperCase()).filter((code) => /^[A-Z]{4}$/.test(code)))].slice(0, 5);
  const lead = Number.isInteger(input.lead) ? Math.min(72, Math.max(1, input.lead)) : 6;
  const start = new Date(input.from); const end = new Date(input.to);
  if (icaos.length === 0 || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start || end.getTime() - start.getTime() > 366 * 86400000) return { mode: input.mode, variable: input.variable, stations: [], series: [], message: "Choose a valid period of up to one year." };
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const cacheKey = `analysis:${input.mode}:${input.variable}:${lead}:${icaos.join(",")}:${startIso}:${endIso}`;
  const { value } = await cached(cacheKey, async () => {
    const pool = getPool("reader");
    const stationsPromise = pool.query<Station & QueryResultRow>("SELECT station_id, icao, name, lat, lon, elev_m FROM station WHERE icao = ANY($1::text[]) ORDER BY array_position($1::text[], icao)", [icaos]);
    if (input.mode === "forecast") {
      const [stations, result] = await Promise.all([
        stationsPromise,
        pool.query(`SELECT DISTINCT ON (s.icao, m.code, f.valid_utc) s.icao, s.name, m.code AS model_code, m.label AS model_label, f.as_of_utc AS issued_at, f.valid_utc AS t, f.lead_hours, f.${column} AS forecast, o.actual, o.actual_t FROM forecast f JOIN station s ON s.station_id=f.station_id JOIN model m ON m.model_id=f.model_id LEFT JOIN LATERAL (SELECT obs.report_time AS actual_t, obs.${column} AS actual FROM observation obs WHERE obs.station_id=f.station_id AND obs.${column} IS NOT NULL AND obs.report_time BETWEEN f.valid_utc - interval '30 minutes' AND f.valid_utc + interval '30 minutes' ORDER BY abs(extract(epoch FROM (obs.report_time - f.valid_utc))), obs.report_time DESC LIMIT 1) o ON true WHERE s.icao=ANY($1::text[]) AND f.valid_utc >= $2 AND f.valid_utc <= $3 AND f.lead_hours BETWEEN $4::int - 1 AND $4::int + 1 ORDER BY s.icao, m.code, f.valid_utc, abs(f.lead_hours - $4::int), f.as_of_utc DESC`, [icaos, startIso, endIso, lead]),
      ]);
      const rows = new Map<string, Record<string, unknown>>();
      for (const row of result.rows as Array<Record<string, unknown>>) { const key = `${row.icao}:${row.model_code}:${new Date(row.t as string).toISOString()}`; if (!rows.has(key)) rows.set(key, row); }
      return { mode: input.mode, variable: input.variable, stations: stations.rows, series: [...rows.values()], message: "Forecast snapshots use the selected lead (±1 hour). A station report is paired only when it is within 30 minutes of the forecast valid time; unpaired values remain separate." };
    }
    const seriesPromise = input.mode === "history"
      ? pool.query(`SELECT s.icao, s.name, o.report_time AS t, o.${column} AS value, 'Selected period' AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2 AND o.report_time <= $3 UNION ALL SELECT s.icao, s.name, o.report_time + interval '1 year' AS t, o.${column} AS value, 'Previous year' AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2::timestamptz - interval '1 year' AND o.report_time <= $3::timestamptz - interval '1 year' ORDER BY t`, [icaos, startIso, endIso])
      : pool.query(`SELECT s.icao, s.name, o.report_time AS t, o.${column} AS value, s.icao AS series FROM observation o JOIN station s ON s.station_id=o.station_id WHERE s.icao=ANY($1::text[]) AND o.report_time >= $2 AND o.report_time <= $3 ORDER BY s.icao, o.report_time`, [icaos, startIso, endIso]);
    const [stations, result] = await Promise.all([stationsPromise, seriesPromise]);
    return { mode: input.mode, variable: input.variable, stations: stations.rows, series: result.rows, message: input.mode === "history" ? "Observed METAR records for the selected period are overlaid with the same dates one year earlier. Coverage depends on retained station records; this is not a climate archive." : "Location comparison includes only stations with observations stored in Forelume." };
  }, { freshMs: 60_000, staleMs: 300_000, allowStaleOnError: true });
  return value;
}

const minutesSince = (timestamp: Date | string): number => Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

export async function findStation(icao: string): Promise<Station | null> {
  const cleanIcao = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(cleanIcao)) return null;
  const { value } = await cached(`station:${cleanIcao}`, async () => {
    const result = await getPool("reader").query<Station & QueryResultRow>("SELECT station_id, icao, name, lat, lon, elev_m FROM station WHERE icao = $1", [cleanIcao]);
    return result.rows[0] ?? null;
  }, STATION_CACHE_OPTIONS);
  return value;
}

export async function getLatest(icao: string, { forceRefresh = false }: { forceRefresh?: boolean } = {}): Promise<LatestResponse | null> {
  const cleanIcao = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(cleanIcao)) return null;
  const station = await findStation(cleanIcao).catch(() =>
    cleanIcao === "VNKT"
      ? { station_id: 1, icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.6981, lon: 85.3592, elev_m: 1338 }
      : null,
  );
  if (!station) return null;
  const pool = getPool("reader");
  const [canonicalResult, forecasts] = await Promise.all([
    getCanonicalStationSnapshot(cleanIcao, { forceRefresh }).catch(() => null),
    pool.query<ForecastPoint & QueryResultRow>(
      `SELECT DISTINCT ON (m.code, f.valid_utc) m.code, m.label, f.valid_utc, f.temp_c, f.as_of_utc
       FROM forecast f JOIN station s ON s.station_id = f.station_id JOIN model m ON m.model_id = f.model_id
       WHERE s.icao = $1 AND f.valid_utc > now() AND f.valid_utc <= now() + interval '6 hours'
       ORDER BY m.code, f.valid_utc, f.as_of_utc DESC`,
      [cleanIcao],
    ).catch(() => ({ rows: [] as Array<ForecastPoint & QueryResultRow> })),
  ]);
  const observation = canonicalResult?.snapshot.observation ?? null;
  return {
    station,
    observation,
    age_minutes: canonicalResult?.age_minutes ?? (observation ? minutesSince(observation.report_time) : null),
    next_hours: forecasts.rows,
    checked_at: canonicalResult?.snapshot.checked_at ?? new Date().toISOString(),
  };
}

export async function getLatestObservation(icao: string, { forceRefresh = false }: { forceRefresh?: boolean } = {}): Promise<{ station: Station; observation: Observation; age_minutes: number; checked_at: string } | null> {
  const { value } = await cached(`latest-obs:${icao}`, async () => {
    const result = await getPool("reader").query<Station & Observation & QueryResultRow>(
      `SELECT s.station_id, s.icao, s.name, s.lat, s.lon, s.elev_m,
              o.report_time, o.temp_c, o.dewpoint_c, o.wind_dir_deg, o.wind_variable, o.wind_speed_kt,
              o.visibility_m, o.visibility_capped, o.pressure_hpa, o.weather_text, o.flight_category, o.raw_metar, o.receipt_time
       FROM observation o JOIN station s ON s.station_id = o.station_id
       WHERE s.icao = $1 AND o.report_time <= now() + interval '10 minutes'
       ORDER BY o.report_time DESC LIMIT 1`,
      [icao],
    );
    const row = result.rows[0];
    if (!row) return null;
    const station: Station = { station_id: row.station_id, icao: row.icao, name: row.name, lat: row.lat, lon: row.lon, elev_m: row.elev_m };
    const observation: Observation = {
      report_time: new Date(row.report_time).toISOString(),
      temp_c: row.temp_c, dewpoint_c: row.dewpoint_c,
      wind_dir_deg: row.wind_dir_deg, wind_variable: row.wind_variable, wind_speed_kt: row.wind_speed_kt,
      visibility_m: row.visibility_m, visibility_capped: row.visibility_capped, pressure_hpa: row.pressure_hpa,
      weather_text: row.weather_text, flight_category: row.flight_category, raw_metar: row.raw_metar,
      receipt_time: row.receipt_time ? new Date(row.receipt_time).toISOString() : null,
    };
    return { station, observation, checked_at: new Date().toISOString() };
  }, { freshMs: 30_000, staleMs: 1_800_000, forceRefresh, allowStaleOnError: true });
  if (!value) return null;
  return { ...value, age_minutes: minutesSince(value.observation.report_time) };
}

export async function getRecentStationObservations(
  icao: string,
  hours = 24,
): Promise<Array<{ report_time: string; receipt_time: string | null; temp_c: number | null }>> {
  const result = await getPool("reader").query<{ report_time: Date | string; receipt_time: Date | string | null; temp_c: number | null } & QueryResultRow>(
    `SELECT o.report_time, o.receipt_time, o.temp_c
     FROM observation o JOIN station s ON s.station_id = o.station_id
     WHERE s.icao = $1
       AND o.report_time >= now() - make_interval(hours => $2::int)
       AND o.report_time <= now() + interval '10 minutes'
     ORDER BY o.report_time ASC`,
    [icao, hours],
  );
  return result.rows.map((row) => ({
    report_time: new Date(row.report_time).toISOString(),
    receipt_time: row.receipt_time ? new Date(row.receipt_time).toISOString() : null,
    temp_c: row.temp_c,
  }));
}

export async function getLatestAirportTemperature(icao: string): Promise<{ value_c: number | null; report_time: string } | null> {
  const result = await getPool("reader").query<{ report_time: Date | string; temp_c: number | null } & QueryResultRow>(
    `SELECT o.report_time, o.temp_c
     FROM observation o JOIN station s ON s.station_id = o.station_id
     WHERE s.icao = $1 AND o.temp_c IS NOT NULL AND o.report_time <= now() + interval '10 minutes'
     ORDER BY o.report_time DESC LIMIT 1`,
    [icao],
  );
  const row = result.rows[0];
  return row ? { value_c: row.temp_c, report_time: new Date(row.report_time).toISOString() } : null;
}

interface PointRow extends QueryResultRow { t: Date | string; value: number | null }
interface ModelPointRow extends PointRow { code: string; label: string }
export async function getCompare(icao: string, variable: Variable, lead: number, hours: number): Promise<CompareResponse | null> {
  const column = columnFor(variable);
  const cleanIcao = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(cleanIcao)) return null;
  const { value } = await cached(`compare:${cleanIcao}:${variable}:${lead}:${hours}`, async () => {
    const pool = getPool("reader");
    const [station, observed, forecasts] = await Promise.all([
      findStation(cleanIcao),
      pool.query<PointRow>(`SELECT o.report_time AS t, o.${column} AS value FROM observation o JOIN station s ON s.station_id = o.station_id WHERE s.icao = $1 AND o.report_time >= now() - make_interval(hours => $2::int) AND o.report_time <= now() ORDER BY o.report_time`, [cleanIcao, hours]),
      pool.query<ModelPointRow>(`SELECT DISTINCT ON (m.code, f.valid_utc) m.code, m.label, f.valid_utc AS t, f.${column} AS value FROM forecast f JOIN station s ON s.station_id = f.station_id JOIN model m ON m.model_id = f.model_id WHERE s.icao = $1 AND f.valid_utc >= now() - make_interval(hours => $2::int) AND f.valid_utc <= now() AND f.lead_hours BETWEEN $3::int - 2 AND $3::int + 2 ORDER BY m.code, f.valid_utc, abs(f.lead_hours - $3::int), f.as_of_utc DESC`, [cleanIcao, hours, lead]),
    ]);
    if (!station) return null;
    const byModel = new Map<string, ForecastSeries>();
    for (const row of forecasts.rows) { const series = byModel.get(row.code) ?? { code: row.code, label: row.label, points: [] }; series.points.push({ t: new Date(row.t).toISOString(), value: row.value }); byModel.set(row.code, series); }
    return { variable, lead, hours, observed: observed.rows.map((row) => ({ t: new Date(row.t).toISOString(), value: row.value })), models: [...byModel.values()] };
  }, { freshMs: 60_000, staleMs: 300_000, allowStaleOnError: true });
  return value;
}

export async function getScoreboard(variable: Variable): Promise<{ variable: Variable; rows: ScoreRow[] }> {
  columnFor(variable);
  const { value } = await cached(`scoreboard:${variable}`, async () => {
    const result = await getPool("reader").query<ScoreRow & QueryResultRow>(`SELECT model_code, model_label, lead_bucket, ${variable}_n AS n, ${variable}_mae AS mae, ${variable}_bias AS bias, ${variable}_mae_persistence AS mae_persistence FROM v_scoreboard ORDER BY lead_bucket, model_code`);
    return { variable, rows: result.rows };
  }, { freshMs: 60_000, staleMs: 300_000, allowStaleOnError: true });
  return value;
}

type SourceDbTime = Date | string | null;
const iso = (value: SourceDbTime): string | null => value === null ? null : new Date(value).toISOString();
const finite = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;

export async function getSourcePerformance(periodDays: 1 | 7 | 30, leadHours: 6 | 12 | 24 | 48): Promise<SourcePerformanceResponse> {
  const { value } = await cached(`source-perf:${periodDays}:${leadHours}`, async () => {
    const station = await findStation("VNKT");
    if (!station) throw new Error("Configured Kathmandu station VNKT was not found");
    const pool = getPool("reader");
    const generatedAt = new Date();
    const periodStart = new Date(generatedAt.getTime() - periodDays * 86_400_000);
    const runHistoryStart = new Date(generatedAt.getTime() - 30 * 86_400_000);
    const toleranceMinutes = 30;

    // Run independent bounded reads concurrently across the reader pool (1 RTT instead of 5).
    const [metarLatestResult, reportRowsResult, runRowsResult, forecastRowsResult, latestValuesResult] = await Promise.all([
      pool.query<{ report_time: SourceDbTime; temp_c: number | null; receipt_time: SourceDbTime; first_seen_utc: SourceDbTime; last_successful_fetch_utc: SourceDbTime; last_attempt_utc: SourceDbTime; last_attempt_status: string | null } & QueryResultRow>(
        `SELECT o.report_time, o.temp_c, o.receipt_time, o.inserted_at AS first_seen_utc,
           (SELECT finished_at FROM ingest_run WHERE kind='metar' AND status IN ('ok','partial') AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1) AS last_successful_fetch_utc,
           (SELECT started_at FROM ingest_run WHERE kind='metar' ORDER BY started_at DESC LIMIT 1) AS last_attempt_utc,
           (SELECT status FROM ingest_run WHERE kind='metar' ORDER BY started_at DESC LIMIT 1) AS last_attempt_status
         FROM observation o WHERE o.station_id=$1 AND o.report_time <= now() + interval '10 minutes'
         ORDER BY o.report_time DESC LIMIT 1`, [station.station_id]),

      pool.query<{ report_time: SourceDbTime; temp_c: number | null; receipt_time: SourceDbTime; interval_minutes: number | null; archive_delay_minutes: number | null } & QueryResultRow>(
        `WITH prior AS (
           SELECT report_time, temp_c, receipt_time FROM observation
           WHERE station_id=$1 AND report_time < $2 ORDER BY report_time DESC LIMIT 1
         ), window_rows AS (
           SELECT report_time, temp_c, receipt_time FROM observation
           WHERE station_id=$1 AND report_time >= $2 AND report_time <= $3
         ), timeline AS (
           SELECT * FROM prior UNION ALL SELECT * FROM window_rows
         ), intervals AS (
           SELECT report_time, temp_c, receipt_time,
             extract(epoch FROM report_time - lag(report_time) OVER (ORDER BY report_time)) / 60.0 AS interval_minutes
           FROM timeline
         )
         SELECT report_time, temp_c, receipt_time, interval_minutes,
           CASE WHEN receipt_time >= report_time THEN extract(epoch FROM receipt_time - report_time) / 60.0 ELSE NULL END AS archive_delay_minutes
         FROM intervals WHERE report_time >= $2 AND report_time <= $3 ORDER BY report_time`,
        [station.station_id, periodStart.toISOString(), generatedAt.toISOString()]),

      pool.query<{ code: string; label: string; model_run_utc: SourceDbTime; model_available_utc: SourceDbTime; update_interval_seconds: number | null; first_seen_utc: SourceDbTime; last_retrieved_utc: SourceDbTime } & QueryResultRow>(
        `SELECT m.code, m.label, f.model_run_utc, f.model_available_utc,
           max(f.update_interval_seconds)::int AS update_interval_seconds,
           min(f.as_of_utc) AS first_seen_utc, max(f.as_of_utc) AS last_retrieved_utc
         FROM forecast f JOIN model m ON m.model_id=f.model_id
         WHERE f.station_id=$1 AND f.as_of_utc <= $2 AND (f.model_run_utc IS NULL OR f.model_run_utc >= $3)
         GROUP BY m.code, m.label, f.model_run_utc, f.model_available_utc
         ORDER BY m.code, f.model_run_utc DESC NULLS LAST`,
        [station.station_id, generatedAt.toISOString(), runHistoryStart.toISOString()]),

      pool.query<{ code: string; label: string; valid_utc: SourceDbTime; model_run_utc: SourceDbTime; model_available_utc: SourceDbTime; retrieved_utc: SourceDbTime; forecast_c: number | null; actual_c: number | null; observation_utc: SourceDbTime } & QueryResultRow>(
        `WITH chosen AS (
           SELECT DISTINCT ON (m.code, f.model_run_utc, f.valid_utc)
             m.code, m.label, f.model_run_utc, f.model_available_utc, f.valid_utc, f.as_of_utc, f.temp_c
           FROM forecast f JOIN model m ON m.model_id=f.model_id
           WHERE f.station_id=$1 AND f.model_run_utc IS NOT NULL AND f.model_run_utc < f.valid_utc
             AND f.valid_utc >= $2 AND f.valid_utc <= $3 AND f.temp_c IS NOT NULL
             AND f.valid_utc - f.model_run_utc BETWEEN make_interval(hours => $4::int - 2) AND make_interval(hours => $4::int + 2)
           ORDER BY m.code, f.model_run_utc, f.valid_utc, f.as_of_utc DESC
         )
         SELECT c.code, c.label, c.valid_utc, c.model_run_utc, c.model_available_utc, c.as_of_utc AS retrieved_utc,
           c.temp_c AS forecast_c, o.temp_c AS actual_c, o.report_time AS observation_utc
         FROM chosen c
         LEFT JOIN LATERAL (
           SELECT obs.temp_c, obs.report_time FROM observation obs
           WHERE obs.station_id=$1 AND obs.temp_c IS NOT NULL
             AND obs.report_time BETWEEN c.valid_utc - make_interval(mins => $5::int) AND c.valid_utc + make_interval(mins => $5::int)
           ORDER BY abs(extract(epoch FROM obs.report_time - c.valid_utc)), obs.report_time DESC LIMIT 1
         ) o ON true
         ORDER BY c.code, c.valid_utc`,
        [station.station_id, periodStart.toISOString(), generatedAt.toISOString(), leadHours, toleranceMinutes]),

      pool.query<{ code: string; valid_utc: SourceDbTime; temp_c: number | null } & QueryResultRow>(
        `WITH latest_run AS (
           SELECT DISTINCT ON (m.code) m.code, f.model_run_utc
           FROM forecast f JOIN model m ON m.model_id=f.model_id
           WHERE f.station_id=$1 AND f.model_run_utc IS NOT NULL AND f.valid_utc > now() - interval '2 hours'
           ORDER BY m.code, f.model_run_utc DESC
         )
         SELECT DISTINCT ON (m.code) m.code, f.valid_utc, f.temp_c
         FROM forecast f JOIN model m ON m.model_id=f.model_id JOIN latest_run r ON r.code=m.code AND r.model_run_utc=f.model_run_utc
         WHERE f.station_id=$1 AND f.valid_utc BETWEEN now() - interval '2 hours' AND now() + interval '6 hours'
         ORDER BY m.code, abs(extract(epoch FROM f.valid_utc - now())), f.as_of_utc DESC`, [station.station_id]),
    ]);

    const latestRow = metarLatestResult.rows[0];
    const latestReportTime = iso(latestRow?.report_time ?? null);
    const latestReceiptTime = iso(latestRow?.receipt_time ?? null);
    const reportAge = positiveMinutesBetween(generatedAt, latestReportTime);
    const sourceAge = positiveMinutesBetween(generatedAt, latestReceiptTime);
    const archiveDelay = positiveMinutesBetween(latestReceiptTime, latestReportTime);
    const reportRows = reportRowsResult.rows;
    const reportIntervals = reportRows.map((row) => finite(row.interval_minutes)).filter((value): value is number => value !== null && value > 0);
    const archiveDelays = reportRows.map((row) => finite(row.archive_delay_minutes)).filter((value): value is number => value !== null && value >= 0);
    const metarLast = latestRow ? {
      report_time: latestReportTime!, temp_c: latestRow.temp_c, receipt_time: latestReceiptTime,
      first_seen_utc: iso(latestRow.first_seen_utc)!, retrieved_utc: iso(latestRow.last_successful_fetch_utc),
    } : null;

    const modelNames = new Set([...runRowsResult.rows.map((row) => row.code), ...forecastRowsResult.rows.map((row) => row.code)]);
    const models: SourceModelSummary[] = [...modelNames].map((code) => {
      const runsForModel = runRowsResult.rows.filter((row) => row.code === code);
      const latestRunRow = runsForModel.find((row) => row.model_run_utc !== null) ?? runsForModel[0];
      const runTimes = runsForModel.flatMap((row) => row.model_available_utc === null ? [] : [iso(row.model_available_utc)!]);
      const update = updateIntervals(runTimes, finite(latestRunRow?.update_interval_seconds));
      const points = forecastRowsResult.rows.filter((row) => row.code === code);
      const metrics = temperatureMetrics(points.map((row) => ({ forecast: row.forecast_c, actual: row.actual_c })), points.length);
      const current = latestValuesResult.rows.find((row) => row.code === code);
      return {
        code,
        label: latestRunRow?.label ?? forecastRowsResult.rows.find((row) => row.code === code)?.label ?? code,
        run_utc: iso(latestRunRow?.model_run_utc ?? null),
        available_utc: iso(latestRunRow?.model_available_utc ?? null),
        source_age_minutes: positiveMinutesBetween(generatedAt, iso(latestRunRow?.model_available_utc ?? null)),
        last_retrieved_utc: iso(latestRunRow?.last_retrieved_utc ?? null) ?? iso(runsForModel[0]?.last_retrieved_utc ?? null),
        first_seen_utc: iso(latestRunRow?.first_seen_utc ?? null),
        expected_interval_seconds: finite(latestRunRow?.update_interval_seconds),
        latest_value_c: finite(current?.temp_c),
        latest_valid_utc: iso(current?.valid_utc ?? null),
        observed_update_interval_median_minutes: update.median_minutes,
        observed_update_interval_p90_minutes: update.p90_minutes,
        observed_update_count: update.count,
        gaps_over_expected: update.gaps_over_expected,
        runs: runsForModel.flatMap((row): SourceFreshnessRun[] => row.model_run_utc === null || row.model_available_utc === null ? [] : [{
          run_utc: iso(row.model_run_utc)!, available_utc: iso(row.model_available_utc)!,
          first_seen_utc: iso(row.first_seen_utc), last_retrieved_utc: iso(row.last_retrieved_utc),
          expected_interval_seconds: finite(row.update_interval_seconds),
        }]),
        metrics,
        series: points.map((row) => ({
          valid_utc: iso(row.valid_utc)!, model_run_utc: iso(row.model_run_utc)!, model_available_utc: iso(row.model_available_utc),
          retrieved_utc: iso(row.retrieved_utc)!, forecast_c: finite(row.forecast_c), actual_c: finite(row.actual_c),
          observation_utc: iso(row.observation_utc), difference_c: row.forecast_c !== null && row.actual_c !== null ? row.forecast_c - row.actual_c : null,
        })),
      };
    }).sort((a, b) => a.label.localeCompare(b.label));

    const currentMetarSourceAge = sourceAge;
    const freshnessAdvantageMinutes = Object.fromEntries(models.map((model) => [model.code,
      currentMetarSourceAge !== null && model.source_age_minutes !== null ? currentMetarSourceAge - model.source_age_minutes : null,
    ]));
    const allReports = reportRows;
    return {
      station: { icao: station.icao, name: station.name }, period_days: periodDays, lead_hours: leadHours,
      tolerance_minutes: toleranceMinutes, generated_at: generatedAt.toISOString(),
      coverage: {
        first_observation_utc: allReports.length ? iso(allReports[0].report_time) : null,
        last_observation_utc: allReports.length ? iso(allReports[allReports.length - 1].report_time) : null,
        observation_count: allReports.length,
        forecast_first_model_run_utc: models.flatMap((model) => model.runs.map((run) => run.run_utc)).sort()[0] ?? null,
        forecast_last_model_run_utc: models.flatMap((model) => model.runs.map((run) => run.run_utc)).sort().at(-1) ?? null,
      },
      metar: {
        latest: metarLast, observation_age_minutes: reportAge, source_age_minutes: sourceAge, archive_delay_minutes: archiveDelay,
        median_archive_delay_minutes: median(archiveDelays), archive_delay_sample_count: archiveDelays.length,
        median_reporting_interval_minutes: median(reportIntervals), reporting_interval_sample_count: reportIntervals.length,
        last_attempt_utc: iso(latestRow?.last_attempt_utc ?? null), last_attempt_status: latestRow?.last_attempt_status ?? null,
      },
      freshness_advantage_minutes: freshnessAdvantageMinutes, models,
      message: "METAR temperatures are direct station reports. Open-Meteo values are model output. Historical skill uses archived model run and valid timestamps with the nearest METAR within 30 minutes; older forecast snapshots without source run metadata are excluded.",
    };
  }, { freshMs: 60_000, staleMs: 300_000, allowStaleOnError: true });
  return value;
}

export async function getOps(): Promise<OpsResponse> {
  const { value } = await cached("ops", async () => {
    const pool = getPool("reader");
    const [runs, summary, rejects] = await Promise.all([
      pool.query<IngestRun & QueryResultRow>("SELECT DISTINCT ON (kind) kind, status, started_at, finished_at, rows_parsed, rows_inserted, rows_updated, rows_unchanged, rows_rejected FROM ingest_run ORDER BY kind, started_at DESC"),
      pool.query<{
        observations_24h: number;
        latest_obs: Date | null;
        latest_forecast: Date | null;
        observations: number;
        forecasts: number;
        scored_pairs: number;
      } & QueryResultRow>(
        `SELECT
           (SELECT count(*)::int FROM observation WHERE report_time > now() - interval '24 hours' AND report_time <= now()) AS observations_24h,
           (SELECT max(report_time) FROM observation WHERE report_time <= now() + interval '10 minutes') AS latest_obs,
           (SELECT max(as_of_utc) FROM forecast) AS latest_forecast,
           (SELECT count(*)::int FROM observation) AS observations,
           (SELECT count(*)::int FROM forecast) AS forecasts,
           (SELECT count(*)::int FROM mv_forecast_error) AS scored_pairs`,
      ),
      pool.query<{ rule: string; n: number } & QueryResultRow>("SELECT rule, count(*)::int AS n FROM dq_issue WHERE created_at > now() - interval '24 hours' GROUP BY rule ORDER BY n DESC"),
    ]);
    const stats = summary.rows[0];
    return {
      last_runs: runs.rows,
      observations_24h: stats?.observations_24h ?? 0,
      expected_24h: 48,
      latest_obs: stats?.latest_obs ?? null,
      latest_forecast: stats?.latest_forecast ?? null,
      rejects_24h: rejects.rows,
      counts: {
        observations: stats?.observations ?? 0,
        forecasts: stats?.forecasts ?? 0,
        scored_pairs: stats?.scored_pairs ?? 0,
      },
    };
  }, { freshMs: 25_000, staleMs: 120_000, allowStaleOnError: true });
  return {
    last_runs: value.last_runs,
    observations_24h: value.observations_24h,
    expected_24h: value.expected_24h,
    obs_age_minutes: value.latest_obs ? minutesSince(value.latest_obs) : null,
    forecast_age_minutes: value.latest_forecast ? minutesSince(value.latest_forecast) : null,
    rejects_24h: value.rejects_24h,
    counts: value.counts,
  };
}

export async function getHealth(): Promise<HealthResponse> {
  const startedAt = Date.now();
  try {
    const result = await getPool("reader").query<{ t: Date | null } & QueryResultRow>("SELECT max(report_time) AS t FROM observation WHERE report_time <= now() + interval '10 minutes'");
    const age = result.rows[0]?.t ? minutesSince(result.rows[0].t) : null;
    return { api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "connected", latency_ms: Date.now() - startedAt }, status: age !== null && age <= 120 ? "fresh" : "stale", obs_age_minutes: age };
  } catch (error) {
    logApiFailure("health-database-probe", error, startedAt);
    return { api: { status: "available", latency_ms: Date.now() - startedAt }, database: { status: "unavailable", latency_ms: Date.now() - startedAt }, status: "unavailable", obs_age_minutes: null };
  }
}
