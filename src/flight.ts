/**
 * The departure the Simple journey follows, as arithmetic: one path over the ground, and where on it the aircraft is.
 * It is an illustration, not a real flight and not a published procedure: away from runway 20, then a climbing turn to the
 * right, so the airport falls behind and to the right with the high Himalaya beyond it. Everything the aircraft does (heading, climb,
 * bank) is read off the path, so it can never point one way and go another.
 *
 * Distances are kilometres along the path. World axes: x east, z south, y up.
 */
import { clamp01, glide, playTime, ramp } from "./journey.ts";

/** Where the wheels leave the ground, and where the turn begins and ends. */
export const LIFT = 0.6, TURN = [1.9, 4.5] as const;
const STEP = 0.02, LENGTH = 16;
const ROLL_OUT = 1.02; // km/s², shortened like the rest of a journey that has seconds, not minutes; see `rolled`

/** Turning, in radians to the right per km. */
function curve(s: number): number {
  const turn = ramp(TURN[0] - 0.2, TURN[0] + 0.5, s) * (1 - ramp(TURN[1] - 0.6, TURN[1] + 0.5, s)) * 0.72;
  return turn + 0.165 * ramp(TURN[1] - 0.4, TURN[1] + 0.8, s) * (1 - 0.35 * ramp(7, 11, s));
}
/** Height above the runway. It climbs steeply at first and eases as it goes round. */
const climb = (s: number) => (s <= LIFT ? 0 : 0.2 * ramp(LIFT, LIFT + 0.45, s) * (1 - 0.1 * ramp(5, 10, s)) + 0.04 * ramp(2, 4, s) * (1 - ramp(8, 10, s)));

export interface Place { x: number; y: number; z: number; /** Degrees clockwise from north. */ heading: number; /** Nose up, degrees. */ pitch: number; /** Right wing down, degrees. */ bank: number }
export interface Flight { at(s: number): Place; length: number }

/** `start` is the holding point on the runway, `heading` the way it takes off. */
export function flightFrom(start: { x: number; y: number; z: number }, heading: number): Flight {
  const n = Math.round(LENGTH / STEP) + 1, xs = new Float64Array(n), ys = new Float64Array(n), zs = new Float64Array(n), hs = new Float64Array(n);
  xs[0] = start.x; ys[0] = start.y; zs[0] = start.z; hs[0] = heading * (Math.PI / 180);
  for (let i = 1; i < n; i += 1) {
    const s = (i - 0.5) * STEP, h = hs[i - 1] + curve(s) * STEP * 0.5;
    hs[i] = hs[i - 1] + curve(s) * STEP; xs[i] = xs[i - 1] + Math.sin(h) * STEP; zs[i] = zs[i - 1] - Math.cos(h) * STEP; ys[i] = ys[i - 1] + climb(s) * STEP;
  }
  const read = (a: Float64Array, s: number) => { const k = Math.min(n - 1.001, Math.max(0, s / STEP)), i = Math.floor(k); return a[i] + (a[i + 1] - a[i]) * (k - i); };
  return {
    length: LENGTH,
    at: (s) => ({
      x: read(xs, s), y: read(ys, s), z: read(zs, s), heading: read(hs, s) / (Math.PI / 180),
      // The nose comes up before the wheels leave, and the body is always a little steeper than the path.
      pitch: 9 * ramp(LIFT - 0.13, LIFT + 0.06, s) + 3.5 * ramp(LIFT, LIFT + 0.4, s) - 6.5 * ramp(1.5, 4.2, s) - 2 * ramp(5, 8, s),
      bank: Math.min(24, curve(s) * 32),
    }),
  };
}

/** Seconds into the take-off before the brakes are let go, and the speed it is flown away at, km/s. */
const HOLD = 1.1, AWAY = 0.12;
/** Distance gone `t` seconds into the take-off: even acceleration to the lift-off, then a steady climb away. */
export function rolled(t: number): number {
  const run = Math.max(0, t - HOLD), a = (AWAY * AWAY) / (2 * (LIFT - 0.02)) * ROLL_OUT, full = AWAY / a;
  return run < full ? 0.5 * a * run * run : 0.5 * a * full * full + AWAY * (run - full);
}

/** The aircraft's place for each point of the journey. Between the first two it is worked out from the clock, as even acceleration cannot be had from an eased one. */
export const OFF = 3, CLIMB = 4.5, BOARD = 6.5;
const ROLL = (() => {
  const secs = playTime(OFF, CLIMB), go = glide(OFF, 0, CLIMB, secs);
  return Array.from({ length: 241 }, (_, i) => { const t = (i / 240) * secs; return { g: go(t).g, s: rolled(t) }; });
})();
export const ROLLED = ROLL[ROLL.length - 1].s;
/** Seconds into the take-off that belong to a point of it, and how many there are. */
export const ROLL_SECS = playTime(OFF, CLIMB);
export function clockAt(g: number): number {
  const i = ROLL.findIndex((r) => r.g >= g); if (i < 0) return ROLL_SECS; if (i === 0) return 0;
  const a = ROLL[i - 1], b = ROLL[i];
  return ((i - 1 + clamp01((g - a.g) / Math.max(1e-12, b.g - a.g))) / (ROLL.length - 1)) * ROLL_SECS;
}
const ALONG: ReadonlyArray<readonly [g: number, s: number]> = [[CLIMB, ROLLED], [5.2, 2.5], [5.9, 3.75], [BOARD, 4.7], [8.4, 5.6], [10.55, 6.5], [11, 6.8], [12, 7.5], [12.5, 7.8], [13, 8.1], [14.07, 8.8], [15, 9.4], [16, 10.6]];
export function flownAt(g: number): number {
  if (g <= OFF) return 0;
  const rows = g < CLIMB ? ROLL.map((r) => [r.g, r.s] as const) : ALONG;
  let i = rows.findIndex(([q]) => q >= g); if (i < 0) return rows[rows.length - 1][1]; if (i === 0) i = 1;
  const [a, sa] = rows[i - 1], [b, sb] = rows[i], k = clamp01((g - a) / Math.max(1e-9, b - a));
  return sa + (sb - sa) * k;
}
/** How far it may fly on by itself while the visitor stays where they are: it slows so gently that it never seems to stop. */
export const spareAt = (g: number) => 0.8 * ramp(4.2, CLIMB, g) * (1 - ramp(CLIMB, 5.4, g)) + 1.1 * ramp(5.9, BOARD, g) * (1 - ramp(15, 15.8, g));
