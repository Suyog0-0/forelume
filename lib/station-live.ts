import { stations as configuredStations } from "../config/index.ts";
import { cached } from "./cache.ts";
import { logApiFailure } from "./diagnostics.ts";
import { getPool } from "./db.ts";
import { fetchMetar, type MetarReport } from "./sources/awc.ts";
import type { Observation, Station } from "../src/contracts";

export interface StationSnapshot {
  station: Pick<Station, "icao" | "name" | "lat" | "lon" | "elev_m">;
  observation: Observation | null;
  history: Array<{ report_time: string; receipt_time: string | null; temp_c: number | null }>;
  source: "awc-live" | "db-archive";
  checked_at: string;
}

const minutesSince = (timestamp: Date | string): number =>
  Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

let lastValidSnapshot: StationSnapshot | null = null;

export function normalizeLiveMetar(report: MetarReport, expectedIcao = "VNKT"): Observation | null {
  const icao = typeof report.icaoId === "string" ? report.icaoId.trim().toUpperCase() : "";
  if (icao !== expectedIcao || typeof report.reportTime !== "string" || typeof report.rawOb !== "string") return null;
  const rawMetar = report.rawOb.trim();
  const stationPattern = new RegExp(`^(?:(?:METAR|SPECI)\\s+(?:COR\\s+)?)?${expectedIcao}\\s`);
  if (!stationPattern.test(rawMetar)) return null;
  const reportDate = new Date(report.reportTime);
  if (Number.isNaN(reportDate.getTime())) return null;

  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v)
      ? v
      : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))
        ? Number(v)
        : null;
  const rawTemp = num(report.temp);
  const temp_c = rawTemp !== null && rawTemp >= -60 && rawTemp <= 60 ? Math.round(rawTemp) : null;
  const rawDew = num(report.dewp);
  const dewpoint_c = rawDew !== null && rawDew >= -80 && rawDew <= 60 ? Math.round(rawDew) : null;
  const rawWspd = num(report.wspd);
  const wind_speed_kt = rawWspd !== null && rawWspd >= 0 && rawWspd <= 200 ? Math.round(rawWspd) : null;
  const wind_variable = report.wdir === "VRB";
  const rawWdir = num(report.wdir);
  const wind_dir_deg = !wind_variable && rawWdir !== null && wind_speed_kt !== null && wind_speed_kt > 0 ? Math.round(rawWdir) : null;

  let visibility_m: number | null = null;
  let visibility_capped = false;
  if (typeof report.visib === "number" && Number.isFinite(report.visib)) {
    visibility_m = Math.round((report.visib * 1609.344) / 100) * 100;
  } else if (typeof report.visib === "string" && report.visib.endsWith("+")) {
    visibility_m = 10_000;
    visibility_capped = true;
  }

  const rawAltim = num(report.altim);
  const pressure_hpa = rawAltim !== null && rawAltim >= 850 && rawAltim <= 1100 ? Math.round(rawAltim) : null;
  const receiptDate =
    typeof report.receiptTime === "string" && !Number.isNaN(Date.parse(report.receiptTime))
      ? new Date(report.receiptTime).toISOString()
      : null;

  return {
    report_time: reportDate.toISOString(),
    temp_c,
    dewpoint_c,
    wind_dir_deg,
    wind_variable,
    wind_speed_kt,
    visibility_m,
    visibility_capped,
    pressure_hpa,
    weather_text: typeof report.wxString === "string" && report.wxString.trim() ? report.wxString.trim() : null,
    flight_category: typeof report.fltCat === "string" && report.fltCat.trim() ? report.fltCat.trim() : null,
    raw_metar: rawMetar,
    receipt_time: receiptDate,
  };
}

async function queryDbLatest(icao: string): Promise<{ station: StationSnapshot["station"]; observation: Observation; checked_at: string } | null> {
  const result = await getPool("reader").query(
    `SELECT s.icao, s.name, s.lat, s.lon, s.elev_m,
            o.report_time, o.temp_c, o.dewpoint_c, o.wind_dir_deg, o.wind_variable, o.wind_speed_kt,
            o.visibility_m, o.visibility_capped, o.pressure_hpa, o.weather_text, o.flight_category, o.raw_metar, o.receipt_time
     FROM observation o JOIN station s ON s.station_id = o.station_id
     WHERE s.icao = $1 AND o.report_time <= now() + interval '10 minutes'
     ORDER BY o.report_time DESC LIMIT 1`,
    [icao],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    station: { icao: row.icao, name: row.name, lat: row.lat, lon: row.lon, elev_m: row.elev_m },
    observation: {
      report_time: new Date(row.report_time).toISOString(),
      temp_c: row.temp_c,
      dewpoint_c: row.dewpoint_c,
      wind_dir_deg: row.wind_dir_deg,
      wind_variable: row.wind_variable,
      wind_speed_kt: row.wind_speed_kt,
      visibility_m: row.visibility_m,
      visibility_capped: row.visibility_capped,
      pressure_hpa: row.pressure_hpa,
      weather_text: row.weather_text,
      flight_category: row.flight_category,
      raw_metar: row.raw_metar,
      receipt_time: row.receipt_time ? new Date(row.receipt_time).toISOString() : null,
    },
    checked_at: new Date().toISOString(),
  };
}

