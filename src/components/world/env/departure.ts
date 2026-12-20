/**
 * Directs the departure: where the aircraft is, and the one camera move that follows it. The eye stands ahead of the left
 * wing looking back, so the airport is already beyond the aircraft; it then goes in through the captain's window, still looking the
 * same way, and the glass on the far side frames the airport that has just been left. There is no cut, and nothing is turned round.
 */
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3, type PerspectiveCamera, type WebGLRenderer } from "three";
import { BOARD, CLIMB, clockAt, flightFrom, flownAt, LIFT, OFF, spareAt } from "../../../flight";
import { monotone, ramp } from "../../../journey";
import type { Light } from "./air";
import { createAircraft, loadAircraft, modelHere, type DeckData } from "./aircraft";
import type { Frame } from "./airport";

const M = 0.001, RAD = Math.PI / 180;
/** When the flight deck is left again, and when the view has gone back to the whole valley. */
const LEAVE = 15, WIDE = 15.96;

/** x right, y up, z back, in metres from where the main wheels stand; then degrees right of the nose, degrees up, and the lens. */
type Row = [when: number, x: number, y: number, z: number, right: number, up: number, lens: number];
const curveOf = (rows: Row[]) => { const at = monotone(rows.map((r) => r[0])), c = [1, 2, 3, 4, 5, 6].map((k) => at(rows.map((r) => r[k]))), lo = rows[0][0], hi = rows[rows.length - 1][0]; return (q: number, out: number[]) => { const u = Math.min(hi, Math.max(lo, q)); c.forEach((f, i) => { out[i] = f(u); }); }; };

/** The take-off, by the clock: low beside the runway, level with it past the terminal, then ahead and above. */
const ROLLING = curveOf([
  [0, -33, 2.3, -44, 139, 1.5, 33], [2.5, -35, 2.2, -38, 135, 1.8, 34], [6, -39, 2.4, -20, 115, 2.2, 36], [9, -41, 2.7, -8, 101, 2.6, 37], [11, -41, 3.4, -10, 104, 3.2, 37], [12.5, -35, 6, -24, 124, -2, 36], [14.1, -22, 9.5, -45, 154, -8, 36],
]);
/** Then in through the left window and across to the right-hand seat. */
const BOARDING = curveOf([
  [CLIMB, -22, 9.5, -45, 154, -8, 36], [5.05, -20, 8, -38, 149, -9, 38], [5.5, -9.5, 5.5, -22.5, 130, -5, 42], [5.75, -3.2, 4.74, -16.1, 121, -4, 46], [5.9, -1.75, 4.68, -15.2, 117, -5, 48], [6.12, -0.75, 4.68, -14.98, 113, -5, 48],
  [BOARD, 0.34, 4.66, -14.82, 109, -5, 46],
]);
const SEATED = curveOf([
  [BOARD, 0.34, 4.66, -14.82, 109, -5, 46], [8.4, 0.28, 4.67, -14.82, 102, -11, 47], [11, 0.26, 4.67, -14.84, 101, -11.5, 47], [12, 0.36, 4.71, -14.60, 7, -9, 49], [13, 0.36, 4.71, -14.60, 5, -9, 49], [14.07, 0.34, 4.71, -14.60, 4, -9, 49], [LEAVE, 0.33, 4.71, -14.60, 3, -8, 49],
]);
/** Out through the captain's window without turning round, and left behind: the aircraft goes on toward the mountains. */
const LEAVING = curveOf([
  [LEAVE, 0.33, 4.71, -14.60, 3, -8, 49], [15.13, -0.62, 4.70, -14.98, 6, -5, 49], [15.24, -1.74, 4.69, -15.16, 16, -4, 47], [15.31, -4.8, 5.1, -13.5, 40, -3, 46], [15.4, -11.5, 6.4, 2, 48, -5, 44], [15.5, -17, 8.6, 26, 33, -8, 42], [15.62, -17, 12.5, 58, 17, -9, 38], [16, -10, 22, 130, 6, -9, 32],
]);
/** Where the displays stand, seen from the seat: beside the visitor over the console, then round to the front as the hours ahead come up. */
const BESIDE = 102, BEFORE = 9, REACH = 0.8;
const TALL_SEATED = { right: 1, up: -5, lens: 15 };

