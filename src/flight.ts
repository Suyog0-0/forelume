/**
 * The flight the Simple journey follows, as arithmetic: one path over the ground, out and home, and where on it the aircraft is.
 * It is an illustration, not a real flight and not a published procedure: away from runway 20, a climbing turn to the right so the
 * airport falls behind with the high Himalaya beyond it, then a wide circuit round to the right, back onto the same runway from the
 * north, off it at taxiway C and in to a stand. Everything the aircraft does (heading, bank) is read off the path, so it can
 * never point one way and go another, and the last turn ends on the centreline because the straight legs are worked out from it.
 *
 * Distances are kilometres along the path, times seconds of film (journey.ts). World axes: x east, z south, y up.
 */
import { clamp01, FILM, filmOf, monotone, ramp, RESTS, STARTS, STRETCH } from "./journey.ts";

/** Where the wheels leave the ground, and where the first turn begins and ends. */
export const LIFT = 0.6, TURN = [1.9, 4.5] as const;
const STEP = 0.02, RAD = Math.PI / 180;
const ROLL_OUT = 1.02; // km/s², shortened like the rest of a journey that has seconds, not minutes; see `rolled`
/** Where the way home begins. Until then it draws away. */
export const HOME = 6.5;
/** The turns home: how long each is, and over how much of it the bank comes on and goes off again. The first is the broad one. */
const TURNS = [[4.2, 1.6], [4.2, 1.1], [4.2, 1.1]] as const;
/** The last straight before the wheels touch, and how far past the holding point of the departure, going back, they do. */
const FINAL = 1.2, TOUCH_BACK = 0.2;

/** Turning on the way out, in radians to the right per km. */
function away(s: number): number {
  const turn = ramp(TURN[0] - 0.2, TURN[0] + 0.5, s) * (1 - ramp(TURN[1] - 0.6, TURN[1] + 0.5, s)) * 0.72;
  return turn + 0.165 * ramp(TURN[1] - 0.4, TURN[1] + 0.8, s) * (1 - ramp(HOME, HOME + 1, s));
}
/** Height above the runway on the way out. It climbs steeply at first and eases as it goes round. */
const climb = (s: number) => (s <= LIFT ? 0 : 0.2 * ramp(LIFT, LIFT + 0.45, s) * (1 - 0.1 * ramp(5, 10, s)) + 0.04 * ramp(2, 4, s) * (1 - ramp(8, 10, s)));
/** Height on the way home, by km still to fly: level for a while, a steady descent, a shallower last mile, and the flare. */
const descent = monotone([0, 0.1, 0.35, 1, 2, 4, 6, 8, 9.5, 11])([0, 0.0016, 0.02, 0.075, 0.2, 0.52, 0.86, 1.15, 1.3, 1.34]);
/** Nose up, degrees, by km past the touchdown: a little down on the way in, raised to land on the main wheels, then let down onto the nose wheel. */
const attitude = monotone([-11, -8, -3, -1, -0.3, -0.05, 0.02, 0.07, 0.2])([4, 1.5, -1.6, -1, -0.4, 4, 4.4, 3.6, 0]);

export interface Place { x: number; y: number; z: number; /** Degrees clockwise from north. */ heading: number; /** Nose up, degrees. */ pitch: number; /** Right wing down, degrees. */ bank: number; /** Radians to the right per km, for the nose wheel. */ curve: number }
export interface Flight { at(s: number): Place; length: number; /** Where the wheels touch again. */ touch: number }
/** The way in from the runway, in metres [west of its centreline, north of its middle]: taxiway C, across the parallel taxiway, and a lead-in line on the apron, as mapped. */
export const TAXI: ReadonlyArray<readonly [number, number]> = [[0, 453], [4, 442], [7, 434], [11, 428], [24, 416], [31, 412], [38, 409], [43, 408], [69, 409], [80, 406.5], [95, 397], [108, 389.5], [122, 387.5], [155, 389], [190, 389.5]];

