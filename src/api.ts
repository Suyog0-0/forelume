import type { AnalysisStation, CompareResponse, HealthResponse, LatestResponse, NepalWeatherResponse, OpsResponse, ReportComparisonResponse, ScoreboardResponse, SourcePerformanceResponse, StationReportResponse, Variable, WeatherAnalysisResponse } from "./contracts";

interface CacheEntry<T> {
  data: T;
  freshUntil: number;
  staleUntil: number;
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  controller: AbortController;
  subscribers: number;
}

export interface RequestOptions extends RequestInit {
  freshMs?: number;
  staleMs?: number;
  force?: boolean;
  cacheKey?: string;
}

const MAX_CACHE_ENTRIES = 100;
const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, InFlightEntry<unknown>>();

function pruneCache(): void {
  if (responseCache.size < MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of responseCache) {
    if (entry.staleUntil <= now) responseCache.delete(key);
  }
  while (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest === undefined) break;
    responseCache.delete(oldest);
  }
}

function storeInCache<T>(key: string, data: T, freshMs: number, staleMs: number): T {
  if (freshMs <= 0 && staleMs <= 0) return data;
  const now = Date.now();
  pruneCache();
  responseCache.delete(key);
  responseCache.set(key, {
    data,
    freshUntil: now + Math.max(0, freshMs),
    staleUntil: now + Math.max(freshMs, staleMs),
  });
  return data;
}

export function getCachedResponse<T>(key: string): { data: T; isFresh: boolean } | null {
  const entry = responseCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  const now = Date.now();
  if (now >= entry.staleUntil) {
    responseCache.delete(key);
    return null;
  }
  return { data: entry.data, isFresh: now < entry.freshUntil };
}

function startFetch<T>(inFlightKey: string, storeKey: string, path: string, options: RequestOptions): InFlightEntry<T> {
  const existing = inFlight.get(inFlightKey) as InFlightEntry<T> | undefined;
  if (existing) return existing;

  const controller = new AbortController();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  const { freshMs = 0, staleMs = 0, force: _force, cacheKey: _cacheKey, signal: _signal, ...fetchOptions } = options;

  const promise = fetch(path, { ...fetchOptions, headers, signal: controller.signal })
    .then(async (response) => {
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) throw new Error("API returned a non-JSON response");
      const payload = await response.json() as T | { error?: string };
      if (!response.ok) {
        throw new Error(typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string" ? payload.error : `API error ${response.status}`);
      }
      return storeInCache(storeKey, payload as T, freshMs, staleMs);
    })
    .finally(() => {
      if (inFlight.get(inFlightKey)?.promise === promise) inFlight.delete(inFlightKey);
    });

  const entry: InFlightEntry<T> = { promise, controller, subscribers: 0 };
  inFlight.set(inFlightKey, entry as InFlightEntry<unknown>);
  return entry;
}

function withCancellation<T>(entry: InFlightEntry<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return entry.promise;
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  entry.subscribers += 1;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      entry.subscribers -= 1;
      // Delay abort by one microtask so StrictMode immediate remounts reuse the request.
      queueMicrotask(() => {
        if (entry.subscribers <= 0) entry.controller.abort();
      });
      reject(new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    entry.promise.then(
      (value) => { cleanup(); entry.subscribers -= 1; resolve(value); },
      (error) => { cleanup(); entry.subscribers -= 1; reject(error); },
    );
  });
}

function get<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const key = options.cacheKey ?? path;
  const freshMs = options.freshMs ?? 0;
  const staleMs = options.staleMs ?? freshMs;

  if (!options.force && (freshMs > 0 || staleMs > 0)) {
    const cached = getCachedResponse<T>(key);
    if (cached) {
      if (!cached.isFresh && !inFlight.has(key)) {
        void startFetch<T>(key, key, path, { ...options, freshMs, staleMs }).promise.catch(() => undefined);
      }
      return Promise.resolve(cached.data);
    }
  }

  const inFlightKey = options.force ? `${key}::force` : key;
  const entry = startFetch<T>(inFlightKey, key, path, { ...options, freshMs, staleMs });
  return withCancellation(entry, options.signal ?? undefined);
}

