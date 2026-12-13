import type { Observation } from "./contracts";
import { classifyReportFreshness, formatRelativeMinutes } from "./simpleComparison.ts";

export const roundWholeTemp = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;

export const roundPreciseTemp = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? Number(value.toFixed(1)) : null;

export const formatTempWhole = (value: number | null | undefined): string => {
  const n = roundWholeTemp(value);
  return n === null ? "—" : `${n}°C`;
};

export const formatTempPrecise = (value: number | null | undefined): string => {
  const n = roundPreciseTemp(value);
  return n === null ? "—" : `${n.toFixed(1)}°C`;
};

/**
 * Picks whichever observation carries a strictly newer valid `report_time`,
 * preventing an older cached/DB record from overriding a fresher live report.
 */
export function pickNewestObservation(a: Observation | null | undefined, b: Observation | null | undefined): Observation | null {
  if (!a && !b) return null;
  if (!a) return b ?? null;
  if (!b) return a;
  const aMs = Date.parse(a.report_time);
  const bMs = Date.parse(b.report_time);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs > aMs ? b : a;
}

export interface CanonicalHeroReading {
  tempWhole: number | null;
  sourceKind: "airport" | "forecast" | "unavailable";
  sourceBadgeLabel: string;
  ageMinutes: number | null;
  freshness: { label: string; tone: "ok" | "accent" | "warn" | "danger" | "neutral" };
  modelEstimateWhole: number | null;
}

/**
 * Shared canonical hero reading used by Simple Weather so the top temperature
 * matches Detailed Weather's airport observation whenever a valid airport report exists,
 * while transparently displaying the Open-Meteo current model estimate alongside it.
 */
export function resolveCanonicalHeroReading(input: {
  stationObservation: Observation | null | undefined;
  forecastCurrentTemp: number | null | undefined;
  nowMs?: number;
}): CanonicalHeroReading {
  const now = input.nowMs ?? Date.now();
  const obs = input.stationObservation ?? null;
  const modelEstimateWhole = roundWholeTemp(input.forecastCurrentTemp);
  const obsTempWhole = roundWholeTemp(obs?.temp_c);

  if (obs && obsTempWhole !== null) {
    const obsMs = Date.parse(obs.report_time);
    const ageMinutes = Number.isFinite(obsMs) ? Math.max(0, Math.round((now - obsMs) / 60_000)) : null;
    const freshness = classifyReportFreshness(ageMinutes);
    return {
      tempWhole: obsTempWhole,
      sourceKind: "airport",
      sourceBadgeLabel: `Kathmandu Airport · ${formatRelativeMinutes(ageMinutes, "Just reported")}`,
      ageMinutes,
      freshness,
      modelEstimateWhole,
    };
  }

  if (modelEstimateWhole !== null) {
    return {
      tempWhole: modelEstimateWhole,
      sourceKind: "forecast",
      sourceBadgeLabel: "Open-Meteo estimate (airport report unavailable)",
      ageMinutes: null,
      freshness: { label: "Model estimate", tone: "accent" },
      modelEstimateWhole,
    };
  }

  return {
    tempWhole: null,
    sourceKind: "unavailable",
    sourceBadgeLabel: "Temperature unavailable",
    ageMinutes: null,
    freshness: { label: "Unavailable", tone: "neutral" },
    modelEstimateWhole: null,
  };
}
