import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { getPool } from "./db.ts";
import { insertMany } from "./sql.ts";
import { saveRaw } from "./rawstore.ts";
import { sleep } from "./http.ts";
import { fetchMetar } from "./sources/awc.ts";
import { fetchForecast, fetchModelMetadata, series } from "./sources/openmeteo.ts";
import { stations, models } from "../config/index.ts";

type Problem = { rule: string; detail?: string };
type FetchResult<T> = { ok: true; payload: T; status: number } | { ok: false; error: string; status: number };
type MetarObs = { reportTime?: unknown; rawOb?: unknown; icaoId?: unknown; visib?: unknown; temp?: unknown; dewp?: unknown; wdir?: unknown; wspd?: unknown; altim?: unknown; wxString?: unknown; fltCat?: unknown; receiptTime?: unknown };
type MetarResult = { station_icao: string } & FetchResult<MetarObs[]>;
type ForecastPayload = { hourly?: { time?: unknown; [key: string]: unknown }; elevation?: number };
type ForecastResult = { model: string; station_icao: string; model_run_utc?: string | null; model_available_utc?: string | null; update_interval_seconds?: number | null } & FetchResult<ForecastPayload>;
type MetarWrapper = { kind: "metar"; run_id: string; fetched_at: string; results: MetarResult[] };
type ForecastWrapper = { kind: "forecast"; run_id: string; fetched_at: string; results: ForecastResult[] };
type Wrapper = MetarWrapper | ForecastWrapper;
type ObservationRow = { icao: string; report_time: string; temp_c: number | null; dewpoint_c: number | null; wind_dir_deg: number | null; wind_variable: boolean; wind_speed_kt: number | null; visibility_m: number | null; visibility_capped: boolean; pressure_hpa: number | null; weather_text: string | null; flight_category: string | null; raw_metar: string; receipt_time: string | null };
type ForecastRow = { icao: string; model: string; valid_utc: string; temp_c: number | null; dewpoint_c: number | null; wind_speed_kt: number | null; model_run_utc: string | null; model_available_utc: string | null; update_interval_seconds: number | null };

const MAX_LEAD_HOURS = 72;
const FUTURE_TOLERANCE_MS = 10 * 60 * 1_000;
const MAX_ISSUES_PER_RUN = 200;

export class BadFileError extends Error {}

const pad = (number: number): string => String(number).padStart(2, "0");
const num = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const int = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;

export function rawKey(kind: "metar" | "forecast", date: Date, runId: string): string {
  return `raw/${kind}/${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/${pad(date.getUTCHours())}/${runId}.json`;
}

// Fetch and save raw payloads before parsing, so a replay is possible after a parsing or database failure.
export async function runMetar({ hours = 3 }: { hours?: number } = {}) {
  const runId = crypto.randomUUID();
  const fetchedAt = new Date();
  const results: MetarResult[] = [];
  for (const station of stations) results.push(await fetchMetar(station.icao, hours));

  const wrapper = {
    kind: "metar",
    source: "aviationweather.gov",
    run_id: runId,
    fetched_at: fetchedAt.toISOString(),
    params: { hours },
    results,
  };
  const ref = await saveRaw(rawKey("metar", fetchedAt, runId), JSON.stringify(wrapper));
  return { ...(await processWrapper(wrapper, ref)), raw: ref };
}

export async function runForecast() {
  const runId = crypto.randomUUID();
  const fetchedAt = new Date();
  const results: ForecastResult[] = [];
  const modelMetadata = new Map(await Promise.all(models.map(async (model) => [model.code, await fetchModelMetadata(model)] as const)));
  for (const station of stations) {
    for (const model of models) {
      results.push(await fetchForecast(model, station, modelMetadata.get(model.code) ?? null));
      await sleep(300);
    }
  }

  const wrapper = {
    kind: "forecast",
    source: "open-meteo.com",
    run_id: runId,
    fetched_at: fetchedAt.toISOString(),
    params: { models: models.map((model) => model.code) },
    results,
  };
  const ref = await saveRaw(rawKey("forecast", fetchedAt, runId), JSON.stringify(wrapper));
  return { ...(await processWrapper(wrapper, ref)), raw: ref };
}

