import { stations as configuredStations } from "../config/index.ts";
import { cached } from "../lib/cache.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { getLatestObservation, getRecentStationObservations } from "../lib/queries.ts";
import { fetchMetar, type MetarReport } from "../lib/sources/awc.ts";
import type { Observation } from "../src/contracts";
import type { ApiHandler } from "./http";

const STATION_ICAO = "VNKT";
const stationConfig = configuredStations.find((station) => station.icao === STATION_ICAO);
if (!stationConfig) throw new Error(`Missing configured weather station ${STATION_ICAO}`);
const stationLocation = { icao: stationConfig.icao, name: stationConfig.name, lat: stationConfig.lat, lon: stationConfig.lon, elev_m: stationConfig.elev_m };

const minutesSince = (timestamp: string): number => Math.max(0, Math.round((Date.now() - Date.parse(timestamp)) / 60_000));

export function normalizeLiveMetar(report: MetarReport): Observation | null {
  const icao = typeof report.icaoId === "string" ? report.icaoId.trim().toUpperCase() : "";
  if (icao !== STATION_ICAO || typeof report.reportTime !== "string" || typeof report.rawOb !== "string") return null;
  const rawMetar = report.rawOb.trim();
  // Accept standard METAR, SPECI, corrected (COR), or prefixless VNKT raw strings returned by AWC.
  if (!/^(?:(?:METAR|SPECI)\s+(?:COR\s+)?)?VNKT\s/.test(rawMetar)) return null;
  const reportDate = new Date(report.reportTime);
  if (Number.isNaN(reportDate.getTime())) return null;

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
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
  const receiptDate = typeof report.receiptTime === "string" && !Number.isNaN(Date.parse(report.receiptTime)) ? new Date(report.receiptTime).toISOString() : null;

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

interface CachedStationSnapshot {
  station: typeof stationLocation;
  observation: Observation | null;
  history: Array<{ report_time: string; receipt_time: string | null; temp_c: number | null }>;
  source: "awc-live" | "db-archive";
  checked_at: string;
}

// Retains the most recent valid observation inside the runtime so transient empty upstream + DB blips never clear station data.
let lastValidSnapshot: CachedStationSnapshot | null = null;

const handler: ApiHandler = async (request, response) => {
  const started = Date.now();
  const forceRefresh = Boolean(request.query.refresh);
  const attemptedAt = new Date().toISOString();
  try {
    const { value: snapshot, cacheState } = await cached<CachedStationSnapshot>(
      "station-report:VNKT:24h",
      async () => {
        const [liveResult, dbResult, dbHistoryResult] = await Promise.allSettled([
          fetchMetar(STATION_ICAO, 24, { timeoutMs: 4_500, maxAttempts: 2 }),
          getLatestObservation(STATION_ICAO, { forceRefresh }),
          getRecentStationObservations(STATION_ICAO, 24),
        ]);

        if (liveResult.status === "fulfilled" && liveResult.value.ok) {
          const deduped = new Map<string, Observation>();
          for (const item of liveResult.value.payload) {
            const parsed = normalizeLiveMetar(item);
            if (parsed) deduped.set(parsed.report_time, parsed);
          }
          const sorted = [...deduped.values()].sort((a, b) => a.report_time.localeCompare(b.report_time));
          const latest = sorted.at(-1) ?? null;
          if (latest) {
            const liveSnapshot: CachedStationSnapshot = {
              station: stationLocation,
              observation: latest,
              history: sorted.map((obs) => ({
                report_time: obs.report_time,
                receipt_time: obs.receipt_time ?? null,
                temp_c: obs.temp_c,
              })),
              source: "awc-live",
              checked_at: new Date().toISOString(),
            };
            lastValidSnapshot = liveSnapshot;
            return liveSnapshot;
          }
          logApiFailure("station-report-awc-empty", new Error("AWC returned 0 parseable VNKT reports"), started, { station: STATION_ICAO, payloadCount: liveResult.value.payload.length });
        } else {
          const err = liveResult.status === "rejected"
            ? liveResult.reason
            : !liveResult.value.ok
              ? new Error(`AWC request failed (${liveResult.value.status}): ${liveResult.value.error}`)
              : new Error("AWC payload yielded no valid VNKT observation");
          logApiFailure("station-report-awc", err, started, { station: STATION_ICAO });
        }

        if (dbResult.status === "fulfilled" && dbResult.value) {
          const obs = dbResult.value.observation;
          const dbHistory = dbHistoryResult.status === "fulfilled" && dbHistoryResult.value.length > 0
            ? dbHistoryResult.value
            : [{ report_time: obs.report_time, receipt_time: obs.receipt_time ?? null, temp_c: obs.temp_c }];
          const dbSnapshot: CachedStationSnapshot = {
            station: {
              icao: dbResult.value.station.icao,
              name: dbResult.value.station.name,
              lat: dbResult.value.station.lat,
              lon: dbResult.value.station.lon,
              elev_m: dbResult.value.station.elev_m,
            },
            observation: obs,
            history: dbHistory,
            source: "db-archive",
            checked_at: dbResult.value.checked_at,
          };
          lastValidSnapshot = dbSnapshot;
          return dbSnapshot;
        }

        if (dbResult.status === "rejected") {
          logApiFailure("station-report-db", dbResult.reason, started, { station: STATION_ICAO });
        }

        // Never cache an empty snapshot when a previously valid observation exists; allow cached stale fallback or throw cleanly.
        throw new Error("Both live AWC feed and database archive failed to yield a station observation");
      },
      { freshMs: 60_000, staleMs: 1_800_000, forceRefresh, allowStaleOnError: true },
    );

    const ageMinutes = snapshot.observation ? minutesSince(snapshot.observation.report_time) : null;
    response.setHeader("Cache-Control", forceRefresh ? "no-store" : "public, max-age=15, s-maxage=60, stale-while-revalidate=180");
    return response.status(200).json({
      station: snapshot.station,
      observation: snapshot.observation,
      history: snapshot.history,
      source: snapshot.source,
      age_minutes: ageMinutes,
      checked_at: snapshot.checked_at,
      attempted_at: attemptedAt,
      status: !snapshot.observation ? "missing" : cacheState === "stale" ? "unavailable" : "available",
      ...(cacheState === "stale" ? { error: "Latest live check failed; showing the most recent valid station reading." } : {}),
    });
  } catch (error) {
    logApiFailure("station-report-check", error, started, { station: STATION_ICAO });
    if (lastValidSnapshot?.observation) {
      response.setHeader("Cache-Control", "no-store");
      return response.status(200).json({
        station: lastValidSnapshot.station,
        observation: lastValidSnapshot.observation,
        history: lastValidSnapshot.history,
        source: lastValidSnapshot.source,
        age_minutes: minutesSince(lastValidSnapshot.observation.report_time),
        checked_at: lastValidSnapshot.checked_at,
        attempted_at: attemptedAt,
        status: "unavailable",
        error: "Station feeds failed on the latest check; showing the last valid reading.",
      });
    }
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ error: "The station report could not be checked. The last displayed report is retained." });
  }
};
export default handler;