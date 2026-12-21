/**
 * The Simple Weather journey, as arithmetic: where it can rest, how it plays from one rest to the next,
 * and which values stand side by side. No DOM and no WebGL, so it can be tested.
 *
 * Progress `g` runs 0 to 18. Chapter i is on stage from 2i to 2i + 1, and 2i + 1 to 2i + 2 is the
 * stretch where it leaves and the next one arrives.
 *
 * Under it lies a film with a length in seconds. A gesture asks for the next place to stop; from then on the film plays by the clock,
 * at its own pace, until it is there. So nothing stops halfway when a hand does, and nothing can be rushed, however hard someone scrolls.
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
  { id: "return", label: "Return" },
  { id: "close", label: "In short" },
] as const;
export const CH = { now: 0, report: 1, departure: 2, deck: 3, readings: 4, behind: 5, ahead: 6, week: 7, return: 8, close: 9 } as const;
/** Where the journey ends. */
export const END = 18;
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
export const RESTS = [0, 1, 2.15, 2.5, 3, 4.5, 6.5, 8.4, 10.55, 11, 12, 12.5, 13, 14.07, 16, 17, 18] as const;
/** The least seconds each stretch between two rests takes, whoever asks and however hard: the pace it was made for. */
export const STRETCH = [8.5, 5, 3.4, 4.6, 14, 10, 4.2, 5, 3.6, 6, 5, 5, 4.6, 13, 19, 17] as const;
/** Where it comes to a stop. Coming home is one movement: the approach and the rollout are passed, never stopped at. */
const COMPOSED = RESTS.filter((r) => r < 16 || r === END), STILLS = RESTS.filter((r) => r !== 17);
/** The next stop from `g`, onward (1) or back (-1). With reduced motion nothing plays, so the approach is a stop too. */
export function stopFrom(g: number, dir: number, still = false): number {
  const stops = still ? STILLS : COMPOSED;
  return dir > 0 ? stops.find((r) => r > g + 1e-6) ?? END : stops.filter((r) => r < g - 1e-6).at(-1) ?? 0;
}
/** The stop nearest to a moment of the film. */
export const stopNear = (film: number, still = false): number => (still ? STILLS : COMPOSED).reduce<number>((best, r) => (Math.abs(filmOf(r) - film) < Math.abs(filmOf(best) - film) ? r : best), 0);
/** When each rest begins, in seconds of film, and how long the whole film is. */
export const STARTS: readonly number[] = STRETCH.reduce<number[]>((at, secs, i) => [...at, at[i] + secs], [0]);
export const FILM = STARTS[STARTS.length - 1];

/** How many rests along the way a moment of the film is, fractions included. */
export function alongAt(t: number): number {
  const i = STARTS.findIndex((s) => s > t) - 1;
  return t <= 0 ? 0 : i < 0 ? STRETCH.length : i + clamp01((t - STARTS[i]) / STRETCH[i]);
}
/**
 * How progress runs between two rests, for a share `u` of the way: off at once, then most of it to settle. Some go evenly instead:
 * down to the waiting aircraft, which is one long turn; through the hours ahead, which are read on the way; and in to land.
 * The way out of the cabin needs little for the glass to go down and most of itself for what is outside.
 */
const outAgain = monotone([0, 0.2, 0.44, 0.62, 0.8, 1])([RESTS[13], 15, 15.36, 15.64, 15.86, 16]);
const EVEN = new Set([3, 10, 11, 14]);
const RUNS: Array<(u: number) => number> = STRETCH.map((_, i) => {
  if (EVEN.has(i)) return (u) => RESTS[i] + (RESTS[i + 1] - RESTS[i]) * u;
  if (i === 13) return outAgain;
  return settling(RESTS[i], RESTS[i + 1]);
});
export function progressAt(t: number): number {
  const along = alongAt(t), i = Math.min(RUNS.length - 1, Math.floor(along));
  return RUNS[i](along - i);
}
/** The moment of the film that belongs to a point of the journey: for a rest, the moment it is reached. */
export function filmOf(g: number): number {
  const i = Math.min(RUNS.length - 1, restIndex(g));
  let lo = 0, hi = 1;
  if (g <= RESTS[i]) return STARTS[i];
  if (g >= RESTS[i + 1]) return STARTS[i + 1];
  for (let k = 0; k < 24; k += 1) { const mid = (lo + hi) / 2; if (RUNS[i](mid) < g) lo = mid; else hi = mid; }
  return STARTS[i] + STRETCH[i] * ((lo + hi) / 2);
}

