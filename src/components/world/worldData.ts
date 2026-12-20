/**
 * What each page hands to the 3D world. Pages publish the same values they render as HTML;
 * the world never fetches anything itself, so a scene cannot show data its page does not have.
 */
import { useEffect } from "react";
import type { SkyReport } from "../../metarSky";
import type { Measure, Pair } from "../../journey";
import type { PageId } from "../../pages";
import type { Reading } from "../../worldMath";
import type { AheadMetric } from "./journeyStore";

export interface SkyData {
  sky: SkyReport;
  windFromDeg: number | null;
  windKmh: number | null;
  windVariable: boolean;
  /** Only where the report gives one. */
  gustKmh: number | null;
  visibilityM: number | null;
  visibilityCapped: boolean;
  airportElevM: number;
  sun: { azimuthDeg: number; elevationDeg: number };
}

export interface JourneyDay { label: string; /** Midnight in Nepal at its start. */ startMs: number; condition: string; low: number | null; high: number | null; rain: number | null }
/** Everything the Simple journey draws. `sky` is null when the airport has no report to show. */
export interface JourneyData {
  sky: SkyData | null;
  lat: number; lon: number;
  nowMs: number;
  measures: Measure[];
  observed: Reading[];
  modelled: Reading[];
  pairs: Pair[];
  hours: Array<{ ms: number; condition: string } & Record<AheadMetric, number | null>>;
  days: JourneyDay[];
  /** Hourly forecast temperature for every day in `days`. */
  week: Reading[];
}

export interface ColumnData extends SkyData {
  tempC: number | null;
  dewC: number | null;
  pressureHpa: number | null;
  reportMs: number;
  /** One model's next hours, temperature only: that is all the forecast feed gives here. */
  forecast: { label: string; points: Array<{ ms: number; tempC: number }> } | null;
}

export interface LiveData {
  nowMs: number;
  observed: Array<{ ms: number; v: number }>;
  forecast: Array<{ ms: number; v: number }>;
}

export interface HistoryData {
  label: string;
  unit: string;
  points: Array<{ ms: number; v: number }>;
}

export interface ScoreArm { code: string; label: string; bucket: string; bucketLabel: string; n: number; mae: number; persistence: number | null; ranked: boolean }
export interface ScoreData { unit: string; variable: string; arms: ScoreArm[] }

export type Tone = "ok" | "warn" | "danger" | "neutral";
export interface OpsNode { tone: Tone; badge: string; value: string; detail: string }
export interface OpsData {
  app: OpsNode; database: OpsNode; ingestion: OpsNode; freshness: OpsNode;
  awc: OpsNode; openMeteo: OpsNode;
  stored24h: number | null; expected24h: number | null;
}

export interface WorldData {
  simple: JourneyData;
  detailed: ColumnData;
  live: LiveData;
  history: HistoryData;
  scoreboard: ScoreData;
  operations: OpsData;
}

type Entry = { [K in PageId]?: WorldData[K] | null };
const entries: Entry = {};
const listeners = new Set<(id: PageId) => void>();

/** undefined = the page has not reported yet; null = the page has nothing to show. */
export const readWorldData = <K extends PageId>(id: K): WorldData[K] | null | undefined => entries[id] as WorldData[K] | null | undefined;

export function onWorldData(listener: (id: PageId) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Whether two versions would be drawn alike. The moment they were made may differ by two minutes: less than any scene shows. */
function alike(a: unknown, b: unknown): boolean {
  const plain = (v: unknown) => JSON.stringify(v, (k, x: unknown) => (k === "nowMs" ? undefined : x)), at = (v: unknown) => (v as { nowMs?: number } | null)?.nowMs ?? 0;
  return a === b || (Boolean(a && b) && Math.abs(at(a) - at(b)) < 120_000 && plain(a) === plain(b));
}

/** Newer data rebuilds that page's scene objects; the same data again, as when coming back to a page, does not. */
export function useWorldData<K extends PageId>(id: K, data: WorldData[K] | null | undefined): void {
  useEffect(() => {
    if (data === undefined || (id in entries && alike(entries[id], data))) return;
    (entries as Record<PageId, WorldData[PageId] | null>)[id] = data;
    for (const listener of listeners) listener(id);
  }, [id, data]);
}