function parseMetarFile(wrapper: MetarWrapper): { rows: ObservationRow[]; problems: Problem[] } {
  const rows: ObservationRow[] = [];
  const problems: Problem[] = [];

  for (const item of wrapper.results) {
    if (!item.ok) {
      problems.push({ rule: "fetch_failed", detail: `${item.station_icao}: HTTP ${item.status} ${String(item.error).slice(0, 150)}` });
      continue;
    }
    if (!Array.isArray(item.payload)) {
      problems.push({ rule: "bad_payload", detail: `${item.station_icao}: payload is not a list` });
      continue;
    }

    for (const observation of item.payload) {
      const rawTime = observation.reportTime;
      const rawMetar = observation.rawOb;
      if (typeof rawTime !== "string" || Number.isNaN(new Date(rawTime).getTime())) {
        problems.push({ rule: "bad_timestamp", detail: String(rawTime) });
        continue;
      }
      if (typeof rawMetar !== "string" || !rawMetar) {
        problems.push({ rule: "missing_raw_metar", detail: rawTime });
        continue;
      }
      const reportTime = new Date(rawTime);

      let visibility_m = null;
      let visibility_capped = false;
      if (typeof observation.visib === "number") {
        visibility_m = Math.round((observation.visib * 1609.344) / 100) * 100;
      } else if (typeof observation.visib === "string" && observation.visib.endsWith("+")) {
        visibility_m = 10_000;
        visibility_capped = true;
      }

      const windSpeed = int(observation.wspd);
      rows.push({
        icao: typeof observation.icaoId === "string" ? observation.icaoId : item.station_icao,
        report_time: reportTime.toISOString(),
        temp_c: int(observation.temp),
        dewpoint_c: int(observation.dewp),
        wind_dir_deg: typeof observation.wdir === "number" && windSpeed !== null && windSpeed > 0 ? Math.round(observation.wdir) : null,
        wind_variable: observation.wdir === "VRB",
        wind_speed_kt: windSpeed,
        visibility_m,
        visibility_capped,
        pressure_hpa: int(observation.altim),
        weather_text: typeof observation.wxString === "string" ? observation.wxString : null,
        flight_category: typeof observation.fltCat === "string" ? observation.fltCat : null,
        raw_metar: rawMetar,
        receipt_time: typeof observation.receiptTime === "string" ? observation.receiptTime : null,
      });
    }
  }
  return { rows, problems };
}

function parseForecastFile(wrapper: ForecastWrapper): { rows: ForecastRow[]; problems: Problem[] } {
  const rows: ForecastRow[] = [];
  const problems: Problem[] = [];

  for (const item of wrapper.results) {
    if (!item.ok) {
      problems.push({ rule: "fetch_failed", detail: `${item.model}: HTTP ${item.status} ${String(item.error).slice(0, 150)}` });
      continue;
    }
    const hourly = item.payload?.hourly;
    if (!hourly || !Array.isArray(hourly.time)) {
      problems.push({ rule: "bad_payload", detail: `${item.model}: no hourly.time list` });
      continue;
    }
    const temp = series(hourly, "temperature_2m", item.model);
    const dew = series(hourly, "dew_point_2m", item.model);
    const wind = series(hourly, "wind_speed_10m", item.model);
    if (!temp) {
      problems.push({ rule: "missing_variable", detail: `${item.model}: no temperature_2m` });
      continue;
    }

    hourly.time.forEach((time, index) => {
      const valid = new Date(`${time}Z`); // API requests GMT; values arrive without a trailing Z.
      if (Number.isNaN(valid.getTime())) {
        problems.push({ rule: "bad_timestamp", detail: String(time) });
        return;
      }
      rows.push({
        icao: item.station_icao,
        model: item.model,
        valid_utc: valid.toISOString(),
        temp_c: num(temp[index]),
        dewpoint_c: dew ? num(dew[index]) : null,
        wind_speed_kt: wind ? num(wind[index]) : null,
        model_run_utc: typeof item.model_run_utc === "string" && !Number.isNaN(Date.parse(item.model_run_utc)) ? new Date(item.model_run_utc).toISOString() : null,
        model_available_utc: typeof item.model_available_utc === "string" && !Number.isNaN(Date.parse(item.model_available_utc)) ? new Date(item.model_available_utc).toISOString() : null,
        update_interval_seconds: typeof item.update_interval_seconds === "number" && Number.isFinite(item.update_interval_seconds) && item.update_interval_seconds > 0 ? Math.round(item.update_interval_seconds) : null,
      });
    });
  }
  return { rows, problems };
}

