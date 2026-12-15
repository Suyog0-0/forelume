import { useCallback, useMemo, useRef, useState } from "react";
import { getWeatherAnalysis, getCachedResponse } from "../api";
import type { AnalysisStation, Variable, WeatherAnalysisResponse } from "../contracts";

interface ChartCacheEntry {
  data: WeatherAnalysisResponse;
  timestamp: number;
  params: ChartCacheKey;
}

interface ChartCacheKey {
  mode: "history" | "forecast" | "locations";
  variable: "temp" | "dew" | "wind";
  lead: number;
  icaos: string[];
  from: string;
  to: string;
  model?: string;
}

const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_SIZE = 50;

function getCacheKey(params: ChartCacheKey): string {
  return JSON.stringify(params);
}

function isCacheValid(entry: ChartCacheEntry): boolean {
  return Date.now() - entry.timestamp < CACHE_DURATION;
}

export function useChartCache() {
  const cacheRef = useRef<Map<string, ChartCacheEntry>>(new Map());
  const pendingRef = useRef<Map<string, Promise<WeatherAnalysisResponse>>>(new Map());

  const getCachedData = useCallback((key: ChartCacheKey): WeatherAnalysisResponse | null => {
    const cacheKey = getCacheKey(key);
    const entry = cacheRef.current.get(cacheKey);
    if (entry && isCacheValid(entry)) {
      return entry.data;
    }
    return null;
  }, []);

  const setCachedData = useCallback((key: ChartCacheKey, data: WeatherAnalysisResponse) => {
    const cacheKey = getCacheKey(key);
    if (cacheRef.current.size >= MAX_CACHE_SIZE) {
      const firstKey = cacheRef.current.keys().next().value;
      if (firstKey) cacheRef.current.delete(firstKey);
    }
    cacheRef.current.set(getCacheKey(key), { data, timestamp: Date.now(), params: key });
  }, []);

  const getData = useCallback(async (params: ChartCacheKey): Promise<WeatherAnalysisResponse> => {
    const cacheKey = getCacheKey(params);

    // Check local cache first
    const cached = getCachedData(params);
    if (cached) return cached;

    // Check global cache (from api.ts)
    const globalCacheKey = `/api/compare?${new URLSearchParams({
      mode: params.mode,
      variable: params.variable,
      icaos: params.icaos.join(","),
      from: new Date(params.from).toISOString(),
      to: new Date(params.to).toISOString(),
      lead: String(params.lead),
      ...(params.mode === "forecast" && params.model ? { model: params.model } : {}),
    })}`;
    const globalCached = getCachedResponse<WeatherAnalysisResponse>(globalCacheKey);
    if (globalCached) {
      setCachedData(params, globalCached.data);
      return globalCached.data;
    }

    // Check if request is already in flight
    const existingPromise = pendingRef.current.get(getCacheKey(params));
    if (existingPromise) return existingPromise;

    // Create new request
    const promise = (async () => {
      const start = new Date(params.from);
      const end = new Date(params.to);
      const paramsObj = new URLSearchParams({
        mode: params.mode,
        variable: params.variable,
        icaos: params.icaos.join(","),
        from: start.toISOString(),
        to: end.toISOString(),
        lead: String(params.lead),
      });

      if (params.mode === "forecast" && params.model) {
        paramsObj.set("model", params.model);
      }

      const cacheKey = `/api/compare?${paramsObj}`;
      const cached = getCachedResponse<WeatherAnalysisResponse>(cacheKey);
      if (cached) {
        setCachedData(params, cached.data);
        return cached.data;
      }

      const controller = new AbortController();
      const result = await getWeatherAnalysis(paramsObj, controller.signal);
      setCachedData(params, result);
      return result;
    })();

    pendingRef.current.set(getCacheKey(params), promise);

    try {
      const result = await promise;
      return result;
    } finally {
      pendingRef.current.delete(getCacheKey(params));
    }
  }, []);

  const clearCache = useCallback(() => {
    cacheRef.current.clear();
    pendingRef.current.clear();
  }, []);

  return {
    getData,
    clearCache,
    getCachedData,
  };
}