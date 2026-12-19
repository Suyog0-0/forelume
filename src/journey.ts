/**
 * The Simple Weather journey, as arithmetic: where scrolling is, what that means for each chapter,
 * and which values stand side by side. No DOM and no WebGL, so it can be tested.
 *
 * Progress `g` runs 0 to 12. Chapter i is pinned from 2i to 2i + 1, and 2i + 1 to 2i + 2 is the
 * stretch where it leaves and the next one arrives.
 */
import type { NepalWeatherResponse } from "./contracts";
import { parseNptIso, type ComparisonSummary } from "./simpleComparison.ts";
import { DAY_MS, NPT_MS } from "./worldMath.ts";

export const CHAPTERS = [
  { id: "now", label: "Now" },
  { id: "report", label: "Report" },
  { id: "readings", label: "Compare" },
  { id: "behind", label: "Last 24 h" },
  { id: "ahead", label: "Next 24 h" },
  { id: "week", label: "Week" },
  { id: "close", label: "In short" },
] as const;
export const CH = { now: 0, report: 1, readings: 2, behind: 3, ahead: 4, week: 5, close: 6 } as const;
export const REPORT_STEPS = ["cloud", "wind", "visibility"] as const;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const ramp = (from: number, to: number, v: number) => { const t = clamp01((v - from) / (to - from)); return t * t * (3 - 2 * t); };

export interface Span { top: number; height: number }

/** Progress for a scroll position. `view` is the height of the pinned stage. */
export function progressAt(y: number, spans: Span[], view: number): number {
  if (!spans.length) return 0;
  for (let i = 0; i < spans.length; i += 1) {
    const pin = Math.max(1, spans[i].height - view);
    if (y <= spans[i].top + pin) return 2 * i + clamp01((y - spans[i].top) / pin);
    const next = spans[i + 1];
    if (next && y < next.top) return 2 * i + 1 + (y - spans[i].top - pin) / Math.max(1, next.top - spans[i].top - pin);
  }
  return 2 * (spans.length - 1) + 1;
}

/** The scroll position that gives progress `g` inside a chapter's pinned stretch. */
export function scrollFor(g: number, spans: Span[], view: number): number {
  const i = Math.min(spans.length - 1, Math.floor(g / 2));
  const span = spans[i];
  return span ? span.top + clamp01(g - 2 * i) * Math.max(1, span.height - view) : 0;
}

/** The chapter being read: it changes halfway through the stretch between two. */
export const chapterOf = (g: number) => Math.min(CHAPTERS.length - 1, Math.floor((g + 0.5) / 2));
/** 0 to 1 within a chapter's pinned stretch. */
export const within = (g: number, chapter: number) => clamp01(g - 2 * chapter);
/** 1 from chapter a to chapter b, easing in as a arrives and out as b leaves. */
export const presence = (g: number, a: number, b = a) => Math.min(a === 0 ? 1 : ramp(2 * a - 1, 2 * a, g), 1 - ramp(2 * b + 1, 2 * b + 2, g));

export const stepOf = (g: number, chapter: number, steps: number) => Math.min(steps - 1, Math.floor(within(g, chapter) * steps));

/** Reduced motion: the same stops, without travelling between them. */
export function settled(g: number, hours: number, days: number): number {
  const c = chapterOf(g);
  const mid = (steps: number) => 2 * c + (stepOf(g, c, steps) + 0.5) / steps;
  if (c === CH.report) return mid(REPORT_STEPS.length);
  if (c === CH.behind) return within(g, c) < 0.5 ? 2 * c + 0.5 : 2 * c + 1;
  if (c === CH.ahead) return hours > 1 ? 2 * c + Math.round(within(g, c) * (hours - 1)) / (hours - 1) : 2 * c;
  if (c === CH.week) return days ? mid(days) : 2 * c;
  return 2 * c;
}