/** From one rest to the next: it answers at once, then takes most of its time to settle. */
function settling(from: number, to: number): (u: number) => number {
  const d = to - from, v = 0.7 * d;
  return (u) => { const w = 1 - (1 - clamp01(u)) ** 1.35; return u >= 1 ? to : from + v * w + (10 * d - 6 * v) * w ** 3 + (-15 * d + 8 * v) * w ** 4 + (6 * d - 3 * v) * w ** 5; };
}

/** How firmly it brakes, in film seconds per second squared, and how soon it takes up a speed, in seconds. Together they settle without a swing. */
const BRAKE = 1.2, TAKE_UP = 0.12;
/**
 * One step of the journey toward the moment asked for, in seconds of film. It gathers way and loses it again softly and turns round without a
 * jolt, and never runs faster than `pace`, whatever is asked. The same in any number of frames.
 */
export function follow(at: number, speed: number, aim: number, dt: number, pace = 1): { at: number; speed: number } {
  const parts = Math.max(1, Math.ceil(dt * 120)), h = dt / parts, take = 1 - Math.exp(-h / TAKE_UP);
  for (let i = 0; i < parts; i += 1) {
    const left = aim - at;
    speed += (Math.sign(left) * Math.min(pace, Math.sqrt(2 * BRAKE * Math.abs(left))) - speed) * take;
    const next = at + speed * h;
    if (left * (aim - next) <= 0 && Math.abs(speed) < 0.3) return { at: aim, speed: 0 };
    at = next;
  }
  return { at, speed };
}
/**
 * The pace at a moment of the film: a second a second. Only going back, where the view had long settled before the film reached its stop,
 * is that stillness gone through quicker, or a gesture back would seem to do nothing.
 */
export const paceAt = (film: number, back: boolean) => (back ? 1 + 1.8 * (1 - ramp(0.02, 0.1, Math.abs(progressAt(film) - progressAt(film - 0.5)))) : 1);

/** Wheel and trackpad: so many px are meant; a pause this long (ms) ends a gesture; and scrolling on without one asks again only after a rest (ms) and this much more. */
const MEANT = 30, PAUSE = 160, REST = 500, ONWARD = 160;
/**
 * Reads wheel steps as intentions. One gesture, with all the momentum a trackpad sends after it, is one request.
 * `rested` is how long the journey has stood still, in ms, or -1 while it moves. Returns 1 (onward), -1 (back) or 0.
 */
export function wheelReader(): (dy: number, now: number, rested: number) => number {
  let dir = 0, sum = 0, back = 0, spent = false, last = -Infinity;
  return (dy, now, rested) => {
    if (now - last > PAUSE) { dir = 0; sum = back = 0; spent = false; }
    last = now;
    const way = Math.sign(dy);
    if (way === 0) return 0;
    if (dir === 0) dir = way;
    if (way !== dir) { // turned round, once it is more than a twitch
      back += Math.abs(dy);
      if (back < MEANT) return 0;
      dir = way; sum = back; back = 0; spent = false;
    } else { back = 0; sum += Math.abs(dy); }
    if (spent && rested < REST) { sum = 0; return 0; }
    if (sum < (spent ? ONWARD : MEANT)) return 0;
    spent = true; sum = 0;
    return dir;
  };
}

/** A finger: px that are meant, px of a quick flick and its least speed (px/ms), px back that turn it round, and how upright it must be. */
const SWIPE = 36, FLICK = 16, FLICK_SPEED = 0.4, TURN_BACK = 48, UPRIGHT = 1.3;
/** Reads one finger as intentions, in CSS px, so a swipe does the same on a small phone and a tall one. One touch is one request, unless it turns round. */
export function touchReader() {
  let x0 = 0, y0 = 0, t0 = 0, far = 0, dir = 0, x = 0, y = 0;
  const upright = () => Math.abs(y0 - y) > UPRIGHT * Math.abs(x0 - x);
  return {
    down(px: number, py: number, now: number) { x0 = x = px; y0 = y = py; t0 = now; dir = 0; },
    move(px: number, py: number): number {
      x = px; y = py;
      if (dir === 0) { if (Math.abs(y0 - y) < SWIPE || !upright()) return 0; dir = Math.sign(y0 - y); far = y; return dir; }
      far = dir > 0 ? Math.min(far, y) : Math.max(far, y);
      if (Math.abs(y - far) < TURN_BACK) return 0;
      dir = -dir; far = y;
      return dir;
    },
    up(now: number): number { const d = y0 - y; return dir === 0 && Math.abs(d) >= FLICK && Math.abs(d) / Math.max(1, now - t0) >= FLICK_SPEED && upright() ? Math.sign(d) : 0; },
  };
}