async function queryDbHistory(
  icao: string,
  hours = 24,
): Promise<Array<{ report_time: string; receipt_time: string | null; temp_c: number | null }>> {
  const result = await getPool("reader").query(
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

/**
 * Canonical station observation snapshot shared by both Simple Weather (`/api/station-report`)
 * and Detailed Weather (`/api/latest`, `/api/station-report`) so both views agree on the
 * newest valid station observation, timestamp, and temperature.
 */
export async function getCanonicalStationSnapshot(
  icao = "VNKT",
  { forceRefresh = false }: { forceRefresh?: boolean } = {},
): Promise<{ snapshot: StationSnapshot; age_minutes: number | null; cacheState: "hit" | "stale" | "miss"; recoveredFromRuntime: boolean }> {
  const cleanIcao = icao.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(cleanIcao)) {
    throw new Error("Invalid station ICAO code");
  }
  const started = Date.now();
  const cfg = configuredStations.find((s) => s.icao === cleanIcao);
  const fallbackStation = cfg
    ? { icao: cfg.icao, name: cfg.name, lat: cfg.lat, lon: cfg.lon, elev_m: cfg.elev_m }
    : { icao: cleanIcao, name: cleanIcao, lat: 0, lon: 0, elev_m: 0 };

  try {
    const { value: snapshot, cacheState } = await cached<StationSnapshot>(
      `canonical-station:${cleanIcao}:24h`,
      async () => {
        const [liveResult, dbResult, dbHistoryResult] = await Promise.allSettled([
          fetchMetar(cleanIcao, 24, { timeoutMs: 4_500, maxAttempts: 2 }),
          queryDbLatest(cleanIcao),
          queryDbHistory(cleanIcao, 24),
        ]);

        let liveObsList: Observation[] = [];
        if (liveResult.status === "fulfilled" && liveResult.value.ok) {
          const deduped = new Map<string, Observation>();
          for (const item of liveResult.value.payload) {
            const parsed = normalizeLiveMetar(item, cleanIcao);
            if (parsed) deduped.set(parsed.report_time, parsed);
          }
          liveObsList = [...deduped.values()].sort((a, b) => a.report_time.localeCompare(b.report_time));
          if (!liveObsList.length) {
            logApiFailure("station-report-awc-empty", new Error(`AWC returned 0 parseable ${cleanIcao} reports`), started, { station: cleanIcao });
          }
        } else {
          const err =
            liveResult.status === "rejected"
              ? liveResult.reason
              : !liveResult.value.ok
                ? new Error(`AWC request failed (${liveResult.value.status}): ${liveResult.value.error}`)
                : new Error(`AWC returned unexpected payload (${liveResult.value.status})`);
          logApiFailure("station-report-awc", err, started, { station: cleanIcao });
        }

        const liveLatest = liveObsList.at(-1) ?? null;
        const dbLatest = dbResult.status === "fulfilled" ? dbResult.value : null;
        const dbHistory = dbHistoryResult.status === "fulfilled" ? dbHistoryResult.value : [];

        if (dbResult.status === "rejected") {
          logApiFailure("station-report-db", dbResult.reason, started, { station: icao });
        }

        // Choose strictly the newest valid observation between live AWC and PostgreSQL archive.
        const liveMs = liveLatest ? Date.parse(liveLatest.report_time) : -1;
        const dbMs = dbLatest ? Date.parse(dbLatest.observation.report_time) : -1;

        if (liveLatest && liveMs >= dbMs) {
          const next: StationSnapshot = {
            station: dbLatest?.station ?? fallbackStation,
            observation: liveLatest,
            history: liveObsList.map((obs) => ({
              report_time: obs.report_time,
              receipt_time: obs.receipt_time ?? null,
              temp_c: obs.temp_c,
            })),
            source: "awc-live",
            checked_at: new Date().toISOString(),
          };
          lastValidSnapshot = next;
          return next;
        }

        if (dbLatest) {
          const mergedHistory = dbHistory.length > 0
            ? dbHistory
            : [{ report_time: dbLatest.observation.report_time, receipt_time: dbLatest.observation.receipt_time ?? null, temp_c: dbLatest.observation.temp_c }];
          const next: StationSnapshot = {
            station: dbLatest.station,
            observation: dbLatest.observation,
            history: mergedHistory,
            source: "db-archive",
            checked_at: dbLatest.checked_at,
          };
          lastValidSnapshot = next;
          return next;
        }

        throw new Error(`Both live AWC feed and database archive failed to yield a ${cleanIcao} observation`);
      },
      { freshMs: 45_000, staleMs: 1_800_000, forceRefresh, refreshCooldownMs: 15_000, allowStaleOnError: true },
    );

    return {
      snapshot,
      age_minutes: snapshot.observation ? minutesSince(snapshot.observation.report_time) : null,
      cacheState,
      recoveredFromRuntime: false,
    };
  } catch (error) {
    if (lastValidSnapshot?.observation && lastValidSnapshot.station.icao === cleanIcao) {
      return {
        snapshot: lastValidSnapshot,
        age_minutes: minutesSince(lastValidSnapshot.observation.report_time),
        cacheState: "stale",
        recoveredFromRuntime: true,
      };
    }
    throw error;
  }
}