/** Bearing on the 24-hour dial: midnight north, 06:00 east, noon south, roughly where the sun stands. */
export const hourBearing = (ms: number) => ((((ms + NPT_MS) % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS * 360;
/** `to` moved by whole turns so that it is the nearest way round from `from`. */
export const nearestTurn = (from: number, to: number) => to + 360 * Math.round((from - to) / 360);

// ---- Last 24 hours -------------------------------------------------------------------------

/** Hours of the past already unrolled on the dial. */
export const unrolled = (g: number) => 24 * clamp01((g - 5.35) / 1.2);

export interface Pair { ms: number; obs: number; fc: number }
export const widestPair = (pairs: Pair[]) => pairs.reduce((best, p, i) => (best < 0 || Math.abs(p.fc - p.obs) > Math.abs(pairs[best].fc - pairs[best].obs) ? i : best), -1);

/** The matched hour on show: the one just unrolled, then the widest difference. */
export function pairAt(g: number, pairs: Pair[], nowMs: number): number {
  if (!pairs.length) return -1;
  if (g > 6.62) return widestPair(pairs);
  return nearestPair(pairs, nowMs - unrolled(g) * 3_600_000);
}
export const nearestPair = (pairs: Pair[], ms: number) => pairs.reduce((best, p, i) => (best < 0 || Math.abs(p.ms - ms) < Math.abs(pairs[best].ms - ms) ? i : best), -1);

// ---- Scales --------------------------------------------------------------------------------

export interface Scale { min: number; max: number; ticks: number[] }
/** A scale that includes zero and ends on a round number, so lengths are never cropped. */
export function scaleFor(values: number[], smallest: number): Scale {
  const hi = Math.max(smallest, ...values);
  const lo = Math.min(0, ...values);
  const raw = (hi - lo) / 4;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * unit).find((s) => s >= raw - 1e-9) ?? 10 * unit;
  const min = Math.floor(lo / step + 1e-9) * step;
  const max = Math.ceil(hi / step - 1e-9) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => Number((min + i * step).toFixed(6)));
  return { min, max, ticks };
}

// ---- Two readings --------------------------------------------------------------------------

export type MeasureId = "temperature" | "wind" | "visibility";
export interface Measure {
  id: MeasureId; label: string; unit: string; digits: number;
  obs: number | null; fc: number | null;
  /** Forecast minus observation. Null when the two cannot be subtracted honestly. */
  diff: number | null;
  obsMs: number | null; fcMs: number | null;
  /** The report only gives a lower bound. */
  atLeast: boolean;
}
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * What the airport and the model both state about now. Temperature keeps the page's own matched hour;
 * wind and visibility use the model's current values, under the same 30-minute limit.
 */
export function measuresNow(weather: NepalWeatherResponse, comparison: ComparisonSummary): Measure[] {
  const { currentDiff, latestObs, forecastInfo } = comparison;
  const o = weather.station_report.observation;
  const current = weather.forecast.current;
  const at = (iso: string | null | undefined) => { const ms = iso ? parseNptIso(iso) : Number.NaN; return Number.isFinite(ms) ? ms : null; };
  const obsMs = o ? at(o.report_time) : null;
  const fcMs = typeof current.time === "string" ? at(current.time) : null;
  const aligned = obsMs !== null && fcMs !== null && Math.abs(obsMs - fcMs) <= 30 * 60_000;
  const pair = (id: MeasureId, label: string, unit: string, digits: number, obs: number | null, fc: number | null, atLeast: boolean): Measure => ({
    id, label, unit, digits, obs, fc, obsMs, fcMs, atLeast,
    diff: aligned && obs !== null && fc !== null && !atLeast ? Number((fc - obs).toFixed(digits)) : null,
  });
  const wind = o?.wind_speed_kt ?? null;
  const vis = o?.visibility_m ?? null;
  const fcVis = num(current.visibility);
  return [
    {
      id: "temperature", label: "Temperature", unit: "°C", digits: 1, atLeast: false,
      obs: currentDiff?.obs_temp_c ?? latestObs?.temp_c ?? null,
      fc: currentDiff?.forecast_temp_c ?? forecastInfo.temp_c,
      diff: currentDiff?.diff_c ?? null,
      obsMs: at(currentDiff?.obs_time ?? latestObs?.report_time), fcMs: at(currentDiff?.forecast_time ?? forecastInfo.valid_time),
    },
    pair("wind", "Wind", "km/h", 0, wind === null ? null : Math.round(wind * 1.852), num(current.wind_speed_10m) === null ? null : Math.round(num(current.wind_speed_10m)!), false),
    pair("visibility", "Visibility", "km", 1, vis === null ? null : Number((vis / 1000).toFixed(1)), fcVis === null ? null : Number((fcVis / 1000).toFixed(1)), Boolean(o?.visibility_capped)),
  ];
}

/** How far a chapter's text is there: gone early in the crossing, back just before its own stage begins, so the scene has the crossing to itself. */
export const textAt = (g: number, chapter: number) => ramp(2 * chapter - 0.32, 2 * chapter - 0.04, g) * (1 - ramp(2 * chapter + 1.04, 2 * chapter + 1.36, g));

// ---- Next 24 hours -------------------------------------------------------------------------

/** The forecast hour on show: the one picked by hand, else the one the scroll has reached. */
export function hourIndex(g: number, hours: Array<{ ms: number }>, probeMs: number | null): number {
  if (!hours.length) return -1;
  if (probeMs === null) return Math.round(within(g, CH.ahead) * (hours.length - 1));
  return hours.reduce((best, h, i) => (Math.abs(h.ms - probeMs) < Math.abs(hours[best].ms - probeMs) ? i : best), 0);
}
/** The matched past hour on show, by the same rule. */
export const pairIndex = (g: number, pairs: Pair[], nowMs: number, probeMs: number | null) => (probeMs === null ? pairAt(g, pairs, nowMs) : nearestPair(pairs, probeMs));
