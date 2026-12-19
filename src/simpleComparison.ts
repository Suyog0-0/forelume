import type { NepalWeatherResponse } from "./contracts";

export type FreshnessLevel = "Recent" | "Getting old" | "Outdated" | "Very outdated" | "Time unavailable";

export interface ComparisonPoint {
  timeMs: number;
  iso: string;
  label: string;
  forecast_c: number | null;
  observed_c: number | null;
  observed_iso: string | null;
  receipt_iso: string | null;
  is_future: boolean;
  is_latest_obs: boolean;
}

export interface ComparisonSummary {
  series: ComparisonPoint[];
  latestObs: {
    temp_c: number | null;
    report_time: string;
    receipt_time: string | null;
    age_minutes: number;
    retrieved_at: string | null;
    retrieval_age_minutes: number | null;
    freshness: { label: FreshnessLevel; tone: "ok" | "accent" | "warn" | "danger" | "neutral" };
    source: "awc-live" | "db-archive";
  } | null;
  forecastInfo: {
    temp_c: number | null;
    valid_time: string | null;
    retrieved_at: string;
    retrieval_age_minutes: number;
    model_update_published: false;
  };
  currentDiff: {
    obs_temp_c: number;
    forecast_temp_c: number;
    diff_c: number; // forecast - obs
    abs_diff_c: number;
    obs_time: string;
    forecast_time: string;
    time_gap_minutes: number;
  } | null;
  consistency: {
    matched_count: number;
    mean_abs_diff_c: number | null;
    mean_signed_diff_c: number | null;
    within_2c_pct: number | null;
    period_hours: number;
    /** The matched hours behind these figures, oldest first. */
    pairs: Array<{ ms: number; obs_c: number; forecast_c: number }>;
  };
  latestObsIso: string | null;
  nowMarkerIso: string;
}

export function parseNptIso(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return Number.NaN;
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed) ? trimmed : `${trimmed}+05:45`;
  return Date.parse(normalized);
}

export function nptDateKey(ms: number): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
}

export function formatRelativeMinutes(minutes: number | null, zeroLabel = "Just now"): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "Time unavailable";
  if (minutes < 1) return zeroLabel;
  if (minutes === 1) return "1 minute ago";
  if (minutes < 60) return `${Math.round(minutes)} minutes ago`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours < 6 && mins > 0) return `${hours} ${hours === 1 ? "hour" : "hours"} ${mins} min ago`;
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

export function classifyReportFreshness(ageMinutes: number | null): { label: FreshnessLevel; tone: "ok" | "accent" | "warn" | "danger" | "neutral" } {
  if (ageMinutes === null || !Number.isFinite(ageMinutes)) return { label: "Time unavailable", tone: "neutral" };
  if (ageMinutes <= 45) return { label: "Recent", tone: "ok" };
  if (ageMinutes <= 90) return { label: "Getting old", tone: "accent" };
  if (ageMinutes <= 180) return { label: "Outdated", tone: "warn" };
  return { label: "Very outdated", tone: "danger" };
}

const formatChartTime = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });

