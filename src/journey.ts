/**
 * The Simple Weather journey, as arithmetic: where it can rest, how it plays from one rest to the next,
 * and which values stand side by side. No DOM and no WebGL, so it can be tested.
 *
 * Progress `g` runs 0 to 16. Chapter i is on stage from 2i to 2i + 1, and 2i + 1 to 2i + 2 is the
 * stretch where it leaves and the next one arrives. A wheel or trackpad gesture chooses a rest and time plays the way
 * there; a finger moves the journey itself, as far as it moves the page.
 */
import type { NepalWeatherResponse } from "./contracts";
import { parseNptIso, type ComparisonSummary } from "./simpleComparison.ts";

export const CHAPTERS = [
  { id: "now", label: "Now" },
  { id: "report", label: "Report" },
  { id: "departure", label: "Departure" },
  { id: "deck", label: "Flight deck" },
  { id: "readings", label: "Compare" },
  { id: "behind", label: "Last 24 h" },
  { id: "ahead", label: "Next 24 h" },
  { id: "week", label: "Week" },
  { id: "close", label: "In short" },
] as const;
export const CH = { now: 0, report: 1, departure: 2, deck: 3, readings: 4, behind: 5, ahead: 6, week: 7, close: 8 } as const;
/** Where the journey ends. */
export const END = 16;
export const REPORT_STEPS = ["cloud", "visibility", "wind"] as const;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const ramp = (from: number, to: number, v: number) => { const t = clamp01((v - from) / (to - from)); return t * t * (3 - 2 * t); };

