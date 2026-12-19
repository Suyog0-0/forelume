import { useCallback, useEffect, useRef, useState } from "react";
import { getCachedResponse, getNepalWeather, getStationReport, isAbortError } from "./api";
import type { NepalWeatherResponse, StationReportResponse } from "./contracts";

import { mergeStationReport } from "./stationReportMerge";

const LAST_REPORT_STORAGE_KEY = "forelume:vnkt:station-report:v1";

function loadPersistedReport(): StationReportResponse | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(LAST_REPORT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StationReportResponse;
    if (!parsed || !parsed.observation || typeof parsed.observation.report_time !== "string" || Number.isNaN(Date.parse(parsed.observation.report_time))) return null;
    if (parsed.observation.temp_c !== null && (typeof parsed.observation.temp_c !== "number" || !Number.isFinite(parsed.observation.temp_c))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function savePersistedReport(report: StationReportResponse): void {
  try {
    if (typeof window === "undefined" || !report.observation) return;
    window.localStorage.setItem(LAST_REPORT_STORAGE_KEY, JSON.stringify(report));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

// mergeStationReport imported from ./stationReportMerge

export function useNepalWeather(active: boolean) {
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(() => {
    const cachedWeather =
      getCachedResponse<NepalWeatherResponse>("nepal-weather:forecast")?.data ??
      getCachedResponse<NepalWeatherResponse>("nepal-weather:full")?.data ??
      null;
    if (!cachedWeather) return null;
    const cachedReport = getCachedResponse<StationReportResponse>("station-report")?.data ?? loadPersistedReport();
    return cachedReport ? mergeStationReport(cachedWeather, cachedReport) : cachedWeather;
  });
  const [loading, setLoading] = useState(() => !weather);
  const [weatherError, setWeatherError] = useState("");
  const [reportRefreshing, setReportRefreshing] = useState(false);
  const [reportRefreshError, setReportRefreshError] = useState("");
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const weatherRef = useRef<NepalWeatherResponse | null>(weather);
  const reportRefreshLock = useRef(false);
  const reportAttemptedRef = useRef(false);
  /** The airport has answered, or failed to, at least once; until then a missing report only means "not yet". */
  const [reportSettled, setReportSettled] = useState(false);
  const activeRef = useRef(active);
  const weatherRequest = useRef(0);
  const reportRequest = useRef(0);
  const weatherAbortRef = useRef<AbortController | null>(null);
  const reportAbortRef = useRef<AbortController | null>(null);
  activeRef.current = active;
  weatherRef.current = weather;

  const fetchReport = useCallback(async (forceRefresh: boolean) => {
    if (!activeRef.current || reportRefreshLock.current) return;
    reportAttemptedRef.current = true;
    reportAbortRef.current?.abort();
    const controller = new AbortController();
    reportAbortRef.current = controller;
    const requestId = ++reportRequest.current;
    reportRefreshLock.current = true;
    if (forceRefresh) {
      setLastAttemptAt(new Date().toISOString());
    }
    setReportRefreshing(true);
    setReportRefreshError("");
    try {
      const result = await getStationReport(forceRefresh, controller.signal);
      if (!activeRef.current || requestId !== reportRequest.current) return;
      if (result.observation) savePersistedReport(result);
      setWeather((current) => (current ? mergeStationReport(current, result) : current));
      if (result.error) setReportRefreshError(result.error);
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeRef.current && requestId === reportRequest.current) {
        const persisted = loadPersistedReport();
        setWeather((current) => {
          if (!current) return current;
          const base = current.station_report.observation
            ? current
            : persisted
              ? mergeStationReport(current, persisted)
              : current;
          return {
            ...base,
            station_report: {
              ...base.station_report,
              status: "unavailable",
              attempted_at: new Date().toISOString(),
              error: base.station_report.observation
                ? "The latest check failed. The previous station report is still shown."
                : "The station report could not be checked.",
            },
          };
        });
        const hasFallbackObs = Boolean(weatherRef.current?.station_report.observation || persisted?.observation);
        setReportRefreshError(
          hasFallbackObs
            ? "The latest check failed. The previous station report is still shown."
            : "The station report could not be checked. Try again when the connection is available.",
        );
      }
    } finally {
      reportRefreshLock.current = false;
      if (activeRef.current && requestId === reportRequest.current) { setReportRefreshing(false); setReportSettled(true); }
    }
  }, []);

  const reloadWeather = useCallback(async (force = false) => {
    if (!activeRef.current) return;
    weatherAbortRef.current?.abort();
    const controller = new AbortController();
    weatherAbortRef.current = controller;
    const requestId = ++weatherRequest.current;
    setLastAttemptAt(new Date().toISOString());
    if (!weatherRef.current || force) setLoading(true);
    setWeatherError("");
    try {
      const result = await getNepalWeather({ includeReport: false, fresh: force, signal: controller.signal });
      if (!activeRef.current || requestId !== weatherRequest.current) return;
      const existingReport =
        getCachedResponse<StationReportResponse>("station-report")?.data ??
        (weatherRef.current?.station_report.observation ? weatherRef.current.station_report : null) ??
        loadPersistedReport();
      setWeather(existingReport ? mergeStationReport(result, existingReport) : result);
      if (force) void fetchReport(true);
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeRef.current && requestId === weatherRequest.current) {
        setWeatherError("Forecast data could not be loaded. Please try again.");
      }
    } finally {
      if (activeRef.current && requestId === weatherRequest.current) setLoading(false);
    }
  }, [fetchReport]);

  useEffect(() => {
    if (!active) return;
    reportAttemptedRef.current = false;
    void reloadWeather(false);
    return () => {
      weatherRequest.current += 1;
      reportRequest.current += 1;
      reportRefreshLock.current = false;
      weatherAbortRef.current?.abort();
      reportAbortRef.current?.abort();
    };
  }, [active, reloadWeather]);

  // Fetch the 24h live station observation once per mount without clearing prior valid observations or looping.
  useEffect(() => {
    if (!active || !weather || reportAttemptedRef.current) return;
    if ((weather.station_report.history?.length ?? 0) > 0 && getCachedResponse("station-report")?.isFresh) { setReportSettled(true); return; }
    void fetchReport(false);
  }, [active, weather, fetchReport]);

  const ensureStationReport = useCallback(() => {
    if (!weatherRef.current) return;
    if (weatherRef.current.station_report.observation && getCachedResponse("station-report")?.isFresh) return;
    void fetchReport(false);
  }, [fetchReport]);

  const refreshStationReport = useCallback(() => fetchReport(true), [fetchReport]);

  return {
    weather,
    loading,
    weatherError,
    reportRefreshing,
    reportSettled,
    reportRefreshError,
    lastAttemptAt,
    refreshStationReport,
    ensureStationReport,
    reloadWeather: () => reloadWeather(true),
  };
}