/** `start` is the holding point on the runway, `along` metres north of its middle; `heading` the way it takes off. */
export function flightFrom(start: { x: number; y: number; z: number }, heading: number, along = 900): Flight {
  const h0 = heading * RAD, fx = Math.sin(h0), fz = -Math.cos(h0), rx = -fz, rz = fx; // forward and right of the departure
  // What the first broad turn still has to make up, so that it ends going straight back along the runway.
  let gone = 0;
  for (let s = STEP / 2; s < HOME + 1; s += STEP) gone += away(s) * STEP;
  const angles = [Math.PI - gone, Math.PI / 2, Math.PI / 2];
  const turns = (legs: number[]) => {
    let from = HOME;
    const parts = TURNS.map(([long, ease], i) => { const part = { from, to: from + long, ease, k: angles[i] / (long - ease) }; from += long + legs[i]; return part; });
    return { end: from, at: (s: number) => parts.reduce((sum, p) => sum + p.k * ramp(p.from, p.from + p.ease, s) * (1 - ramp(p.to - p.ease, p.to, s)), away(s)) };
  };
  const lay = (legs: number[]) => {
    const { end, at } = turns(legs), n = Math.ceil(end / STEP) + 2, x = new Float64Array(n), z = new Float64Array(n), h = new Float64Array(n);
    x[0] = start.x; z[0] = start.z; h[0] = h0;
    for (let i = 1; i < n; i += 1) { const s = (i - 0.5) * STEP, m = h[i - 1] + at(s) * STEP * 0.5; h[i] = h[i - 1] + at(s) * STEP; x[i] = x[i - 1] + Math.sin(m) * STEP; z[i] = z[i - 1] - Math.cos(m) * STEP; }
    return { x, z, h, n, end, at };
  };
  const read = (a: Float64Array, n: number, s: number) => { const k = Math.min(n - 1.001, Math.max(0, s / STEP)), i = Math.floor(k); return a[i] + (a[i + 1] - a[i]) * (k - i); };
  // Flown once without the legs between the turns; what is missing at the end is their length.
  const bare = lay([0, 0, FINAL]), dx = read(bare.x, bare.n, bare.end) - start.x, dz = read(bare.z, bare.n, bare.end) - start.z;
  const path = lay([dx * fx + dz * fz + TOUCH_BACK, dx * rx + dz * rz, FINAL]), touch = path.end;

  // On the ground: down the runway, then the mapped way in, its corners rounded as wheels round them.
  const G = 0.002, raw: Array<[number, number]> = [[0, along + TOUCH_BACK * 1000], ...TAXI.map(([a, b]) => [a, b] as [number, number])], pts: Array<[number, number]> = [];
  for (let i = 1; i < raw.length; i += 1) { const [a, b] = raw[i - 1], [c, d] = raw[i], parts = Math.max(1, Math.round(Math.hypot(c - a, d - b) / 2)); for (let k = i === 1 ? 0 : 1; k <= parts; k += 1) pts.push([a + ((c - a) * k) / parts, b + ((d - b) * k) / parts]); }
  let round = pts;
  for (let pass = 0; pass < 3; pass += 1) round = round.map((_, i) => { const w = Math.min(7, i, round.length - 1 - i), near = round.slice(i - w, i + w + 1); return [near.reduce((q, p) => q + p[0], 0) / near.length, near.reduce((q, p) => q + p[1], 0) / near.length]; });
  const far = [0]; for (let i = 1; i < round.length; i += 1) far.push(far[i - 1] + Math.hypot(round[i][0] - round[i - 1][0], round[i][1] - round[i - 1][1]) / 1000);
  const rolling = far[far.length - 1], count = Math.floor(rolling / G) + 1;
  const gx = new Float64Array(count), gz = new Float64Array(count), gh = new Float64Array(count), gk = new Float64Array(count);
  for (let i = 0, j = 1; i < count; i += 1) {
    while (j < far.length - 1 && far[j] < i * G) j += 1;
    const k = clamp01((i * G - far[j - 1]) / Math.max(1e-9, far[j] - far[j - 1])), w = (round[j - 1][0] + (round[j][0] - round[j - 1][0]) * k) / 1000, n = (along - (round[j - 1][1] + (round[j][1] - round[j - 1][1]) * k)) / 1000;
    gx[i] = start.x + fx * n + rx * w; gz[i] = start.z + fz * n + rz * w;
  }
  for (let i = 0; i < count; i += 1) { const a = Math.max(0, i - 2), b = Math.min(count - 1, i + 2); gh[i] = i < 3 ? h0 + 2 * Math.PI : gh[i - 1] + Math.atan2(Math.sin(Math.atan2(gx[b] - gx[a], gz[a] - gz[b]) - gh[i - 1]), Math.cos(Math.atan2(gx[b] - gx[a], gz[a] - gz[b]) - gh[i - 1])); }
  for (let i = 1; i < count - 1; i += 1) gk[i] = (gh[i + 1] - gh[i - 1]) / (2 * G);
  const roll = (a: Float64Array, s: number) => { const k = Math.min(count - 1.001, Math.max(0, s / G)), i = Math.floor(k); return a[i] + (a[i + 1] - a[i]) * (k - i); };

  // Height is a sum of small steps on the way out, and a place over the ground on the way home: one hands over to the other while it is level.
  const ys = new Float64Array(path.n); for (let i = 1; i < path.n; i += 1) ys[i] = ys[i - 1] + climb((i - 0.5) * STEP) * STEP;
  return {
    length: touch + rolling, touch,
    at(s) {
      if (s < 0) {
        let x = start.x, z = start.z;
        const parts = 24, d = -s / parts;
        for (let i = 0; i < parts; i += 1) { const a = (heading - skewed((i + 0.5) * d)) * RAD; x -= Math.sin(a) * d; z += Math.cos(a) * d; }
        return { x, y: start.y, z, heading: heading - skewed(-s), pitch: 0, bank: 0, curve: ((skewed(-s + 1e-4) - skewed(-s - 1e-4)) * RAD) / 2e-4 };
      }
      if (s >= touch) { const q = s - touch; return { x: roll(gx, q), y: start.y, z: roll(gz, q), heading: roll(gh, q) / RAD, pitch: attitude(q), bank: 0, curve: roll(gk, q) }; }
      const home = ramp(HOME, HOME + 2.4, s), curve = path.at(s);
      return {
        x: start.x + (read(path.x, path.n, s) - start.x), y: start.y + read(ys, path.n, s) * (1 - home) + descent(touch - s) * home, z: read(path.z, path.n, s), heading: read(path.h, path.n, s) / RAD, curve,
        // The nose comes up before the wheels leave, no further than the tail has room for, and the body is always a little steeper than the path.
        pitch: (6.2 * ramp(LIFT - 0.13, LIFT, s) + 6.3 * ramp(LIFT, LIFT + 0.4, s) - 6.5 * ramp(1.5, 4.2, s) - 2 * ramp(5, 8, s)) * (1 - home) + attitude(s - touch) * home,
        bank: Math.min(25, curve * 34),
      };
    },
  };
}

