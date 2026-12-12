import { fetchDhmAirportTemperature } from "../lib/sources/dhm.ts";
import { fetchMetar } from "../lib/sources/awc.ts";
import { getLatestAirportTemperature } from "../lib/queries.ts";
import type { ApiHandler } from "./http";

const MAX_AGE_MINUTES = 120;
const PAIR_WINDOW_MINUTES = 60;
const minutesSince = (timestamp: string): number => Math.max(0, Math.round((Date.now() - new Date(timestamp).getTime()) / 60_000));

async function fetchLiveAwcTemperature(): Promise<{ value_c: number; report_time: string } | null> {
  const result = await fetchMetar("VNKT", 2);
  if (!result.ok) throw new Error(`AWC live METAR request failed with status ${result.status}`);

  const reports = result.payload.flatMap((report) => {
    if (report.icaoId !== "VNKT" || typeof report.reportTime !== "string" || typeof report.rawOb !== "string") return [];
    if (!/^(?:METAR|SPECI)\s+VNKT\s/.test(report.rawOb.trim())) return [];
    const reportTime = new Date(report.reportTime);
    const value = typeof report.temp === "number" ? report.temp : typeof report.temp === "string" ? Number(report.temp) : NaN;
    if (Number.isNaN(reportTime.getTime()) || !Number.isFinite(value) || value < -90 || value > 60) return [];
    return [{ value_c: value, report_time: reportTime.toISOString() }];
  });

  return reports.sort((left, right) => right.report_time.localeCompare(left.report_time))[0] ?? null;
}

const handler: ApiHandler = async (request, response) => {
  const [dhmResult, liveAwcResult, storedAwcResult] = await Promise.allSettled([
    fetchDhmAirportTemperature(),
    fetchLiveAwcTemperature(),
    getLatestAirportTemperature("VNKT"),
  ]);

  if (dhmResult.status === "rejected") console.error("DHM report comparison source failed", dhmResult.reason);
  if (liveAwcResult.status === "rejected") console.error("AWC live report comparison source failed", liveAwcResult.reason);
  if (storedAwcResult.status === "rejected") console.error("AWC stored report comparison query failed", storedAwcResult.reason);

  const dhmObservation = dhmResult.status === "fulfilled" ? dhmResult.value : null;
  const liveAwcObservation = liveAwcResult.status === "fulfilled" ? liveAwcResult.value : null;
  const storedAwcObservation = storedAwcResult.status === "fulfilled" ? storedAwcResult.value : null;
  const awcObservation = liveAwcObservation ?? storedAwcObservation;
  const dhmAge = dhmObservation ? minutesSince(dhmObservation.report_time) : null;
  const awcAge = awcObservation ? minutesSince(awcObservation.report_time) : null;
  const dhmStatus = dhmResult.status === "rejected" ? "unavailable" : !dhmObservation ? "missing" : dhmAge !== null && dhmAge > MAX_AGE_MINUTES ? "stale" : "current";
  const awcUnavailable = liveAwcResult.status === "rejected" && storedAwcResult.status === "rejected";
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
  const checkedAt = new Date().toISOString();
  response.setHeader("Cache-Control", request.query.fresh ? "no-store" : "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  return response.status(200).json({
    dhm: { source: "DHM Nepal", station: dhmObservation?.station ?? "Kathmandu airport", value_c: dhmObservation?.value_c ?? null, report_time: dhmObservation?.report_time ?? null, age_minutes: dhmAge, status: dhmStatus },
    awc: { source: "NOAA AWC", station: "Tribhuvan International Airport (VNKT)", value_c: awcObservation?.value_c ?? null, report_time: awcObservation?.report_time ?? null, age_minutes: awcAge, status: awcStatus },
    status,
    time_delta_minutes: timeDelta,
    difference_c: difference,
    absolute_difference_c: difference === null ? null : Math.abs(difference),
    pair_window_minutes: PAIR_WINDOW_MINUTES,
    message,
    checked_at: checkedAt,
  });
};

export default handler;