export const isAbortError = (error: unknown): boolean => error instanceof DOMException && error.name === "AbortError";

export const getLatest = (icao = "VNKT", refresh = false, signal?: AbortSignal): Promise<LatestResponse> => {
  const query = new URLSearchParams({ icao });
  if (refresh) query.set("refresh", String(Date.now()));
  return get(`/api/latest?${query}`, {
    cacheKey: `latest:${icao}`,
    freshMs: 25_000,
    staleMs: 900_000,
    force: refresh,
    cache: refresh ? "no-store" : "default",
    signal,
  });
};

export const getCompare = (variable: Variable, lead: number, hours: number, signal?: AbortSignal): Promise<CompareResponse> =>
  get(`/api/compare?${new URLSearchParams({ variable, lead: String(lead), hours: String(hours) })}`, {
    freshMs: 60_000,
    staleMs: 300_000,
    signal,
  });

export const getScoreboard = (variable: Variable, signal?: AbortSignal): Promise<ScoreboardResponse> =>
  get(`/api/scoreboard?${new URLSearchParams({ variable })}`, {
    freshMs: 60_000,
    staleMs: 300_000,
    signal,
  });

export const getOps = (signal?: AbortSignal): Promise<OpsResponse> =>
  get("/api/ops", { freshMs: 25_000, staleMs: 120_000, signal });

export const getHealth = (signal?: AbortSignal): Promise<HealthResponse> =>
  get("/api/health", { signal });

export const getReportComparison = (refresh = false, signal?: AbortSignal): Promise<ReportComparisonResponse> =>
  get(refresh ? `/api/report-comparison?fresh=${Date.now()}` : "/api/report-comparison", {
    cacheKey: "report-comparison",
    freshMs: 120_000,
    staleMs: 600_000,
    force: refresh,
    cache: refresh ? "no-store" : "default",
    signal,
  });

export const getStations = (signal?: AbortSignal): Promise<{ stations: AnalysisStation[] }> =>
  get("/api/stations", { freshMs: 300_000, staleMs: 1_800_000, signal });

export const getWeatherAnalysis = (params: URLSearchParams, signal?: AbortSignal): Promise<WeatherAnalysisResponse> =>
  get(`/api/compare?${params}`, { freshMs: 60_000, staleMs: 300_000, signal });

export const getNepalWeather = (options: { includeReport?: boolean; fresh?: boolean; signal?: AbortSignal } = {}): Promise<NepalWeatherResponse> => {
  const params = new URLSearchParams();
  if (options.includeReport === false) params.set("include_report", "0");
  if (options.fresh) params.set("fresh", String(Date.now()));
  const suffix = params.toString();
  return get(`/api/nepal-weather${suffix ? `?${suffix}` : ""}`, {
    cacheKey: options.includeReport === false ? "nepal-weather:forecast" : "nepal-weather:full",
    freshMs: 120_000,
    staleMs: 600_000,
    force: Boolean(options.fresh),
    cache: options.fresh ? "no-store" : "default",
    signal: options.signal,
  });
};

export const getStationReport = (refresh = true, signal?: AbortSignal): Promise<StationReportResponse> =>
  get(refresh ? `/api/station-report?refresh=${Date.now()}` : "/api/station-report", {
    cacheKey: "station-report",
    freshMs: 30_000,
    staleMs: 900_000,
    force: refresh,
    cache: refresh ? "no-store" : "default",
    signal,
  });

export const getSourcePerformance = (period: 1 | 7 | 30, lead: 6 | 12 | 24 | 48, signal?: AbortSignal): Promise<SourcePerformanceResponse> =>
  get(`/api/source-performance?${new URLSearchParams({ period: String(period), lead: String(lead) })}`, {
    freshMs: 60_000,
    staleMs: 300_000,
    signal,
  });