export function checkObservation(row: ObservationRow, now: number, problems: Problem[]): ObservationRow | null {
  if (new Date(row.report_time).getTime() > now + FUTURE_TOLERANCE_MS) {
    problems.push({ rule: "future_timestamp", detail: row.report_time });
    return null;
  }
  const out = { ...row };
  if (out.temp_c !== null && (out.temp_c < -60 || out.temp_c > 60)) {
    problems.push({ rule: "temp_out_of_range", detail: `${row.report_time} ${out.temp_c}` });
    out.temp_c = null;
  }
  if (out.dewpoint_c !== null && (out.dewpoint_c < -80 || out.dewpoint_c > 60)) {
    problems.push({ rule: "dewpoint_out_of_range", detail: `${row.report_time} ${out.dewpoint_c}` });
    out.dewpoint_c = null;
  }
  if (out.temp_c !== null && out.dewpoint_c !== null && out.dewpoint_c > out.temp_c + 1) {
    problems.push({ rule: "dewpoint_above_temp", detail: `${row.report_time} dew ${out.dewpoint_c} temp ${out.temp_c}` });
    out.dewpoint_c = null;
  }
  if (out.wind_dir_deg !== null && (out.wind_dir_deg < 0 || out.wind_dir_deg > 360)) {
    problems.push({ rule: "wind_dir_out_of_range", detail: `${row.report_time} ${out.wind_dir_deg}` });
    out.wind_dir_deg = null;
  }
  if (out.wind_speed_kt !== null && (out.wind_speed_kt < 0 || out.wind_speed_kt > 200)) {
    problems.push({ rule: "wind_out_of_range", detail: `${row.report_time} ${out.wind_speed_kt}` });
    out.wind_speed_kt = null;
  }
  if (out.visibility_m !== null && out.visibility_m < 0) {
    problems.push({ rule: "visibility_out_of_range", detail: `${row.report_time} ${out.visibility_m}` });
    out.visibility_m = null;
  } else if (out.visibility_m !== null && out.visibility_m > 10_000) {
    out.visibility_m = 10_000;
    out.visibility_capped = true;
  }
  if (out.pressure_hpa !== null && (out.pressure_hpa < 850 || out.pressure_hpa > 1100)) {
    problems.push({ rule: "pressure_out_of_range", detail: `${row.report_time} ${out.pressure_hpa}` });
    out.pressure_hpa = null;
  }
  return out;
}

function checkForecastValues(row: ForecastRow, problems: Problem[]): Pick<ForecastRow, "temp_c" | "dewpoint_c" | "wind_speed_kt"> {
  const out = { temp_c: row.temp_c, dewpoint_c: row.dewpoint_c, wind_speed_kt: row.wind_speed_kt };
  const ranges: Array<[keyof typeof out, number, number, string]> = [
    ["temp_c", -60, 60, "temp"],
    ["dewpoint_c", -80, 60, "dew"],
    ["wind_speed_kt", 0, 200, "wind"],
  ];
  for (const [field, low, high, label] of ranges) {
    if (out[field] !== null && (out[field] < low || out[field] > high)) {
      problems.push({ rule: "forecast_out_of_range", detail: `${row.model} ${row.valid_utc} ${label} ${out[field]}` });
      out[field] = null;
    }
  }
  return out;
}

const OBS_COLUMNS = [
  "station_id", "report_time", "temp_c", "dewpoint_c", "wind_dir_deg", "wind_variable", "wind_speed_kt",
  "visibility_m", "visibility_capped", "pressure_hpa", "weather_text", "flight_category", "raw_metar",
  "receipt_time", "run_id",
];
type PersistStats = { inserted: number; updated: number; unchanged: number; skipped: number; status?: "failed" | "partial" | "ok" };
type ObservationValue = Parameters<typeof checkObservation>[0];
type ForecastValue = Parameters<typeof checkForecastValues>[0];

