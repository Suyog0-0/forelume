import type { NepalWeatherResponse, StationReportResponse } from "./contracts";

export function mergeStationReport(weather: NepalWeatherResponse, report: StationReportResponse): NepalWeatherResponse {
  const prevObs = weather.station_report.observation;
  const nextObs = report.observation;

  if (!nextObs && prevObs) {
    return {
      ...weather,
      station_report: {
        ...weather.station_report,
        attempted_at: report.attempted_at ?? new Date().toISOString(),
        status: "unavailable",
        error: report.error ?? "No report was returned; the previously available report is retained.",
      },
    };
  }

  // Guard against replacing a newer observation (e.g. awc-live) with an older fallback observation.
  if (prevObs && nextObs) {
    const prevMs = Date.parse(prevObs.report_time);
    const nextMs = Date.parse(nextObs.report_time);
    if (Number.isFinite(prevMs) && Number.isFinite(nextMs) && nextMs < prevMs) {
      return {
        ...weather,
        station_report: {
          ...weather.station_report,
          attempted_at: report.attempted_at ?? new Date().toISOString(),
          status: report.status === "unavailable" ? "unavailable" : weather.station_report.status,
          ...(report.error ? { error: report.error } : {}),
        },
      };
    }
  }

  const mergedHistory =
    (report.history?.length ?? 0) <= 1 && (weather.station_report.history?.length ?? 0) > 1
      ? weather.station_report.history
      : report.history;

  return {
    ...weather,
    station_report: {
      ...report,
      ...(mergedHistory ? { history: mergedHistory } : {}),
    },
  };
}
