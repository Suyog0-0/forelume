/**
 * How the airport's report is marked in the valley: each reading measured where it was made, in a form of its own.
 * Cloud is measured upward, to a ring at the reported base whose eighths show the reported cover. Visibility is measured outward over the
 * ground. Wind fills a windsock beside the runway. Every size here is a value of the report; what it does not give is not drawn.
 */
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, ShaderMaterial, Vector3 } from "three";
import { coverOktas, type CloudCover } from "../../../metarSky";
import { circle, FT_TO_KM, polyline, RAD, segments } from "../kit";
import { SKY, type Light } from "./air";

export interface Marked { group: Group; /** 0 to 1. */ set(v: number): void }
const fader = (parts: Array<{ opacity: number }>) => { const full = parts.map((m) => m.opacity); return (v: number) => parts.forEach((m, i) => { m.opacity = full[i] * v; }); };

/** How tall the eighths stand, so they are seen from the side as well as from below, in km. */
const TALL = 0.12;
/** The ring at a cloud base: eight parts, as many of them solid as the report counts eighths of sky covered. A range ends in a lighter one, and the clear ones are only outlined in a tint. */
export function baseRing(y: number, cover: CloudCover | null, radius: number, ink: Color): Marked {
  const group = new Group(), [least, most] = cover ? coverOktas(cover) : [8, 8];
  const thin = [0, TALL].map((up) => polyline(circle(radius, y + up, 96), ink, { width: 1.1, opacity: 0.55 }));
  const part = (from: number, to: number, opacity: number) => {
    const pos: number[] = [], index: number[] = [];
    for (let n = from; n < to; n += 1) for (let k = 0; k <= 10; k += 1) {
      const d = ((n + 0.07 + (0.86 * k) / 10) / 8) * 360 * RAD, i = pos.length / 3;
      pos.push(Math.sin(d) * radius, y, -Math.cos(d) * radius, Math.sin(d) * radius, y + TALL, -Math.cos(d) * radius);
      if (k < 10) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    const geo = new BufferGeometry(); geo.setAttribute("position", new Float32BufferAttribute(pos, 3)); geo.setIndex(index);
    return new Mesh(geo, new MeshBasicMaterial({ color: ink, transparent: true, opacity, side: DoubleSide, depthWrite: false }));
  };
  const bands = [...(least > 0 ? [part(0, least, 0.92)] : []), ...(most > least ? [part(least, most, 0.5)] : []), ...(most < 8 ? [part(most, 8, 0.13)] : [])];
  group.add(...thin, ...bands);
  return { group, set: fader([...thin, ...bands].map((l) => l.material)) };
}

/** A rule up the mast: a mark every 500 ft to the base, wider at each thousand. Above 6,000 ft only the thousands. */
export function heightRule(baseFt: number, stretch: number, ink: Color): Marked {
  const group = new Group(), step = baseFt > 6000 ? 1000 : 500, lines = [];
  for (let ft = step; ft < baseFt - step * 0.2; ft += step) lines.push(polyline(circle(ft % 1000 === 0 ? 0.26 : 0.13, ft * FT_TO_KM * stretch, 24), ink, { width: 1.6, opacity: 0.85 }));
  group.add(...lines);
  return { group, set: fader(lines.map((l) => l.material)) };
}

/** A rule along the ground from the airport to the reported distance: a mark every kilometre, longer at every fifth. */
export function groundRule(km: number, bearing: number, onGround: (x: number, z: number, up: number) => Vector3, color: Color): Marked {
  const group = new Group(), x = Math.sin(bearing * RAD), z = -Math.cos(bearing * RAD), along = Array.from({ length: 49 }, (_, i) => { const d = 0.3 + ((km - 0.3) * i) / 48; return onGround(x * d, z * d, 0.1); }), ticks: number[] = [];
  for (let d = 1; d < km - 0.05; d += 1) { const w = d % 5 === 0 ? 0.42 : 0.2; for (const s of [-w, w]) { const p = onGround(x * d - z * s, z * d + x * s, 0.1); ticks.push(p.x, p.y, p.z); } }
  const lines = [polyline(along, color, { width: 2, opacity: 0.95 }), ...(ticks.length ? [segments(ticks, color, { width: 2, opacity: 0.95 })] : [])];
  group.add(...lines);
  return { group, set: fader(lines.map((l) => l.material)) };
}

const SOCK_VERT = /* glsl */ `
  attribute vec3 color; attribute vec2 aWave; uniform float uTime, uLive; varying vec3 vN, vC;
  void main() {
    vec3 p = position; float u = aWave.x;
    p += vec3(0.0, sin(uTime * 5.1 - u * 5.0), cos(uTime * 3.7 - u * 4.0)) * u * u * uLive * 0.16;
    vN = normalize(mat3(modelMatrix) * normal); vC = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const SOCK_FRAG = /* glsl */ `
  ${SKY}
  uniform vec3 uKey, uKeyColor, uAmbient; varying vec3 vN, vC;
  void main() {
    vec3 n = normalize(vN); float sun = abs(dot(n, uKey)) * 0.35 + max(dot(n, uKey), 0.0) * 0.75; // cloth lets some light through
    gl_FragColor = vec4(kept(film(vC * (uKeyColor * sun + uAmbient * (0.75 + 0.35 * n.y)), uLift * 0.4)), 1.0);
  }
`;
/**
 * The windsock. Its five bands fill one by one, one for every three knots, as a real one does, and the rest hangs; it points the way the
 * wind blows to. With a variable wind it swings, and in a calm it hangs. Drawn half as large again as a real one. `at` is in km.
 */
export function windsock(o: { at: Vector3; kmh: number; toward: number | null; light: Light }) {
  const POST = 9.5, LONG = 5.4, BANDS = 5, SIDES = 14, STEPS = 30, pos: number[] = [], col: number[] = [], wave: number[] = [], index: number[] = [];
  const filled = o.kmh / 1.852 / 3, orange = new Color("#e4511b"), white = new Color("#f1efe9"), steel = new Color("#8d9196"), red = new Color("#c8401c");
  const push = (p: number[], c: Color, w = 0) => { pos.push(...p); col.push(c.r, c.g, c.b); wave.push(w, 0); return pos.length / 3 - 1; };
  // The post, with a red band at its foot and head.
  for (const [y0, y1, r, c] of [[0, 1.2, 0.16, red], [1.2, POST - 0.8, 0.11, steel], [POST - 0.8, POST + 0.5, 0.11, red]] as const) for (let k = 0; k < 10; k += 1) {
    const a = (k / 10) * Math.PI * 2, b = ((k + 1) / 10) * Math.PI * 2, q = [[Math.cos(a) * r, y0, Math.sin(a) * r], [Math.cos(b) * r, y0, Math.sin(b) * r], [Math.cos(b) * r, y1, Math.sin(b) * r], [Math.cos(a) * r, y1, Math.sin(a) * r]].map((v) => push(v, c));
    index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
  }
  // The cloth, downwind along +x: each band level while the wind fills it, falling where it does not.
  let x = 0.35, y = POST;
  for (let i = 0; i < STEPS; i += 1) {
    const u0 = i / STEPS, u1 = (i + 1) / STEPS, band = Math.min(BANDS - 1, Math.floor(u0 * BANDS)), fill = Math.min(1, Math.max(0, filled - u0 * BANDS + 0.4)), fall = (6 + (1 - fill) * 70) * RAD, nx = x + (Math.cos(fall) * LONG) / STEPS, ny = y - (Math.sin(fall) * LONG) / STEPS;
    const ring = (u: number, cx: number, cy: number) => Array.from({ length: SIDES }, (_, k) => { const a = (k / SIDES) * Math.PI * 2, r = (0.72 - 0.34 * u) * (0.62 + 0.38 * fill); return push([cx + Math.sin(fall) * Math.sin(a) * r, cy + Math.cos(fall) * Math.sin(a) * r, Math.cos(a) * r * (0.6 + 0.4 * fill)], band % 2 ? white : orange, u); });
    const a = ring(u0, x, y), b = ring(u1, nx, ny);
    for (let k = 0; k < SIDES; k += 1) { const n = (k + 1) % SIDES; index.push(a[k], b[k], b[n], a[k], b[n], a[n]); }
    x = nx; y = ny;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new Float32BufferAttribute(col, 3)); geo.setAttribute("aWave", new Float32BufferAttribute(wave, 2)); geo.setIndex(index); geo.computeVertexNormals();
  const time = { value: 0 }, mesh = new Mesh(geo, new ShaderMaterial({ vertexShader: SOCK_VERT, fragmentShader: SOCK_FRAG, side: DoubleSide, uniforms: { ...o.light, uTime: time, uLive: { value: Math.min(1, 0.25 + filled / 5) } } }));
  mesh.position.copy(o.at); mesh.scale.setScalar(0.001);
  return {
    mesh,
    /** Where its name is set, in km. */
    name: o.at.clone().add(new Vector3(0, (POST + 1.6) * 0.001, 0)),
    set(t: number) { time.value = t; const a = o.toward ?? 200 + 70 * Math.sin(t * 0.23) + 30 * Math.sin(t * 0.61); mesh.rotation.y = -(a - 90 + Math.sin(t * 1.3) * 3) * RAD; },
  };
}