async function saveObservations(client: PoolClient, runId: string, rows: ObservationValue[], problems: Problem[], stationMap: Map<string, number>, now: number): Promise<PersistStats> {
  const keep = new Map<string, unknown[]>();
  for (const raw of rows) {
    const stationId = stationMap.get(raw.icao);
    if (!stationId) {
      problems.push({ rule: "unknown_station", detail: raw.icao });
      continue;
    }
    const row = checkObservation(raw, now, problems);
    if (!row) continue;
    keep.set(`${stationId}|${row.report_time}`, [
      stationId, row.report_time, row.temp_c, row.dewpoint_c, row.wind_dir_deg, row.wind_variable, row.wind_speed_kt,
      row.visibility_m, row.visibility_capped, row.pressure_hpa, row.weather_text, row.flight_category, row.raw_metar,
      row.receipt_time, runId,
    ]);
  }

  const values = [...keep.values()];
  const returned = await insertMany(
    client,
    "observation",
    OBS_COLUMNS,
    values,
    `ON CONFLICT (station_id, report_time) DO UPDATE SET
       temp_c = EXCLUDED.temp_c, dewpoint_c = EXCLUDED.dewpoint_c, wind_dir_deg = EXCLUDED.wind_dir_deg,
       wind_variable = EXCLUDED.wind_variable, wind_speed_kt = EXCLUDED.wind_speed_kt,
       visibility_m = EXCLUDED.visibility_m, visibility_capped = EXCLUDED.visibility_capped,
       pressure_hpa = EXCLUDED.pressure_hpa, weather_text = EXCLUDED.weather_text,
       flight_category = EXCLUDED.flight_category, raw_metar = EXCLUDED.raw_metar,
       receipt_time = EXCLUDED.receipt_time, run_id = EXCLUDED.run_id
     WHERE observation.raw_metar IS DISTINCT FROM EXCLUDED.raw_metar
     RETURNING (xmax = 0) AS inserted`,
  );
  const inserted = returned.filter((row) => row.inserted === true).length;
  return { inserted, updated: returned.length - inserted, unchanged: values.length - returned.length, skipped: 0 };
}

const FC_COLUMNS = ["station_id", "model_id", "as_of_utc", "valid_utc", "model_run_utc", "model_available_utc", "update_interval_seconds", "temp_c", "dewpoint_c", "wind_speed_kt", "run_id"];

async function saveForecasts(client: PoolClient, runId: string, asOf: Date, rows: ForecastValue[], problems: Problem[], stationMap: Map<string, number>, modelMap: Map<string, number>): Promise<PersistStats> {
  const keep = new Map<string, unknown[]>();
  const warned = new Set<string>();
  let skipped = 0;

  for (const row of rows) {
    const stationId = stationMap.get(row.icao);
    const modelId = modelMap.get(row.model);
    if (!stationId || !modelId) {
      const reference = !stationId ? `station ${row.icao}` : `model ${row.model}`;
      if (!warned.has(reference)) {
        warned.add(reference);
        problems.push({ rule: "unknown_reference", detail: `${reference} is not in the database. Run the seed script.` });
      }
      continue;
    }
    const leadHours = (new Date(row.valid_utc).getTime() - asOf.getTime()) / 3_600_000;
    if (leadHours <= 0 || leadHours > MAX_LEAD_HOURS) {
      skipped++;
      continue;
    }
    const values = checkForecastValues(row, problems);
    if (values.temp_c === null && values.dewpoint_c === null && values.wind_speed_kt === null) {
      skipped++;
      continue;
    }
    keep.set(`${stationId}|${modelId}|${row.valid_utc}`, [
      stationId, modelId, asOf.toISOString(), row.valid_utc, row.model_run_utc, row.model_available_utc, row.update_interval_seconds,
      values.temp_c, values.dewpoint_c, values.wind_speed_kt, runId,
    ]);
  }

  const values = [...keep.values()];
  const returned = await insertMany(client, "forecast", FC_COLUMNS, values, "ON CONFLICT DO NOTHING RETURNING (xmax = 0) AS inserted");
  return { inserted: returned.length, updated: 0, unchanged: values.length - returned.length, skipped };
}