/**
 * Lining up: so far before the holding point, in km, it is still rolling, at first so many degrees short of the runway's direction. The turn is
 * made on the runway itself and is over 8 m before it stops, so it needs no taxiway that is not on the map.
 */
export const LINE_UP = 0.032;
const ASKEW = 48, skewed = (q: number) => ASKEW * ramp(0.008, LINE_UP, q);

/** Seconds into the take-off before the brakes are let go, and the speed it is flown away at, km/s. */
const HOLD = 1.1, AWAY = 0.12;
/** Distance gone `t` seconds into the take-off: even acceleration to the lift-off, then a steady climb away. */
export function rolled(t: number): number {
  const run = Math.max(0, t - HOLD), a = (AWAY * AWAY) / (2 * (LIFT - 0.02)) * ROLL_OUT, full = AWAY / a;
  return run < full ? 0.5 * a * run * run : 0.5 * a * full * full + AWAY * (run - full);
}

/** Moments of the film: the brakes are let go a moment after the first, the second is the end of the take-off as it is seen from outside. */
export const OFF = 3, CLIMB = 4.5, BOARD = 6.5;
const startOf = (g: number) => STARTS[RESTS.findIndex((r) => r === g)];
export const ROLL_FROM = startOf(CLIMB) - STRETCH[4], ROLLED = rolled(STRETCH[4]);
/** When the wheels touch, when it stands at its stand, in seconds of film. */
export const TOUCHDOWN = startOf(17) - 10, STANDS = FILM - 3.4;