export function buildSimpleComparison(weather: NepalWeatherResponse, nowMs = Date.now()): ComparisonSummary {
  const windowStart = nowMs - 24 * 3_600_000;
  const windowEnd = nowMs + 24 * 3_600_000;

  const omTimes = weather.forecast.hourly.time ?? [];
  const omTemps = weather.forecast.hourly.temperature_2m ?? [];
  const forecastPoints: Array<{ ms: number; iso: string; temp: number }> = [];
  for (let i = 0; i < omTimes.length; i++) {
    const rawTime = omTimes[i];
    const rawTemp = omTemps[i];
    if (typeof rawTime !== "string" || typeof rawTemp !== "number" || !Number.isFinite(rawTemp)) continue;
    const ms = parseNptIso(rawTime);
    if (!Number.isFinite(ms) || ms < windowStart || ms > windowEnd) continue;
    forecastPoints.push({ ms, iso: new Date(ms).toISOString(), temp: rawTemp });
  }

  const rawHistory = weather.station_report.history ?? [];
  const obsPoints: Array<{ ms: number; iso: string; receiptIso: string | null; temp: number | null }> = [];
  for (const item of rawHistory) {
    const ms = parseNptIso(item.report_time);
    if (!Number.isFinite(ms) || ms < windowStart || ms > nowMs + 600_000) continue;
    obsPoints.push({
      ms,
      iso: new Date(ms).toISOString(),
      receiptIso: item.receipt_time ?? null,
      temp: typeof item.temp_c === "number" && Number.isFinite(item.temp_c) ? item.temp_c : null,
    });
  }
  obsPoints.sort((a, b) => a.ms - b.ms);

  // Also ensure the latest observation is represented if history was sparse
  const latestRawObs = weather.station_report.observation;
  const latestObsMs = latestRawObs ? parseNptIso(latestRawObs.report_time) : Number.NaN;
  const latestObsIsoValid = Number.isFinite(latestObsMs) ? new Date(latestObsMs).toISOString() : null;

  // Build unified series keyed by rounded minute so both forecast (:00 NPT) and METAR (:15/:45 NPT) appear cleanly
  const byTime = new Map<number, ComparisonPoint>();
  const ensurePoint = (ms: number): ComparisonPoint => {
    const existing = byTime.get(ms);
    if (existing) return existing;
    const point: ComparisonPoint = {
      timeMs: ms,
      iso: new Date(ms).toISOString(),
      label: formatChartTime(ms),
      forecast_c: null,
      observed_c: null,
      observed_iso: null,
      receipt_iso: null,
      is_future: ms > nowMs,
      is_latest_obs: false,
    };
    byTime.set(ms, point);
    return point;
  };

  for (const fc of forecastPoints) {
    const p = ensurePoint(fc.ms);
    p.forecast_c = fc.temp;
  }

  for (const obs of obsPoints) {
    const p = ensurePoint(obs.ms);
    p.observed_c = obs.temp;
    p.observed_iso = obs.iso;
    p.receipt_iso = obs.receiptIso;
    p.is_latest_obs = latestObsIsoValid !== null && obs.iso === latestObsIsoValid;
  }

  const series = [...byTime.values()].sort((a, b) => a.timeMs - b.timeMs);

  // Latest observation summary
  let latestObs: ComparisonSummary["latestObs"] = null;
  if (latestRawObs && Number.isFinite(latestObsMs)) {
    const ageMin = Math.max(0, Math.round((nowMs - latestObsMs) / 60_000));
    const checkedMs = weather.station_report.checked_at ? parseNptIso(weather.station_report.checked_at) : Number.NaN;
    const retrievalAge = Number.isFinite(checkedMs) ? Math.max(0, Math.round((nowMs - checkedMs) / 60_000)) : null;
    latestObs = {
      temp_c: latestRawObs.temp_c,
      report_time: new Date(latestObsMs).toISOString(),
      receipt_time: latestRawObs.receipt_time ?? null,
      age_minutes: ageMin,
      retrieved_at: weather.station_report.checked_at,
      retrieval_age_minutes: retrievalAge,
      freshness: classifyReportFreshness(ageMin),
      source: weather.station_report.source ?? "db-archive",
    };
  }

  // Nearest forecast valid time to now
  const retrievedMs = parseNptIso(weather.forecast_retrieved_at);
  const retrievalAgeMin = Number.isFinite(retrievedMs) ? Math.max(0, Math.round((nowMs - retrievedMs) / 60_000)) : 0;
  const currentTimeStr = typeof weather.forecast.current.time === "string" ? weather.forecast.current.time : null;
  const currentTempVal = typeof weather.forecast.current.temperature_2m === "number" && Number.isFinite(weather.forecast.current.temperature_2m)
    ? weather.forecast.current.temperature_2m
    : null;
  const currentValidMs = currentTimeStr ? parseNptIso(currentTimeStr) : Number.NaN;
  const nearestFutureFc = forecastPoints.find((fc) => fc.ms >= nowMs - 30 * 60_000) ?? forecastPoints.at(-1) ?? null;

  const forecastInfo: ComparisonSummary["forecastInfo"] = {
    temp_c: currentTempVal ?? nearestFutureFc?.temp ?? null,
    valid_time: Number.isFinite(currentValidMs) ? new Date(currentValidMs).toISOString() : nearestFutureFc?.iso ?? null,
    retrieved_at: weather.forecast_retrieved_at,
    retrieval_age_minutes: retrievalAgeMin,
    model_update_published: false,
  };

  // Current aligned temperature difference: match latestObs against nearest Open-Meteo hourly point within ±30 min
  let currentDiff: ComparisonSummary["currentDiff"] = null;
  if (latestObs && latestObs.temp_c !== null) {
    let bestFc: { ms: number; iso: string; temp: number } | null = null;
    let bestGap = Infinity;
    for (const fc of forecastPoints) {
      const gap = Math.abs(fc.ms - latestObsMs);
      if (gap <= 30 * 60_000 && gap < bestGap) {
        bestGap = gap;
        bestFc = fc;
      }
    }
    if (bestFc) {
      const diff = Number((bestFc.temp - latestObs.temp_c).toFixed(1));
      currentDiff = {
        obs_temp_c: latestObs.temp_c,
        forecast_temp_c: bestFc.temp,
        diff_c: diff,
        abs_diff_c: Math.abs(diff),
        obs_time: latestObs.report_time,
        forecast_time: bestFc.iso,
        time_gap_minutes: Math.round(bestGap / 60_000),
      };
    }
  }

  // Consistency over past 24h: match each past forecast hour with nearest AWC observation within ±20 min
  const absDiffs: number[] = [];
  const signedDiffs: number[] = [];
  const pairs: ComparisonSummary["consistency"]["pairs"] = [];
  const usedObs = new Set<string>();
  for (const fc of forecastPoints) {
    if (fc.ms > nowMs + 15 * 60_000) continue;
    let bestObs: { iso: string; temp: number; gap: number } | null = null;
    for (const obs of obsPoints) {
      if (obs.temp === null || usedObs.has(obs.iso)) continue;
      const gap = Math.abs(obs.ms - fc.ms);
      if (gap <= 20 * 60_000 && (!bestObs || gap < bestObs.gap)) {
        bestObs = { iso: obs.iso, temp: obs.temp, gap };
      }
    }
    if (bestObs) {
      usedObs.add(bestObs.iso);
      const signed = fc.temp - bestObs.temp;
      signedDiffs.push(signed);
      absDiffs.push(Math.abs(signed));
      pairs.push({ ms: fc.ms, obs_c: bestObs.temp, forecast_c: fc.temp });
    }
  }

  const matchedCount = absDiffs.length;
  const meanAbs = matchedCount >= 3 ? Number((absDiffs.reduce((s, v) => s + v, 0) / matchedCount).toFixed(1)) : null;
  const meanSigned = matchedCount >= 3 ? Number((signedDiffs.reduce((s, v) => s + v, 0) / matchedCount).toFixed(1)) : null;
  const within2c = matchedCount >= 6 ? Math.round((absDiffs.filter((d) => d <= 2.0).length / matchedCount) * 100) : null;

  // Closest point in series to now for reference line
  const nowMarker = series.reduce<ComparisonPoint | null>(
    (best, p) => (!best || Math.abs(p.timeMs - nowMs) < Math.abs(best.timeMs - nowMs) ? p : best),
    null,
  );

  return {
    series,
    latestObs,
    forecastInfo,
    currentDiff,
    consistency: {
      matched_count: matchedCount,
      mean_abs_diff_c: meanAbs,
      mean_signed_diff_c: meanSigned,
      within_2c_pct: within2c,
      period_hours: 24,
      pairs,
    },
    latestObsIso: latestObsIsoValid,
    nowMarkerIso: nowMarker?.iso ?? new Date(nowMs).toISOString(),
  };
}