// Safe to run twice on the same wrapper. Used by the live pipeline and replay utility.
function isWrapper(value: unknown): value is Wrapper {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (candidate.kind === "metar" || candidate.kind === "forecast") && typeof candidate.run_id === "string" && typeof candidate.fetched_at === "string" && Array.isArray(candidate.results);
}

export async function processWrapper(input: unknown, rawRef: string | null): Promise<PersistStats & { run_id: string; kind: Wrapper["kind"]; parsed: number; rejected: number }> {
  if (!isWrapper(input)) {
    throw new BadFileError("file has no run_id or results");
  }
  const wrapper = input;
  const fetchedAt = new Date(wrapper.fetched_at);
  if (Number.isNaN(fetchedAt.getTime())) throw new BadFileError("file has an invalid fetched_at timestamp");

  const parsedMetar = wrapper.kind === "metar" ? parseMetarFile(wrapper) : null;
  const parsedForecast = wrapper.kind === "forecast" ? parseForecastFile(wrapper) : null;
  const parsedCount = parsedMetar?.rows.length ?? parsedForecast?.rows.length ?? 0;
  const problems = [...(parsedMetar?.problems ?? parsedForecast?.problems ?? [])];
  const client = await getPool("writer").connect();
  let stats: PersistStats;

  try {
    await client.query("BEGIN");
    const stationMap = new Map<string, number>((await client.query<{ station_id: number; icao: string }>("SELECT station_id, icao FROM station")).rows.map((row) => [row.icao, row.station_id]));
    const modelMap = new Map<string, number>((await client.query<{ model_id: number; code: string }>("SELECT model_id, code FROM model")).rows.map((row) => [row.code, row.model_id]));

    await client.query(
      `INSERT INTO ingest_run (run_id, kind, started_at, status, raw_ref) VALUES ($1, $2, $3, 'running', $4)
       ON CONFLICT (run_id) DO UPDATE SET status = 'running', raw_ref = EXCLUDED.raw_ref, finished_at = NULL`,
      [wrapper.run_id, wrapper.kind, fetchedAt.toISOString(), rawRef],
    );
    if (parsedMetar) {
      stats = await saveObservations(client, wrapper.run_id, parsedMetar.rows, problems, stationMap, Date.now());
    } else {
      if (!parsedForecast) throw new BadFileError("unable to parse wrapper");
      stats = await saveForecasts(client, wrapper.run_id, fetchedAt, parsedForecast.rows, problems, stationMap, modelMap);
    }

    for (const problem of problems.slice(0, MAX_ISSUES_PER_RUN)) {
      // The unique index makes an immutable raw-file replay idempotent without granting DELETE to the writer role.
      await client.query(
        "INSERT INTO dq_issue (run_id, rule, detail) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [wrapper.run_id, problem.rule, problem.detail || null],
      );
    }

    const failedFetches = wrapper.results.filter((result) => !result.ok).length;
    const status = failedFetches === wrapper.results.length ? "failed" : problems.length > 0 ? "partial" : "ok";
    stats.status = status;
    await client.query(
      `UPDATE ingest_run
       SET finished_at = now(), status = $2, rows_parsed = $3, rows_inserted = $4,
           rows_updated = $5, rows_unchanged = $6, rows_rejected = $7
       WHERE run_id = $1`,
      [wrapper.run_id, status, parsedCount, stats.inserted, stats.updated, stats.unchanged, problems.length],
    );
    await client.query("COMMIT");
  } catch (error: unknown) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  // A refresh failure does not lose the successful raw save or data upsert.
  try {
    await getPool("writer").query("SELECT refresh_forecast_error()");
  } catch (error) {
    console.error("refresh_forecast_error failed:", error instanceof Error ? error.message : "unknown error");
  }

  return {
    run_id: wrapper.run_id,
    kind: wrapper.kind,
    status: stats.status,
    parsed: parsedCount,
    inserted: stats.inserted,
    updated: stats.updated,
    unchanged: stats.unchanged,
    skipped: stats.skipped,
    rejected: problems.length,
  };
}