/** The last rest at or before `g`: the one its scroll position belongs to. */
export const restIndex = (g: number) => RESTS.reduce<number>((best, r, i) => (r <= g + 1e-6 ? i : best), 0);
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
const TEXT: ReadonlyArray<readonly [number, number]> = [[0, 1], [2.15, 3], [4.5, 4.5], [6.5, 6.5], [8.4, 8.4], [10.55, 11], [12, 13], [14.07, 15], [16, 16], [18, 18]];
export const chapterStart = (chapter: number) => TEXT[chapter][0];
/** How far a chapter's text is there, and whether it is on its way in or out: the scene has the middle of each crossing to itself. */
/** How long before its first rest a chapter's panel and then its text begin to come, and are there. The take-off has nearly all its movement just before its own. */
const LEAD = (chapter: number) => (chapter === 2 ? [0.04, 0.012, 0.025, 0.001] : chapter === 3 ? [0.52, 0.2, 0.42, 0.05] : chapter === 8 ? [0.36, 0.2, 0.3, 0.14] : chapter === 9 ? [0.26, 0.1, 0.18, 0.01] : [0.7, 0.25, 0.46, 0.06]);
export const arriving = (g: number, chapter: number) => (chapter === 0 ? 1 : ramp(TEXT[chapter][0] - LEAD(chapter)[2], TEXT[chapter][0] - LEAD(chapter)[3], g));
/** How long after its last rest the text and then the panel are gone. The flight deck is left quickly, so its text goes with the displays. */
const LAG = (chapter: number) => (chapter === 7 ? [0.01, 0.16, 0.04, 0.22] : chapter === 8 ? [0.24, 0.38, 0.26, 0.42] : [0.05, 0.5, 0.2, 0.62]);
export const leaving = (g: number, chapter: number) => ramp(TEXT[chapter][1] + LAG(chapter)[0], TEXT[chapter][1] + LAG(chapter)[1], g);
export const textAt = (g: number, chapter: number) => arriving(g, chapter) * (1 - leaving(g, chapter));

/** Neighbouring chapters that keep their text on the same side share one panel, so it stays put between them. */
const PANELS: ReadonlyArray<readonly [side: "left" | "right", first: number, last: number]> = [["left", 0, 0], ["right", 1, 1], ["left", 2, 2], ["left", 3, 7], ["left", 8, 8], ["left", 9, 9]];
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

// ---- Ink ---------------------------------------------------------------------------------------
// Which ink reads better on a backdrop is judged by APCA (the contrast model of the WCAG 3 draft). WCAG 2's ratio misjudges light text
// on mid-tones: on the hills and haze of a dim valley it prefers dark ink, which looks dark on dark. APCA, like the eye, does not.
const MARGIN = 6; // Lc by which the other ink must be better before a piece of text changes, so it does not flicker
const DARK_Y = 0.0037, PALE_Y = 0.86; // #080c11 and #eef2f6, the two inks' text colours

/** APCA lightness contrast (magnitude, Lc) of text of luminance `text` on a backdrop of luminance `back`. */
export function apca(text: number, back: number): number {
  const soft = (y: number) => (y < 0.022 ? y + (0.022 - y) ** 1.414 : y);
  const t = soft(text), b = soft(back);
  const s = b > t ? (b ** 0.56 - t ** 0.57) * 1.14 : (t ** 0.62 - b ** 0.65) * 1.14;
  return s < 0.1 ? 0 : (s - 0.027) * 100;
}

/** "pale" or "dark": the ink that reads better on a backdrop whose darker and brighter fifths have luminance `lo` and `hi`. */
export function inkFor(lo: number, hi: number, was?: string): "pale" | "dark" {
  const bias = was === "pale" ? -MARGIN : was === "dark" ? MARGIN : 0;
  return apca(PALE_Y, hi) > apca(DARK_Y, lo) + bias ? "pale" : "dark";
}
