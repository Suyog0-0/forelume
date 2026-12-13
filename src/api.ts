import type { AnalysisStation, CompareResponse, HealthResponse, LatestResponse, NepalWeatherResponse, OpsResponse, ReportComparisonResponse, ScoreboardResponse, SourcePerformanceResponse, StationReportResponse, Variable, WeatherAnalysisResponse } from "./contracts";

const inFlight = new Map<string, Promise<unknown>>();

function get<T>(path: string, options: RequestInit = {}): Promise<T> {
  const existing = inFlight.get(path);
  if (existing) return existing as Promise<T>;
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const request = fetch(path, { ...options, headers }).then(async (response) => {
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) throw new Error("API returned a non-JSON response");
    const payload = await response.json() as T | { error?: string };
    if (!response.ok) throw new Error(typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string" ? payload.error : `API error ${response.status}`);
    return payload as T;
  });
  inFlight.set(path, request);
  void request.finally(() => { if (inFlight.get(path) === request) inFlight.delete(path); }).catch(() => undefined);
  return request;
}

export const getLatest = (icao = "VNKT"): Promise<LatestResponse> => get(`/api/latest?${new URLSearchParams({ icao })}`);
export const getCompare = (variable: Variable, lead: number, hours: number): Promise<CompareResponse> =>
  get(`/api/compare?${new URLSearchParams({ variable, lead: String(lead), hours: String(hours) })}`);
export const getScoreboard = (variable: Variable): Promise<ScoreboardResponse> =>
  get(`/api/scoreboard?${new URLSearchParams({ variable })}`);
export const getOps = (): Promise<OpsResponse> => get("/api/ops");
export const getHealth = (): Promise<HealthResponse> => get("/api/health");
export const getReportComparison = (refresh = false): Promise<ReportComparisonResponse> => get(refresh ? `/api/report-comparison?fresh=${Date.now()}` : "/api/report-comparison");
export const getStations = (): Promise<{ stations: AnalysisStation[] }> => get("/api/stations");
export const getWeatherAnalysis = (params: URLSearchParams): Promise<WeatherAnalysisResponse> => get(`/api/compare?${params}`);
export const getNepalWeather = (): Promise<NepalWeatherResponse> => get("/api/nepal-weather");
export const getStationReport = (): Promise<StationReportResponse> => get(`/api/station-report?refresh=${Date.now()}`, { cache: "no-store" });
export const getSourcePerformance = (period: 1 | 7 | 30, lead: 6 | 12 | 24 | 48): Promise<SourcePerformanceResponse> =>
  get(`/api/source-performance?${new URLSearchParams({ period: String(period), lead: String(lead) })}`);
