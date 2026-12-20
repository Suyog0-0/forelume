/**
 * Directs the flight: where the aircraft is, and the one camera move that follows it out and home. The eye stands ahead of the left
 * wing looking back, so the airport is already beyond the aircraft; it then goes in through the captain's window, still looking the
 * same way, and the glass on the far side frames the airport that has just been left. It comes out again by the same window while the
 * aircraft turns for home, follows it in over the threshold, runs beside it as it lands, and stands still once it has parked. There is no cut.
 */
import { Group, Matrix4, Quaternion, Vector3, type PerspectiveCamera, type WebGLRenderer } from "three";
import { BOARD, CLIMB, HOME, clockAt, flightFrom, LIFT, OFF, spareAt, STANDS, timetable } from "../../../flight";
import { END, FILM, monotone, ramp } from "../../../journey";
import type { Light } from "./air";
import { CABIN_FIT, createAircraft, loadAircraft, modelHere, type DeckData, type Rig } from "./aircraft";
import type { Frame } from "./airport";

const M = 0.001, RAD = Math.PI / 180;
/** When the flight deck is left again. */
const LEAVE = 15;
/** Until here it is not drawn, nor its shadow. */
const SHOWN = 2.2;

/** x right, y up, z back, in metres from where the main wheels stand; then degrees right of the nose, degrees up, and the lens. */
type Row = [when: number, x: number, y: number, z: number, right: number, up: number, lens: number];
const curveOf = (rows: Row[]) => { const at = monotone(rows.map((r) => r[0])), c = [1, 2, 3, 4, 5, 6].map((k) => at(rows.map((r) => r[k]))), lo = rows[0][0], hi = rows[rows.length - 1][0]; return (q: number, out: number[]) => { const u = Math.min(hi, Math.max(lo, q)); c.forEach((f, i) => { out[i] = f(u); }); }; };

/** Places on board were laid out in a larger cabin; this is where they are in the one it has. */
const aboard = ([when, x, y, z, ...gaze]: Row): Row => [when, x * CABIN_FIT.k, (y - CABIN_FIT.y0) * CABIN_FIT.k + CABIN_FIT.y1, (z + CABIN_FIT.gearWas) * CABIN_FIT.k - CABIN_FIT.gear, ...gaze];

/** The take-off, by the clock: low beside the runway, level with it past the terminal, then ahead and above. */
const ROLLING = curveOf([
  [0, -24, 2.2, -32, 139, 2.6, 33], [2.5, -26, 2.1, -27, 135, 3, 34], [6, -30, 2.3, -14, 114, 3, 36], [9, -31, 2.6, -5, 99, 3.2, 37], [11, -31, 3.2, -7, 103, 3.4, 37], [12.5, -27, 5, -18, 124, -1, 36], [14.1, -16.5, 7.4, -33, 154, -7, 36],
]);
/** Then in through the left window and across to the right-hand seat. */
const BOARDING = curveOf([
  [CLIMB, -16.5, 7.4, -33, 154, -7, 36], [5.05, -15, 6.2, -28, 149, -8, 38], [5.5, -6.9, 3.5, -16.2, 130, -4, 42],
  ...([[5.75, -3.2, 4.74, -16.1, 121, -4, 46], [5.9, -1.75, 4.68, -15.2, 117, -5, 48], [6.12, -0.75, 4.68, -14.98, 113, -5, 48], [BOARD, 0.34, 4.66, -14.82, 109, -5, 46]] as Row[]).map(aboard),
]);
const SEATED = curveOf(([
  [BOARD, 0.34, 4.66, -14.82, 109, -5, 46], [8.4, 0.28, 4.67, -14.82, 102, -11, 47], [11, 0.26, 4.67, -14.84, 101, -11.5, 47], [12, 0.36, 4.71, -14.60, 7, -9, 49], [13, 0.36, 4.71, -14.60, 5, -9, 49], [14.07, 0.34, 4.71, -14.60, 4, -9, 49], [LEAVE, 0.33, 4.71, -14.60, 3, -8, 49],
] as Row[]).map(aboard));
/**
 * Out through the captain's window without turning round, and in behind the aircraft for the last turn; then abreast of it, low, for the
 * wheels, and along the runway beside it. From where it leaves the runway the rows turn by themselves (`facing`), slower than it does.
 */
