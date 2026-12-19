/**
 * The Simple Weather journey, as arithmetic: where it can rest, how it plays from one rest to the next,
 * and which values stand side by side. No DOM and no WebGL, so it can be tested.
 *
 * Progress `g` runs 0 to 12. Chapter i is on stage from 2i to 2i + 1, and 2i + 1 to 2i + 2 is the
 * stretch where it leaves and the next one arrives. The visitor's scroll chooses a rest; time plays the way there.
 */
import type { NepalWeatherResponse } from "./contracts";
import { parseNptIso, type ComparisonSummary } from "./simpleComparison.ts";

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

/** Where the journey can stand still: the composed views. */
export const RESTS = [0, 1, 2.15, 2.5, 3, 4.4, 6.55, 7, 8, 8.5, 9, 10.07, 12] as const;
/** Seconds each stretch between two rests is given, forwards. */
const STRETCH = [9.2, 3.8, 3.4, 3.6, 4.9, 6.0, 3.6, 4.4, 6.2, 6.2, 4.7, 4.7] as const;
/** Scroll this short is a nudge, not an intention. */
export const NUDGE_PX = 34;

/** The last rest at or before `g`: the one its scroll position belongs to. */
export const restIndex = (g: number) => RESTS.reduce<number>((best, r, i) => (r <= g + 1e-6 ? i : best), 0);
/** `steps` rests onward (or back, when negative) from wherever `g` is, including between two rests. */
export function restFrom(g: number, steps: number): number {
  if (steps === 0) return g;
  const i = steps > 0 ? restIndex(g) + steps : RESTS.findIndex((r) => r >= g - 1e-6) + steps;
  return RESTS[Math.max(0, Math.min(RESTS.length - 1, i))];
}
/** How many rests one gesture has earned: the first at once, each further one for a full `span` of scrolling. */
export const stepsFor = (px: number, span: number) => (Math.abs(px) < NUDGE_PX ? 0 : Math.sign(px) * (1 + Math.floor((Math.abs(px) - NUDGE_PX) / span)));

/** Seconds from a to b. Long trips are played faster, not skipped; going back is quicker than going on. */
export function playTime(a: number, b: number): number {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const sum = STRETCH.reduce<number>((s, secs, i) => s + secs * clamp01((hi - RESTS[i]) / (RESTS[i + 1] - RESTS[i])) - secs * clamp01((lo - RESTS[i]) / (RESTS[i + 1] - RESTS[i])), 0);
  // One stretch plays at its own pace; only trips across several are pressed together.
  const one = hi <= RESTS[Math.min(RESTS.length - 1, restIndex(lo) + 1)] + 1e-6;
  const long = sum > 5.6 && !one ? 5.6 + (sum - 5.6) * 0.07 : sum;
  return Math.max(0.9, long * (b < a ? 0.72 : 1));
}

/**
 * One movement from `from` to `to`, starting at the speed the last one had, so a change of mind bends the
 * path instead of breaking it. It answers at once, then takes most of its time to settle.
 */
export function glide(from: number, speed: number, to: number, secs: number): (t: number) => { g: number; speed: number; done: boolean } {
  const WARP = 1.35, d = to - from;
  const kick = 0.7 * d, own = (speed * secs) / WARP;
  const v = Math.abs(own) > Math.abs(kick) && own * d > 0 ? Math.sign(own) * Math.min(Math.abs(own), Math.abs(d) * 1.8) : own * d < 0 ? own * 0.5 : kick;
  return (t) => {
    const u = clamp01(t / secs), w = 1 - (1 - u) ** WARP;
    const g = from + v * w + (10 * d - 6 * v) * w ** 3 + (-15 * d + 8 * v) * w ** 4 + (6 * d - 3 * v) * w ** 5;
    const dw = v + 3 * (10 * d - 6 * v) * w ** 2 + 4 * (-15 * d + 8 * v) * w ** 3 + 5 * (6 * d - 3 * v) * w ** 4;
    return u >= 1 ? { g: to, speed: 0, done: true } : { g: Math.min(12, Math.max(0, g)), speed: (dw * WARP * (1 - u) ** (WARP - 1)) / secs, done: false };
  };
}

/** The chapter being read: it changes halfway through the stretch between two. */
export const chapterOf = (g: number) => Math.min(CHAPTERS.length - 1, Math.floor((g + 0.5) / 2));
/** 0 to 1 within a chapter's pinned stretch. */
export const within = (g: number, chapter: number) => clamp01(g - 2 * chapter);
/** 1 from chapter a to chapter b, easing in as a arrives and out as b leaves. */
export const presence = (g: number, a: number, b = a) => Math.min(a === 0 ? 1 : ramp(2 * a - 1, 2 * a, g), 1 - ramp(2 * b + 1, 2 * b + 2, g));

export const stepOf = (g: number, chapter: number, steps: number) => Math.min(steps - 1, Math.floor(within(g, chapter) * steps));

/** `to` moved by whole turns so that it is the nearest way round from `from`. */
export const nearestTurn = (from: number, to: number) => to + 360 * Math.round((from - to) / 360);

// ---- Last 24 hours -------------------------------------------------------------------------

/** Hours of the past already laid out along the time axis. */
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

/** The first and last progress at which each chapter's text is up. */
const TEXT: ReadonlyArray<readonly [number, number]> = [[0, 1], [2.15, 3], [4.4, 4.4], [6.55, 7], [8, 9], [10.07, 11], [12, 12]];
export const chapterStart = (chapter: number) => TEXT[chapter][0];
/** How far a chapter's text is there, and whether it is on its way in or out: the scene has the middle of each crossing to itself. */
export const arriving = (g: number, chapter: number) => (chapter === 0 ? 1 : ramp(TEXT[chapter][0] - 0.46, TEXT[chapter][0] - 0.06, g));
export const leaving = (g: number, chapter: number) => ramp(TEXT[chapter][1] + 0.05, TEXT[chapter][1] + 0.5, g);
export const textAt = (g: number, chapter: number) => arriving(g, chapter) * (1 - leaving(g, chapter));

/** Neighbouring chapters that keep their text on the same side share one panel, so it stays put between them. */
const PANELS: ReadonlyArray<readonly [side: "left" | "right", first: number, last: number]> = [["left", 0, 0], ["right", 1, 1], ["left", 2, 3], ["right", 4, 4], ["left", 5, 6]];
/** How far the panel behind the text is in, on each side: it leads its text in and follows it out. */
export function panelAt(g: number): { left: number; right: number } {
  const out = { left: 0, right: 0 };
  for (const [side, a, b] of PANELS) out[side] = Math.max(out[side], (a === 0 ? 1 : ramp(TEXT[a][0] - 0.7, TEXT[a][0] - 0.25, g)) * (1 - ramp(TEXT[b][1] + 0.2, TEXT[b][1] + 0.62, g)));
  return out;
}

// ---- Next 24 hours -------------------------------------------------------------------------

/** The forecast hour on show: the one picked by hand, else the one the scroll has reached. */
export function hourIndex(g: number, hours: Array<{ ms: number }>, probeMs: number | null): number {
  if (!hours.length) return -1;
  if (probeMs === null) return Math.round(within(g, CH.ahead) * (hours.length - 1));
  return hours.reduce((best, h, i) => (Math.abs(h.ms - probeMs) < Math.abs(hours[best].ms - probeMs) ? i : best), 0);
}
/** The matched past hour on show, by the same rule. */
export const pairIndex = (g: number, pairs: Pair[], nowMs: number, probeMs: number | null) => (probeMs === null ? pairAt(g, pairs, nowMs) : nearestPair(pairs, probeMs));
