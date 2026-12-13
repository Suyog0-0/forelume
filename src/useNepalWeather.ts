import { useCallback, useEffect, useRef, useState } from "react";
import { getCachedResponse, getNepalWeather, getStationReport, isAbortError } from "./api";
import type { NepalWeatherResponse, StationReportResponse } from "./contracts";

function mergeStationReport(weather: NepalWeatherResponse, report: StationReportResponse): NepalWeatherResponse {
  if (report.status === "missing" && weather.station_report.observation) {
    return {
      ...weather,
      station_report: {
        ...weather.station_report,
        status: "unavailable",
        error: "No report was returned; the previously available report is retained.",
      },
    };
  }
  return { ...weather, station_report: { ...report } };
}

export function useNepalWeather(active: boolean) {
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(() => {
    const cachedWeather = getCachedResponse<NepalWeatherResponse>("nepal-weather:forecast")?.data
      ?? getCachedResponse<NepalWeatherResponse>("nepal-weather:full")?.data
      ?? null;
    if (!cachedWeather) return null;
    const cachedReport = getCachedResponse<StationReportResponse>("station-report")?.data;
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
      setWeather((current) => (current ? mergeStationReport(current, result) : current));
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeRef.current && requestId === reportRequest.current) {
        setWeather((current) =>
          current
            ? {
                ...current,
                station_report: {
                  ...current.station_report,
                  status: "unavailable",
                  error: current.station_report.observation
                    ? "The latest check failed. The previous station report is still shown."
                    : "The station report could not be checked.",
                },
              }
            : current,
        );
        if (weatherRef.current?.station_report.observation) {
          setReportRefreshError("The latest check failed. The previous station report is still shown.");
        } else {
          setReportRefreshError("The station report could not be checked. Try again when the connection is available.");
        }
      }
    } finally {
      reportRefreshLock.current = false;
      if (activeRef.current && requestId === reportRequest.current) setReportRefreshing(false);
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
      const cachedReport = getCachedResponse<StationReportResponse>("station-report")?.data;
      setWeather(cachedReport ? mergeStationReport(result, cachedReport) : result);
      setReportRefreshError("");
    } catch (error) {
      if (isAbortError(error)) return;
      if (activeRef.current && requestId === weatherRequest.current) {
        setWeatherError("Forecast data could not be loaded. Please try again.");
      }
    } finally {
      if (activeRef.current && requestId === weatherRequest.current) setLoading(false);
    }
  }, []);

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

  // Fetch the 24h live station observation once per mount (after forecast loads or from cache) without looping on empty/failed results.
  useEffect(() => {
    if (!active || !weather || reportAttemptedRef.current) return;
    if ((weather.station_report.history?.length ?? 0) > 0 && getCachedResponse("station-report")?.isFresh) return;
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
    reportRefreshError,
    lastAttemptAt,
    refreshStationReport,
    ensureStationReport,
    reloadWeather: () => reloadWeather(true),
  };
}