const turnOf = (right: number, up: number, out: Quaternion) => out.setFromAxisAngle(Y, -right * RAD).multiply(tip.setFromAxisAngle(X, up * RAD));
/** The share of its spare way it has flown. Kept between scenes, so new data does not move the aircraft. */
let spare = 0;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), tip = new Quaternion();

export function createDeparture(o: { light: Light; dark: boolean; small: boolean; deck: DeckData | null; frame: Frame; groundAt: (x: number, z: number) => number; onReady: () => void }) {
  const f = o.frame, north = (Math.atan2(f.ux, -f.uz) / RAD + 360) % 360, along = 0.9;
  const start = { x: f.cx + f.ux * along, y: 0, z: f.cz + f.uz * along };
  const flight = flightFrom(start, north + 180);
  const craft = createAircraft({ light: o.light, dark: o.dark, small: o.small, deck: o.deck, runway: { heading: north, len: f.len } });
  /** The ground under the wheels while there is any, then the height at which it left it. */
  const lifted = flight.at(LIFT), base = o.groundAt(lifted.x, lifted.z);

  // ---- The stand the displays are projected from -------------------------------------------------
  // `holo` is in the instrument's own units; everything outside it is in metres about the aircraft.
  const stand = new Group(), holo = new Group();
  stand.rotation.order = "YXZ"; stand.rotation.x = -17 * RAD;
  stand.add(holo); craft.craft.add(stand);
  const beamMat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uAlpha, uTime; varying vec2 vUv; void main() { float rays = 0.72 + 0.28 * sin(vUv.x * 61.0 + sin(vUv.x * 17.0 + uTime * 0.35) * 2.0); float side = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x); gl_FragColor = vec4(vec3(0.42, 0.62, 0.92), uAlpha * rays * side * mix(0.34, 0.05, vUv.y)); }",
  });
  const beamGeo = new BufferGeometry();
  beamGeo.setAttribute("position", new Float32BufferAttribute([-0.3, -0.205, 0.028, 0.3, -0.205, 0.028, 0.36, 0.0, 0, -0.36, 0.0, 0], 3)); beamGeo.setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); beamGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const beam = new Mesh(beamGeo, beamMat); beam.renderOrder = 1; stand.add(beam);

  let lastG = 0, place = flight.at(0), metres = 0, within = 0, failed = false, asked = false, rehearsed = false;
  const eye = new Vector3(), turn = new Quaternion(), level = new Quaternion(), body = new Quaternion(), frameTurn = new Quaternion(), row: number[] = [0, 0, 0, 0, 0, 0], from = new Vector3(), to = new Vector3(), look = new Matrix4(), lookTurn = new Quaternion(), here = new Vector3();

  return {
    craft, holo, stand,
    /** True where the camera is the departure's, and not the valley's. */
    active: (g: number) => g > 2.5 && g < WIDE,
    load(renderer: WebGLRenderer) {
      if (asked) return; asked = true;
      if (modelHere) { void craft.fit(modelHere, renderer, true); craft.place(place, Math.max(0, metres), 0, within); o.onReady(); return; }
      loadAircraft().then((m) => craft.fit(m, renderer)).then(o.onReady).catch(() => { failed = true; }); // not asked for again until the scene is built anew: the displays stand without it
    },
    get failed() { return failed; },
    frame(g: number, t: number, dt: number) {
      const room = spareAt(g);
      // While nobody scrolls it flies on by itself, ever more gently; that share is given back as the journey moves on.
      if (room < 0.001) spare = 0; else if (dt > 0 && Math.abs(g - lastG) < 0.02) spare += (1 - spare) * Math.min(0.5, (dt * (g < 5.5 ? 0.1 : 0.028)) / room) * (1 - ramp(0, 0.012, Math.abs(g - lastG) / Math.max(dt, 1e-3)) * 0.8);
      lastG = g;
      const s = flownAt(g) + spare * room;
      place = flight.at(s);
      const under = o.groundAt(place.x, place.z), airborne = ramp(LIFT - 0.02, LIFT + 0.3, s);
      place.y += under + (base - under) * airborne;
      if (airborne < 1) { const ahead = flight.at(s + 0.05); place.pitch += (Math.atan2(o.groundAt(ahead.x, ahead.z) - under, 0.05) / RAD) * (1 - airborne); }
      metres = (place.y - under) / M;
      within = g < 10 ? ramp(5.84, 5.92, g) : 1 - ramp(15.2, 15.25, g);
      craft.place(place, Math.max(0, metres), t, within);
      beamMat.uniforms.uTime.value = t;
    },
    /** How strongly the displays stand, 0 to 1: the beam they ride on and the light they give. */
    project(v: number, g: number) {
      const round = ramp(11.12, 11.92, g), a = (BESIDE + (BEFORE - BESIDE) * round) * RAD; SEATED(Math.min(LEAVE, Math.max(8.4, g)), seat);
      stand.position.set(seat[0] + Math.sin(a) * (REACH + 0.04 * round), 4.185 + 0.085 * round, seat[2] - Math.cos(a) * (REACH + 0.04 * round)); stand.rotation.y = -a; craft.glow.position.copy(stand.position).y += 0.13;
      beamMat.uniforms.uAlpha.value = v; beam.visible = v > 0.01; stand.visible = v > 0.001; craft.lit(v);
    },
    /** The camera here, given where the valley's own camera would be. */
    camera(g: number, narrow: boolean, valleyEye: Vector3, valleyAim: Vector3): { eye: Vector3; turn: Quaternion; lens: number; near: number } {
      const p = craft.at;
      if (g < CLIMB) ROLLING(clockAt(g), row); else if (g < BOARD) BOARDING(g, row); else if (g < LEAVE) SEATED(g, row);
      else LEAVING(g, row);
      const seated = g < 10 ? ramp(5.9, 6.4, g) : 1 - ramp(15, 15.2, g);
      const pull = narrow ? 1 + 0.8 * (1 - ramp(4.9, 5.6, g)) * (g < 10 ? 1 : 0) : 1;
      level.setFromAxisAngle(Y, -place.heading * RAD); body.copy(craft.craft.quaternion);
      frameTurn.slerpQuaternions(level, body, g < 10 ? ramp(4.9, 5.45, g) : 1 - ramp(15.36, 15.55, g));
      const tall = narrow ? seated * ramp(BOARD, 8.2, g < 10 ? g : 9) : 0;
      from.set(row[0] * pull, 3 + (row[1] - 3) * (narrow ? pull : 1), row[2] * pull).applyQuaternion(frameTurn); // metres from the aircraft
      turnOf(row[3] + TALL_SEATED.right * tall, row[4] + (TALL_SEATED.up + 1.5 * ramp(11.1, 11.9, g)) * tall, turn).premultiply(frameTurn);
      let lens = row[5] + (narrow ? 4 + TALL_SEATED.lens * seated * 0.75 + 7 * seated * ramp(11.1, 11.9, g) : 0);
      // To and from the valley: the direction swings round while the distance shrinks by the same share each moment, as a descent looks.
      const join = g < 10 ? 1 - ramp(2.52, OFF - 0.02, g) : ramp(15.6, WIDE, g);
      if (join > 0) {
        to.copy(valleyEye).sub(p).divideScalar(M);
        const a = from.length(), b = to.length(), far = a * (b / a) ** join;
        from.normalize().lerp(to.normalize(), join).normalize().multiplyScalar(far);
        here.copy(from).multiplyScalar(M).add(p);
        look.lookAt(here, valleyAim, Y); lookTurn.setFromRotationMatrix(look); turn.slerp(lookTurn, ramp(0.25, 1, join)); lens += (30 - lens) * join;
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
      if (g <= 2.2 || (!craft.ready && !stand.visible)) return;
      const dx = f.cx - place.x, dz = f.cz - place.z, bearing = Math.atan2(dx, -dz) / RAD;
      craft.render(renderer, camera, place, { right: ((bearing - place.heading + 540) % 360) - 180, km: Math.hypot(dx, dz) }, t);
    },
    /** From the instrument's own units to the world. */
    toWorld(v: Vector3): Vector3 { return holo.localToWorld(v).multiplyScalar(M).add(craft.at); },
    toHolo(v: Vector3): Vector3 { return holo.worldToLocal(v.sub(craft.at).divideScalar(M)); },
    dispose() { beamGeo.dispose(); beamMat.dispose(); craft.dispose(); },
  };
}
const seat: number[] = [0, 0, 0, 0, 0, 0];