const LEAVING = curveOf([
  ...([[LEAVE, 0.33, 4.71, -14.60, 3, -8, 49], [15.13, -0.62, 4.70, -14.98, 6, -5, 49], [15.24, -1.74, 4.69, -15.16, 14, -4, 47], [15.31, -5.6, 5.1, -14.6, 29, -3, 46]] as Row[]).map(aboard),
  // Wide of the propeller and the wing tip.
  [15.4, -16, 5, -3, 47, -3, 44], [15.5, -18.5, 6.6, 16, 37, -6, 42], [15.62, -15, 8.4, 32, 22, -8, 39], [15.8, -13, 7.8, 38, 17, -6, 36], [16, -15, 6.6, 35, 20, -4, 35],
  [16.16, -25, 4.8, 21, 53, -2, 35], [16.36, -30, 3, 0, 89, 1.5, 34], [16.48, -31, 2.4, -8, 103, 2.6, 33], [16.62, -31, 2.4, -12, 110, 2.8, 33], [17, -32, 3.2, -9, 105, 1.4, 34], [17.4, -25, 8, 12, 63, -9, 34], [17.7, -22, 13.6, 25, 42, -15, 34], [END, -20, 17, 33, 29, -18, 34],
]);
/**
 * The two recorders the weather is read on, each a housing built into the model (aircraft.py, `recorder`) with a slot that its glass
 * rises from: what has happened stands on the side console, under the window the airport is seen through; what is to come stands on
 * the hood, against the land ahead. Degrees right of the nose from the seat, metres away, height of the slot, lean, and scale.
 */
export const RECORDERS = [{ right: 102, reach: 0.8, up: 4.173, lean: -17, scale: 1 }, { right: 9, reach: 1.18, up: 4.421, lean: -6, scale: 1.36 }]
  .map((r) => ({ ...r, reach: r.reach * CABIN_FIT.k, up: (r.up - CABIN_FIT.y0) * CABIN_FIT.k + CABIN_FIT.y1, scale: r.scale * CABIN_FIT.k }));
/** Halfway round from one to the other, while both are empty. */
export const AHEAD_FROM = 11.5;
const TALL_SEATED = { right: 1, up: -5, lens: 15 };

const turnOf = (right: number, up: number, out: Quaternion) => out.setFromAxisAngle(Y, -right * RAD).multiply(tip.setFromAxisAngle(X, up * RAD));
/** The share of its spare way it has flown. Kept between scenes, so new data does not move the aircraft. */
let spare = 0;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), tip = new Quaternion();