/** A speed that goes from one value to the next without a jolt, and the way gone at it, exactly. */
type Pace = Array<readonly [t: number, v: number]>;
const gone = (pace: Pace, t: number) => {
  let sum = 0;
  for (let i = 1; i < pace.length; i += 1) { const [a, v] = pace[i - 1], [b, w] = pace[i], u = clamp01((t - a) / (b - a)); sum += (b - a) * (v * u + (w - v) * (u ** 3 - u ** 4 / 2)); if (t <= b) break; }
  return sum;
};
/** The same with one value left open, set so that it goes `far` in all. */
const paced = (pace: (free: number) => Pace, far: number): Pace => { const end = pace(0)[pace(0).length - 1][0], none = gone(pace(0), end), one = gone(pace(1), end); return pace((far - none) / (one - none)); };

/** Where the aircraft is at a moment of the film. It never waits for the page: the view may hold still while it flies on. */
export function timetable(flight: Flight): (film: number) => number {
  const climb = startOf(CLIMB), home = startOf(11) + 1.8, rolling = flight.length - flight.touch, LAND = 0.085;
  const out = paced((v) => [[climb, AWAY], [climb + 3, v], [startOf(BOARD) - 1, v], [startOf(8.4), 0.17], [home, 0.15]], HOME - ROLLED);
  const back = paced((v) => [[home, 0.15], [home + 5, v], [startOf(16) - 4, v], [TOUCHDOWN - 8, 0.13], [TOUCHDOWN - 2, 0.1], [TOUCHDOWN, LAND]], flight.touch - HOME);
  const ground = paced((v) => [[TOUCHDOWN, LAND], [TOUCHDOWN + 10.5, 0.026], [TOUCHDOWN + 14, v], [STANDS - 2.5, v], [STANDS, 0]], rolling);
  const lined = startOf(2.5), stops = ROLL_FROM - 0.4;
  return (t) => (t <= ROLL_FROM ? -LINE_UP * clamp01((stops - t) / (stops - lined)) ** 1.5 : t <= climb ? rolled(t - ROLL_FROM) : t <= home ? ROLLED + gone(out, t) : t <= TOUCHDOWN ? HOME + gone(back, t) : flight.touch + gone(ground, t));
}
/** How far it may fly on by itself while the visitor stays where they are: it slows so gently that it never seems to stop. Not near the ground. */
export const spareAt = (g: number) => 0.8 * ramp(4.2, CLIMB, g) * (1 - ramp(CLIMB, 5.4, g)) + 0.8 * ramp(5.9, BOARD, g) * (1 - ramp(15, 15.8, g)) + 0.16 * ramp(15.8, 16, g) * (1 - ramp(16.02, 16.24, g));
/** Seconds into the take-off at a moment of the film. */
export const clockAt = (film: number) => Math.min(STRETCH[4], Math.max(0, film - ROLL_FROM));
export { filmOf };