/** One smooth path through given values: no stop at a key on the way, and no swing past one (Fritsch and Carlson). */
export const monotone = (xs: number[]) => (ys: number[]) => {
  const n = ys.length, slope = ys.slice(1).map((y, i) => (y - ys[i]) / (xs[i + 1] - xs[i]));
  const m = ys.map((_, i) => (i === 0 || i === n - 1 || slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  return (x: number) => {
    let i = xs.findIndex((q) => q > x) - 1; if (i < 0) i = x < xs[0] ? 0 : n - 2;
    const h = xs[i + 1] - xs[i], t = Math.min(1, Math.max(0, (x - xs[i]) / h)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
};

/** Where the journey can stand still: the composed views. */
export const RESTS = [0, 1, 2.15, 2.5, 3, 4.5, 6.5, 8.4, 10.55, 11, 12, 12.5, 13, 14.07, 16] as const;
/** Seconds each stretch between two rests is given, forwards. */
const STRETCH = [9.2, 5, 3.4, 4.6, 14, 11, 4.2, 4.4, 3.6, 4.4, 6.2, 6.2, 4.7, 8.6] as const;
/**
 * Where each rest lives in the page's scroll, in screens. A stretch with more to see takes a longer way, so under a finger
 * every part of the journey passes at about the pace it was made for.
 */
export const WAY: readonly number[] = STRETCH.reduce<number[]>((way, secs) => [...way, way[way.length - 1] + 0.9 + 0.1 * secs], [0]);
/** Round each rest the view holds still for a little of the scroll, so that it is easy to stop where it is composed. It answers at once when left going on. */
const HOLD = 0.03, REACH = 0.9;

/** How many rests along the way a scroll position is, fractions included. */
export function alongAt(screens: number): number {
  const last = WAY.length - 1;
  if (screens <= 0) return 0;
  if (screens >= WAY[last]) return last;
  const i = WAY.findIndex((w) => w > screens) - 1;
  return i + clamp01(((screens - WAY[i]) / (WAY[i + 1] - WAY[i]) - HOLD) / REACH);
}
/** And back: the scroll position of a place along the way. */
export function wayTo(along: number): number {
  const i = Math.min(WAY.length - 2, Math.floor(along)), f = along - i;
  return WAY[i] + (WAY[i + 1] - WAY[i]) * (f <= 0 ? 0 : f >= 1 ? 1 : HOLD + f * REACH);
}
/**
 * How progress runs between two rests, for a share `u` of the way: off at once, then most of it to settle. Time and a finger both
 * run it, so nothing on the way looks different. Two have their own. Coming down to the waiting aircraft is one long turn, so it goes
 * evenly. And the last needs little for the glass to go down and most of itself for the way out of the window and back to the valley.
 */
const outAgain = monotone([0, 0.24, 0.5, 0.7, 0.86, 1])([RESTS[13], 15, 15.36, 15.64, 15.86, END]);
const RUNS: Array<(u: number) => number> = STRETCH.map((_, i) => {
  if (i === 3) return (u) => RESTS[3] + (RESTS[4] - RESTS[3]) * u;
  if (i === 13) return outAgain;
  const run = glide(RESTS[i], 0, RESTS[i + 1], 1);
  return (u) => run(u).g;
});
export function progressAt(along: number): number {
  const i = Math.min(RUNS.length - 1, Math.max(0, Math.floor(along)));
  return RUNS[i](clamp01(along - i));
}
export function alongOf(g: number): number {
  const i = Math.min(RUNS.length - 1, restIndex(g));
  let lo = 0, hi = 1;
  if (g <= RESTS[i]) return i;
  if (g >= RESTS[i + 1]) return i + 1;
  for (let k = 0; k < 24; k += 1) { const mid = (lo + hi) / 2; if (RUNS[i](mid) < g) lo = mid; else hi = mid; }
  return i + (lo + hi) / 2;
}

/**
 * A movement along the way from `from` to `to`, starting as fast as the last one was going. Onward each stretch brings its own
 * settling; coming back it has none at that end, so the movement does. A trip over a rest slows there of itself, and shows it.
 */
export function sail(from: number, speed: number, to: number, secs: number): (t: number) => number {
  const d = to - from, start = speed === 0 ? (Number.isInteger(from) ? 1 : 0.4) : Math.max(-1.5, Math.min(3, (speed * secs) / d)), stop = d > 0 ? 1 : 0;
  return (t) => { const u = clamp01(t / secs), u2 = u * u, u3 = u2 * u; return from + d * ((u3 - 2 * u2 + u) * start + (3 * u2 - 2 * u3) + (u3 - u2) * stop); };
}

/** How fast the journey may go under a finger, in rests a second: a hard flick is followed, not obeyed. */
const paceAt = (along: number) => 1 / (0.8 + 0.1 * STRETCH[Math.min(STRETCH.length - 1, Math.max(0, Math.floor(along)))]);
/**
 * One step of the journey toward where the finger has put it. It has weight but no bounce: it starts and stops softly, turns
 * round without a jolt, and arrives when the page does.
 */
export function follow(at: number, speed: number, aim: number, dt: number): { at: number; speed: number } {
  const W = 8, gap = at - aim, push = speed + W * gap, fade = Math.exp(-W * dt);
  const next = aim + (gap + push * dt) * fade, top = paceAt(at) * (1 + Math.max(0, Math.abs(gap) - 0.8));
  if (Math.abs(next - at) > top * dt) { const v = Math.sign(next - at) * top; return { at: at + v * dt, speed: v }; }
  return { at: next, speed: (speed - W * push * dt) * fade };
}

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
  const long = sum > 7.5 && !one ? 7.5 + (sum - 7.5) * 0.03 : sum;
  return Math.max(0.9, long * (b < a ? 0.85 : 1));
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
    return u >= 1 ? { g: to, speed: 0, done: true } : { g: Math.min(END, Math.max(0, g)), speed: (dw * WARP * (1 - u) ** (WARP - 1)) / secs, done: false };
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
export const unrolled = (g: number) => 24 * clamp01((g - 9.35) / 1.2);

export interface Pair { ms: number; obs: number; fc: number }
export const widestPair = (pairs: Pair[]) => pairs.reduce((best, p, i) => (best < 0 || Math.abs(p.fc - p.obs) > Math.abs(pairs[best].fc - pairs[best].obs) ? i : best), -1);

/** The matched hour on show: the one just unrolled, then the widest difference. */
export function pairAt(g: number, pairs: Pair[], nowMs: number): number {
  if (!pairs.length) return -1;
  if (g > 10.62) return widestPair(pairs);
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
const TEXT: ReadonlyArray<readonly [number, number]> = [[0, 1], [2.15, 3], [4.5, 4.5], [6.5, 6.5], [8.4, 8.4], [10.55, 11], [12, 13], [14.07, 15], [16, 16]];
export const chapterStart = (chapter: number) => TEXT[chapter][0];
/** How far a chapter's text is there, and whether it is on its way in or out: the scene has the middle of each crossing to itself. */
/** How long before its first rest a chapter's panel and then its text begin to come, and are there. The take-off has nearly all its movement just before its own. */
const LEAD = (chapter: number) => (chapter === 2 ? [0.04, 0.012, 0.025, 0.001] : chapter === 3 ? [0.52, 0.2, 0.42, 0.05] : [0.7, 0.25, 0.46, 0.06]);
export const arriving = (g: number, chapter: number) => (chapter === 0 ? 1 : ramp(TEXT[chapter][0] - LEAD(chapter)[2], TEXT[chapter][0] - LEAD(chapter)[3], g));
/** How long after its last rest the text and then the panel are gone. The flight deck is left quickly, so its text goes with the displays. */
const LAG = (chapter: number) => (chapter === 7 ? [0.01, 0.16, 0.04, 0.22] : [0.05, 0.5, 0.2, 0.62]);
export const leaving = (g: number, chapter: number) => ramp(TEXT[chapter][1] + LAG(chapter)[0], TEXT[chapter][1] + LAG(chapter)[1], g);
export const textAt = (g: number, chapter: number) => arriving(g, chapter) * (1 - leaving(g, chapter));

/** Neighbouring chapters that keep their text on the same side share one panel, so it stays put between them. */
const PANELS: ReadonlyArray<readonly [side: "left" | "right", first: number, last: number]> = [["left", 0, 0], ["right", 1, 1], ["left", 2, 2], ["left", 3, 7], ["left", 8, 8]];
/** How far the panel behind the text is in, on each side: it leads its text in and follows it out. */
export function panelAt(g: number): { left: number; right: number } {
  const out = { left: 0, right: 0 };
  for (const [side, a, b] of PANELS) out[side] = Math.max(out[side], (a === 0 ? 1 : ramp(TEXT[a][0] - LEAD(a)[0], TEXT[a][0] - LEAD(a)[1], g)) * (1 - ramp(TEXT[b][1] + LAG(b)[2], TEXT[b][1] + LAG(b)[3], g)));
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
