import { useCallback, useEffect, useRef, useState } from "react";
import { getNepalWeather, getStationReport } from "./api";
import type { NepalWeatherResponse } from "./contracts";

export function useNepalWeather(active: boolean) {
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const [reportRefreshing, setReportRefreshing] = useState(false);
  const [reportRefreshError, setReportRefreshError] = useState("");
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const weatherRef = useRef<NepalWeatherResponse | null>(null);
  const reportRefreshLock = useRef(false);
  const activeRef = useRef(active);
  const weatherRequest = useRef(0);
  const reportRequest = useRef(0);
  activeRef.current = active;
  weatherRef.current = weather;

  const reloadWeather = useCallback(async () => {
    if (!activeRef.current) return;
    const requestId = ++weatherRequest.current;
    setLastAttemptAt(new Date().toISOString());
    setLoading(true);
    setWeatherError("");
    try {
      const result = await getNepalWeather();
      if (activeRef.current && requestId === weatherRequest.current) {
        setWeather(result);
        setReportRefreshError("");
      }
    } catch {
      if (activeRef.current && requestId === weatherRequest.current) setWeatherError("Forecast data could not be loaded. Please try again.");
    } finally { if (activeRef.current && requestId === weatherRequest.current) setLoading(false); }
  }, []);

  useEffect(() => {
    if (!active) return;
    void reloadWeather();
    return () => { weatherRequest.current += 1; reportRequest.current += 1; };
  }, [active, reloadWeather]);

  const refreshStationReport = useCallback(async () => {
    if (!activeRef.current || reportRefreshLock.current) return;
    const requestId = ++reportRequest.current;
    reportRefreshLock.current = true;
    setReportRefreshing(true);
    setLastAttemptAt(new Date().toISOString());
    setReportRefreshError("");
    try {
      const result = await getStationReport();
      if (!activeRef.current || requestId !== reportRequest.current) return;
      setWeather((current) => {
        if (!current) return current;
        if (result.status === "missing" && current.station_report.observation) {
          return { ...current, station_report: { ...current.station_report, status: "unavailable", error: "No report was returned; the previously available report is retained." } };
        }
        return { ...current, station_report: { ...result } };
      });
    } catch {
      if (activeRef.current && requestId === reportRequest.current) {
        if (weatherRef.current?.station_report.observation) setReportRefreshError("The latest check failed. The previous station report is still shown.");
        else setReportRefreshError("The station report could not be checked. Try again when the connection is available.");
      }
    } finally { reportRefreshLock.current = false; if (activeRef.current && requestId === reportRequest.current) setReportRefreshing(false); }
  }, []);

  return { weather, loading, weatherError, reportRefreshing, reportRefreshError, lastAttemptAt, refreshStationReport, reloadWeather };
}