export function createDeparture(o: { light: Light; dark: boolean; small: boolean; deck: DeckData | null; frame: Frame; groundAt: (x: number, z: number) => number; onReady: () => void }) {
  const f = o.frame, north = (Math.atan2(f.ux, -f.uz) / RAD + 360) % 360, along = 0.9;
  const start = { x: f.cx + f.ux * along, y: 0, z: f.cz + f.uz * along };
  const flight = flightFrom(start, north + 180, along * 1000), flownAt = timetable(flight);
  /** Which way the rows of the way in are laid: with the aircraft in the air and on the runway, then round to the stand at an even pace. */
  const stood = flight.at(flight.length).heading, facing = (g: number) => (g < OFF ? runwayIn - 360 : g < 17 ? place.heading : place.heading + (runwayIn + (stood - runwayIn) * ramp(17, 17.95, g) - place.heading) * ramp(17, 17.04, g));
  const runwayIn = north + 540;
  const craft = createAircraft({ light: o.light, dark: o.dark, small: o.small, deck: o.deck, runway: { heading: north, len: f.len } });
  /** The holding point: the eye waits there while the aircraft is still lining up. */
  const held = new Vector3(start.x, o.groundAt(start.x, start.z), start.z);
  /** The ground under the wheels while there is any, then the height at which it left it. */
  const lifted = flight.at(LIFT), base = o.groundAt(lifted.x, lifted.z);

  // ---- Where the glass stands --------------------------------------------------------------------
  // `holo` is in the instrument's own units; everything outside it is in metres about the aircraft.
  const stand = new Group(), holo = new Group();
  stand.rotation.order = "YXZ";
  stand.add(holo); craft.craft.add(stand);

  const rig: Rig = { gear: 1, flaps: 0, prop: 0, spin: 1, roll: 0, load: 1, noseLoad: 1, steer: 0 };
  let lastG = 0, place = flight.at(0), metres = 0, within = 0, failed = false, asked = false, rehearsed = false;
  const eye = new Vector3(), turn = new Quaternion(), level = new Quaternion(), body = new Quaternion(), frameTurn = new Quaternion(), row: number[] = [0, 0, 0, 0, 0, 0], from = new Vector3(), to = new Vector3(), look = new Matrix4(), lookTurn = new Quaternion(), here = new Vector3();

  return {
    craft, holo, stand,
    /** True where the camera is the departure's, and not the valley's. */
    active: (g: number) => g > 2.5,
    load(renderer: WebGLRenderer) {
      if (asked) return; asked = true;
      if (modelHere) { void craft.fit(modelHere, renderer, true); craft.place(place, Math.max(0, metres), 0, within, rig); o.onReady(); return; }
      loadAircraft().then((m) => craft.fit(m, renderer)).then(o.onReady).catch(() => { failed = true; }); // not asked for again until the scene is built anew: the displays stand without it
    },
    get failed() { return failed; },
    frame(g: number, film: number, t: number, dt: number) {
      const room = spareAt(g);
      // While nobody scrolls it flies on by itself, ever more gently; that share is given back as the journey moves on.
      if (room < 0.001) spare = 0; else if (dt > 0 && Math.abs(g - lastG) < 0.02) spare += (1 - spare) * Math.min(0.5, (dt * (g < 5.5 ? 0.1 : 0.028)) / room) * (1 - ramp(0, 0.012, Math.abs(g - lastG) / Math.max(dt, 1e-3)) * 0.8);
      lastG = g;
      const s = Math.min(flight.length, flownAt(film) + spare * room), past = s - flight.touch;
      place = flight.at(s);
      const under = o.groundAt(place.x, place.z), airborne = ramp(LIFT - 0.02, LIFT + 0.3, s) * (1 - ramp(-1.4, -0.08, past));
      place.y += under + (base - under) * airborne;
      if (airborne < 1) { const q = Math.min(flight.length, Math.max(0.05, s + 0.025)), ahead = flight.at(q), back = flight.at(q - 0.05); place.pitch += (Math.atan2(o.groundAt(ahead.x, ahead.z) - o.groundAt(back.x, back.z), 0.05) / RAD) * (1 - airborne); }
      metres = (place.y - under) / M;
      within = g < 10 ? ramp(5.84, 5.92, g) : 1 - ramp(15.2, 15.25, g);
      // What a crew would do with it: gear away once it climbs and out again on the last turn, flap for both ends, and at the stand the propellers run down.
      rig.gear = 1 - ramp(LIFT + 0.3, LIFT + 0.9, s) * (1 - ramp(-2.3, -1.3, past));
      rig.flaps = s < HOME ? 0.45 * (1 - ramp(1.4, 2.2, s)) : (0.45 * ramp(-4.5, -3.4, past) + 0.55 * ramp(-1.9, -1, past)) * (1 - ramp(0.62, 0.8, past));
      rig.spin = 1 - ramp(STANDS + 0.4, FILM, film); rig.prop = (rig.prop + dt * 21 * rig.spin) % (Math.PI * 2);
      rig.roll = (s * 1000) / 0.43;
      // The main wheels take the weight with a give and a small return; the nose wheel comes down after them.
      rig.load = past < -1 ? 1 - ramp(LIFT - 0.03, LIFT + 0.02, s) : ramp(-0.002, 0.012, past) * (1 + 0.45 * Math.exp(-(((past - 0.02) / 0.016) ** 2)));
      rig.noseLoad = past < -1 ? 1 - ramp(LIFT - 0.14, LIFT - 0.05, s) : ramp(0.15, 0.2, past) * (1 + 0.3 * Math.exp(-(((past - 0.21) / 0.02) ** 2)));
      rig.steer = airborne < 0.5 ? Math.max(-55, Math.min(55, Math.atan(place.curve * 0.0108) / RAD)) : 0;
      // The wheels hang lower with no weight on them and rise under more of it: the body moves, so that they stay on the ground.
      place.y += 0.2 * (1 - rig.load) * M;
      craft.place(place, Math.max(0, metres), t, within, rig);
      if (g <= SHOWN) craft.cast.uPlaneOn.value = 0;
    },
    /** Sets the glass on the recorder in use, risen by `v`, 0 to 1. Returns how large it is drawn there. */
    project(v: number, g: number, upright: boolean): number {
      const r = RECORDERS[g < AHEAD_FROM ? 0 : 1], a = r.right * RAD; SEATED(g < AHEAD_FROM ? 8.4 : 12, seat);
      stand.position.set(seat[0] + Math.sin(a) * r.reach, r.up, seat[2] - Math.cos(a) * r.reach); stand.rotation.set(r.lean * RAD, -a, 0);
      craft.glow.position.copy(stand.position).y += 0.1 * CABIN_FIT.k; stand.visible = v > 0.001; craft.lit(v, upright);
      return r.scale;
    },
    /** The camera here, given where the valley's own camera would be. */
    camera(g: number, film: number, narrow: boolean, valleyEye: Vector3, valleyAim: Vector3): { eye: Vector3; turn: Quaternion; lens: number; near: number } {
      const p = g < OFF ? held : craft.at;
      if (g < CLIMB) ROLLING(clockAt(film), row); else if (g < BOARD) BOARDING(g, row); else if (g < LEAVE) SEATED(g, row);
      else LEAVING(g, row);
      const seated = g < 10 ? ramp(5.9, 6.4, g) : 1 - ramp(15, 15.2, g);
      // A tall view is narrow: it stands further off, furthest where the aircraft is seen from the side.
      const pull = narrow ? 1 + (g < 10 ? (1.7 - 0.9 * ramp(4.1, 4.5, g)) * (1 - ramp(4.9, 5.6, g)) : ramp(15.4, 15.75, g) * (1.1 + 0.6 * ramp(16.1, 16.4, g) - 0.5 * ramp(17, 17.7, g))) : 1;
      level.setFromAxisAngle(Y, -facing(g) * RAD); body.copy(craft.craft.quaternion);
      frameTurn.slerpQuaternions(level, body, g < 10 ? ramp(4.9, 5.45, g) : 1 - ramp(15.36, 15.55, g));
      const tall = narrow ? seated * ramp(BOARD, 8.2, g < 10 ? g : 9) : 0;
      from.set(row[0] * pull, 3 + (row[1] - 3) * (narrow ? pull : 1), row[2] * pull).applyQuaternion(frameTurn); // metres from the aircraft
      turnOf(row[3] + TALL_SEATED.right * tall, row[4] + (TALL_SEATED.up + 1.5 * ramp(11.1, 11.9, g)) * tall, turn).premultiply(frameTurn);
      let lens = row[5] + (narrow ? 4 + TALL_SEATED.lens * seated * 0.75 + 7 * seated * ramp(11.1, 11.9, g) : 0);
      // From the valley: the direction swings round while the distance shrinks by the same share each moment, as a descent looks.
      const join = 1 - ramp(2.52, OFF - 0.02, g);
      if (join > 0) {
        to.copy(valleyEye).sub(p).divideScalar(M);
        const a = from.length(), b = to.length(), far = a * (b / a) ** join;
        from.normalize().lerp(to.normalize(), join).normalize().multiplyScalar(far);
        // Place and gaze swing round together, from one end's to the other's. Aimed afresh on the way, it would whip round as it passes.
        look.lookAt(valleyEye, valleyAim, Y); lookTurn.setFromRotationMatrix(look); turn.slerp(lookTurn, join); lens += (30 - lens) * join;
      }
      eye.copy(from).multiplyScalar(M).add(p);
      const clear = (eye.y - o.groundAt(eye.x, eye.z)) / M;
      if (clear < 1.8 && join < 1) eye.y += (1.8 - clear) * M;
      return { eye, turn, lens, near: Math.min(0.3, Math.max(0.0012, (Math.max(clear, 1.8) * 0.9) * M)) };
    },
    prepare(renderer: WebGLRenderer, t: number) {
      if (!craft.ready) return;
      // Once the opening has come to rest, or at once if the visitor is already on the way.
      if (!rehearsed && (lastG > 0.2 || t > 4.5)) { rehearsed = true; stand.visible = true; craft.rehearse(renderer); }
      craft.prepare(renderer);
    },
    render(renderer: WebGLRenderer, camera: PerspectiveCamera, g: number, t: number) {
      if (g <= SHOWN || (!craft.ready && !stand.visible)) return;
      const dx = f.cx - place.x, dz = f.cz - place.z, bearing = Math.atan2(dx, -dz) / RAD;
      craft.render(renderer, camera, place, { right: ((bearing - place.heading + 540) % 360) - 180, km: Math.hypot(dx, dz) }, t);
    },
    /** From the instrument's own units to the world. */
    toWorld(v: Vector3): Vector3 { return holo.localToWorld(v).multiplyScalar(M).add(craft.at); },
    toHolo(v: Vector3): Vector3 { return holo.worldToLocal(v.sub(craft.at).divideScalar(M)); },
    dispose() { craft.dispose(); },
  };
}
const seat: number[] = [0, 0, 0, 0, 0, 0];
