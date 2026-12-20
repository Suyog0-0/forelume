import { cached } from "../lib/cache.ts";
import { fetchDhmAirportTemperature, type DhmTemperatureObservation } from "../lib/sources/dhm.ts";
import { fetchMetar } from "../lib/sources/awc.ts";
import { getLatestAirportTemperature } from "../lib/queries.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest, isTruthyQueryFlag } from "../lib/security.ts";
import type { ApiHandler } from "./_http.ts";

const MAX_AGE_MINUTES = 120;
const PAIR_WINDOW_MINUTES = 60;
const minutesSince = (timestamp: string): number => Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

function parseFiniteTemp(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function fetchLiveAwcTemperature(): Promise<{ value_c: number; report_time: string } | null> {
  const result = await fetchMetar("VNKT", 2, { timeoutMs: 6_000, maxAttempts: 1 });
  if (!result.ok) throw new Error(`AWC live METAR request failed with status ${result.status}`);

  const reports = result.payload.flatMap((report) => {
    if (report.icaoId !== "VNKT" || typeof report.reportTime !== "string" || typeof report.rawOb !== "string") return [];
    if (!/^(?:(?:METAR|SPECI)\s+(?:COR\s+)?)?VNKT\s/.test(report.rawOb.trim())) return [];
    const reportTime = new Date(report.reportTime);
    const value = parseFiniteTemp(report.temp);
    if (Number.isNaN(reportTime.getTime()) || value === null || value < -90 || value > 60) return [];
    return [{ value_c: value, report_time: reportTime.toISOString() }];
  });

  return reports.sort((left, right) => right.report_time.localeCompare(left.report_time))[0] ?? null;
}

interface RawComparisonSnapshot {
  dhmObservation: DhmTemperatureObservation | null;
  dhmFailed: boolean;
  awcObservation: { value_c: number | null; report_time: string } | null;
  awcUnavailable: boolean;
  checkedAt: string;
}

function buildComparisonResponse(snapshot: RawComparisonSnapshot) {
  const { dhmObservation, dhmFailed, awcObservation, awcUnavailable, checkedAt } = snapshot;
  const dhmAge = dhmObservation ? minutesSince(dhmObservation.report_time) : null;
  const awcAge = awcObservation ? minutesSince(awcObservation.report_time) : null;
  const dhmStatus = dhmFailed ? "unavailable" : !dhmObservation ? "missing" : dhmAge !== null && dhmAge > MAX_AGE_MINUTES ? "stale" : "current";
  const awcStatus = awcUnavailable ? "unavailable" : !awcObservation || awcObservation.value_c === null ? "missing" : awcAge !== null && awcAge > MAX_AGE_MINUTES ? "stale" : "current";
  const timeDelta = dhmObservation && awcObservation
    ? Math.round(Math.abs(new Date(dhmObservation.report_time).getTime() - new Date(awcObservation.report_time).getTime()) / 60_000)
    : null;

  let status: "comparable" | "time-mismatch" | "stale-source" | "missing-source" | "source-error";
  let message: string | null = null;
  if (dhmStatus === "unavailable" || awcStatus === "unavailable") {
    status = "source-error";
    message = "A report source could not be reached. The comparison will retry automatically.";
  } else if (dhmStatus === "missing" || awcStatus === "missing") {
    status = "missing-source";
    message = "A current Kathmandu airport temperature report is missing from one or both sources.";
  } else if (dhmStatus === "stale" || awcStatus === "stale") {
    status = "stale-source";
    message = "At least one report is older than two hours, so no difference is calculated.";
  } else if (timeDelta !== null && timeDelta > PAIR_WINDOW_MINUTES) {
    status = "time-mismatch";
    message = `The reports are ${timeDelta} minutes apart; a difference is shown only for reports within ${PAIR_WINDOW_MINUTES} minutes.`;
  } else {
    status = "comparable";
  }

  let difference: number | null = null;
  if (status === "comparable" && dhmObservation !== null && awcObservation !== null && awcObservation.value_c !== null) {
    difference = dhmObservation.value_c - awcObservation.value_c;
  }

  return {
    dhm: { source: "DHM Nepal" as const, station: dhmObservation?.station ?? "Kathmandu airport", value_c: dhmObservation?.value_c ?? null, report_time: dhmObservation?.report_time ?? null, age_minutes: dhmAge, status: dhmStatus },
    awc: { source: "NOAA AWC" as const, station: "Tribhuvan International Airport (VNKT)", value_c: awcObservation?.value_c ?? null, report_time: awcObservation?.report_time ?? null, age_minutes: awcAge, status: awcStatus },
    status,
    time_delta_minutes: timeDelta,
    difference_c: difference,
    absolute_difference_c: difference === null ? null : Math.abs(difference),
    pair_window_minutes: PAIR_WINDOW_MINUTES,
    message,
    checked_at: checkedAt,
  };
}

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "report-comparison", limit: 30, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  const forceRefresh = isTruthyQueryFlag(request.query.fresh);
  try {
    const { value: snapshot } = await cached<RawComparisonSnapshot>(
      "report-comparison:VNKT",
      async () => {
        const [dhmResult, liveAwcResult, storedAwcResult] = await Promise.allSettled([
          fetchDhmAirportTemperature(),
          fetchLiveAwcTemperature(),
          getLatestAirportTemperature("VNKT"),
        ]);

        if (dhmResult.status === "rejected") logApiFailure("report-comparison-dhm", dhmResult.reason, startedAt, { station: "VNKT" });
        if (liveAwcResult.status === "rejected") logApiFailure("report-comparison-awc-live", liveAwcResult.reason, startedAt, { station: "VNKT" });
        if (storedAwcResult.status === "rejected") logApiFailure("report-comparison-awc-db", storedAwcResult.reason, startedAt, { station: "VNKT" });

        const dhmObservation = dhmResult.status === "fulfilled" ? dhmResult.value : null;
        const liveAwcObservation = liveAwcResult.status === "fulfilled" ? liveAwcResult.value : null;
        const storedAwcObservation = storedAwcResult.status === "fulfilled" ? storedAwcResult.value : null;
        return {
          dhmObservation,
          dhmFailed: dhmResult.status === "rejected",
          awcObservation: liveAwcObservation ?? storedAwcObservation,
          awcUnavailable: liveAwcResult.status === "rejected" && storedAwcResult.status === "rejected",
          checkedAt: new Date().toISOString(),
        };
      },
      { freshMs: 120_000, staleMs: 600_000, forceRefresh, refreshCooldownMs: 15_000, allowStaleOnError: true },
    );

    response.setHeader("Cache-Control", forceRefresh ? "no-store" : "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
    return response.status(200).json(buildComparisonResponse(snapshot));
  } catch (error) {
    logApiFailure("report-comparison", error, startedAt, { station: "VNKT" });
    response.setHeader("Cache-Control", "no-store");
    return response.status(503).json({ error: "Report comparison is temporarily unavailable" });
  }
};

export default handler;
