/**
 * The Kathmandu Valley and the Himalaya behind it, from surveyed heights.
 * Literal: every height, the runway's place, direction and length, the direction of the light.
 * Illustrative: ground cover, which follows height and slope, and the lights of the city at night.
 */
import { BufferAttribute, BufferGeometry, DataTexture, DataUtils, Float32BufferAttribute, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from "three";
import { clamp01, ramp } from "../../../journey";
import { RAD, type Palette } from "../kit";
import { noiseMaps, SKY, type Light } from "./air";

/** Degrees from the centre, south to north and west to east; `steps` are metres, each from the sample before it. */
interface Grid { lat: number[]; lon: number[]; rows: number; cols: number; steps: number[] }
export interface Terrain { center: { lat: number; lon: number }; near: Grid; north: Grid; far: Grid }

export const KM_PER_DEG = 111.32;
export const VALLEY_STRETCH = 2.5; // vertical exaggeration, stated on the page
const SUNK = 0.985; // how far the land goes down when it lies flat

/** How much of the land's height is left at distance `r` when the lowering has run `k` of its course. It spreads from the airport; the far ranges stay. */
export function standing(r: number, k: number) {
  return 1 - SUNK * ramp(0, 1, clamp01(k * 1.7 - 0.7 * Math.min(1, r / 34))) * (1 - ramp(32, 62, r));
}
const STANDING = /* glsl */ `
  uniform float uLow;
  float ramp01(float a, float b, float v) { return smoothstep(a, b, v); }
  float standing(float r) { return 1.0 - ${SUNK} * smoothstep(0.0, 1.0, clamp(uLow * 1.7 - 0.7 * min(1.0, r / 34.0), 0.0, 1.0)) * (1.0 - smoothstep(32.0, 62.0, r)); }
`;

const cubic = (a: number, b: number, c: number, d: number, f: number) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
function surface(g: Grid, lat: number) {
  const perLon = KM_PER_DEG * Math.cos(lat * RAD), { rows, cols } = g;
  const box = { west: g.lon[0] * perLon, east: g.lon[1] * perLon, top: -g.lat[1] * KM_PER_DEG, bottom: -g.lat[0] * KM_PER_DEG };
  let sum = 0;
  const heights = Float32Array.from(g.steps, (d) => (sum += d));
  const cell = (r: number, c: number) => heights[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const at = (x: number, z: number) => {
    const col = ((x - box.west) / (box.east - box.west)) * (cols - 1), row = ((z - box.top) / (box.bottom - box.top)) * (rows - 1);
    const c = Math.floor(col), r = Math.floor(row), fc = col - c, fr = row - r;
    const across = (k: number) => cubic(cell(k, c - 1), cell(k, c), cell(k, c + 1), cell(k, c + 2), fc);
    return cubic(across(r - 1), across(r), across(r + 1), across(r + 2), fr);
  };
  return { box, at };
}

export interface Relief { heightAt(x: number, z: number): number; near: number; edge: number }
let reliefCache: { terrain: Terrain; relief: Relief } | null = null;
export function reliefOf(terrain: Terrain): Relief {
  if (reliefCache?.terrain === terrain) return reliefCache.relief;
  const { lat } = terrain.center;
  const near = surface(terrain.near, lat), north = surface(terrain.north, lat), far = surface(terrain.far, lat);
  const rim = Math.min(near.box.east, near.box.bottom), hill = north.box.bottom;
  const relief: Relief = {
    near: rim, edge: Math.min(far.box.east, far.box.bottom),
    // Each survey hands over to the coarser one around it across a few kilometres, so there is no seam.
    heightAt(x, z) {
      const k = 1 - ramp(rim - 3.5, rim - 0.3, Math.max(Math.abs(x), Math.abs(z)));
      if (k >= 1) return near.at(x, z);
      const n = 1 - ramp(hill - 3.2, hill - 0.2, z);
      const around = (n > 0 ? north.at(x, z) * n : 0) + (n < 1 ? far.at(x, z) * (1 - n) : 0);
      return k > 0 ? near.at(x, z) * k + around * (1 - k) : around;
    },
  };
  reliefCache = { terrain, relief };
  return relief;
}

const VERT = /* glsl */ `
  ${STANDING}
  attribute float aHeight, aOpen; varying float vH, vOpen, vUp, vDepth; varying vec3 vN, vAt;
  void main() {
    float r = length(position.xz); vUp = standing(r);
    vH = aHeight; vOpen = aOpen; vN = normal;
    vAt = vec3(position.x, position.y * vUp, position.z);
    vec4 mv = modelViewMatrix * vec4(vAt, 1.0); vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  ${SKY}
  uniform sampler2D uNoise, uBumps, uShade;
  uniform vec3 uKey, uKeyColor, uAmbient, uEye, uObs, uGround; uniform vec2 uDrift;
  uniform float uNight, uTime, uSpeed, uThreshold, uCover, uHaze, uRange, uPulse, uVis, uSpan, uEdge, uLow;
  varying float vH, vOpen, vUp, vDepth; varying vec3 vN, vAt;
  float cellHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  void main() {
    vec2 q = vAt.xz; float r = length(q);
    vec4 a = texture2D(uNoise, q / 31.0), b = texture2D(uNoise, q / 7.3 + 0.37), c = texture2D(uNoise, q / 1.9 + 0.11);
    float crisp = 1.0 - smoothstep(14.0, 60.0, vDepth);
    // Gullies and fields finer than the survey, pressed into the surface rather than painted on it.
    vec2 bump = (texture2D(uBumps, q / 5.2).rg - 0.5) * 1.5 + (texture2D(uBumps, q / 1.7 + 0.3).rg - 0.5) * 0.9 * crisp + (texture2D(uBumps, q / 1.3).ba - 0.5) * 0.7 * crisp;
    bump *= 0.3 + 0.7 * vUp;
    float steep = 1.0 - normalize(vN).y;
    vec3 n = normalize(vN + vec3(-bump.x, 0.0, -bump.y) * (0.25 + 1.6 * smoothstep(0.03, 0.4, steep)));

    float h = vH + (a.r - 0.5) * 260.0 + (b.g - 0.5) * 120.0;
    float floorness = 1.0 - smoothstep(0.015, 0.11, steep);
    vec3 field = mix(vec3(0.34, 0.29, 0.17), vec3(0.20, 0.25, 0.12), smoothstep(0.36, 0.62, b.r));
    field = mix(field, vec3(0.43, 0.36, 0.24), smoothstep(0.55, 0.8, c.g) * 0.5);
    vec3 wood = mix(vec3(0.050, 0.085, 0.045), vec3(0.115, 0.145, 0.065), c.r * 0.7 + b.g * 0.4);
    vec3 terrace = mix(vec3(0.27, 0.25, 0.13), vec3(0.36, 0.29, 0.17), b.r);
    float bench = vH / 34.0 + b.g * 2.0; terrace *= 1.0 - 0.16 * smoothstep(0.3, 0.7, abs(fract(bench) - 0.5) * 2.0) * (1.0 - smoothstep(0.12, 0.4, fwidth(bench)));
    vec3 col = mix(terrace, field, floorness);
    col = mix(col, wood, smoothstep(1420.0, 1720.0, h) * smoothstep(0.02, 0.16, steep) * (0.55 + 0.45 * smoothstep(0.35, 0.6, a.g + b.r - 0.5)));
    col = mix(col, vec3(0.27, 0.25, 0.22) * (0.75 + 0.5 * b.g), smoothstep(3300.0, 4100.0, h));
    float snow = smoothstep(4300.0, 5000.0, h) * (1.0 - 0.75 * smoothstep(0.62, 0.86, steep));
    col = mix(col, vec3(0.86, 0.90, 0.96), snow);

    // Kathmandu, Lalitpur and Bhaktapur, where they are, as a grain of roofs.
    float town = max(max(1.0 - length((q - vec2(-4.1, -0.9)) / vec2(5.6, 5.2)), 1.0 - length((q - vec2(-3.4, 3.2)) / vec2(3.9, 3.0))), 1.0 - length((q - vec2(6.9, 2.7)) / vec2(2.9, 1.9)));
    town = smoothstep(0.0, 0.42, town + (b.r - 0.5) * 0.9 + 0.08) * (1.0 - smoothstep(0.03, 0.12, steep)) * step(vH, 1440.0);
    // Blocks of uneven size with lanes between them; from afar only their average colour is left.
    vec2 block = q / 0.055; vec2 id = floor(block), f = fract(block); float d1 = 9.0, d2 = 9.0; vec2 own = id;
    float fine = 1.0 - smoothstep(0.25, 0.9, max(fwidth(block.x), fwidth(block.y)));
    if (town > 0.0 && fine > 0.0) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(x, y), at = o + 0.15 + 0.7 * vec2(cellHash(id + o), cellHash(id + o + 17.0)) - f; float l = max(abs(at.x + at.y * 0.3), abs(at.y - at.x * 0.3));
      if (l < d1) { d2 = d1; d1 = l; own = id + o; } else if (l < d2) d2 = l;
    }
    float tone = cellHash(own + 9.0), lane = smoothstep(0.03, 0.16, d2 - d1);
    vec3 roofs = mix(vec3(0.23, 0.185, 0.15), vec3(0.43, 0.385, 0.34), tone * tone);
    roofs = mix(roofs, vec3(0.13, 0.17, 0.08), step(0.86, cellHash(own + 2.0)) * 0.8);
    vec3 streets = vec3(0.215, 0.195, 0.165), mean = vec3(0.265, 0.23, 0.195) * (0.8 + 0.4 * c.g);
    col = mix(col, mix(mean, mix(streets, roofs, lane), fine), town * 0.9);

    // The runway: 02/20, three kilometres long, drawn wider than it is so that it can be seen.
    vec2 rw = vec2(q.x * 0.927 + q.y * 0.375, -q.x * 0.375 + q.y * 0.927);
    float edge = max(fwidth(rw.x), 0.004);
    float apron = smoothstep(0.42 + edge, 0.36, abs(rw.x)) * smoothstep(1.95, 1.85, abs(rw.y));
    col = mix(col, vec3(0.30, 0.31, 0.18), apron * 0.85);
    float strip = smoothstep(0.085 + edge, 0.085, abs(rw.x)) * smoothstep(1.53 + edge, 1.53, abs(rw.y));
    col = mix(col, vec3(0.085, 0.088, 0.095), strip);
    col = mix(col, vec3(0.8), strip * smoothstep(0.008 + edge, 0.006, abs(rw.x)) * step(0.5, fract(rw.y * 5.0)) * crisp);

    // Light. When the land is lowered its relief stays as shading, like a printed map.
    float shade = mix(1.0, texture2D(uShade, q / uSpan + 0.5).r, step(max(abs(q.x), abs(q.y)), uSpan * 0.5));
    shade = mix(1.0, shade, 0.35 + 0.65 * vUp);
    float over = uCover > 0.001 ? smoothstep(uThreshold, uThreshold + 0.16, texture2D(uNoise, (q + uKey.xz / max(uKey.y, 0.25) * 1.6 - uDrift * uTime * uSpeed) / 46.0).a) * uCover : 0.0;
    float sun = max(dot(n, uKey), 0.0) * shade * (1.0 - 0.72 * over);
    float open = mix(1.0, vOpen, 0.4 + 0.6 * vUp);
    vec3 lit = col * (uKeyColor * sun + uAmbient * open * (0.6 + 0.4 * n.y) * 1.15 + uKeyColor * 0.05 * open);
    vec3 view = normalize(vAt - uEye);
    lit += uKeyColor * snow * pow(max(dot(reflect(view, n), uKey), 0.0), 18.0) * 0.12;

    // Lit windows and streets.
    vec2 lot = q / 0.1, plot = floor(lot); float lamp = smoothstep(0.32, 0.0, length(fract(lot) - 0.25 - 0.5 * vec2(cellHash(plot), cellHash(plot + 7.0)))) * (0.3 + 1.6 * pow(cellHash(plot + 31.0), 2.0));
    float near1 = 1.0 - smoothstep(0.5, 1.6, max(fwidth(lot.x), fwidth(lot.y)));
    lit += vec3(1.0, 0.60, 0.26) * town * mix(0.3, lamp * 1.7, near1) * uNight * (0.35 + 1.5 * b.r * b.r + 0.6 * c.g);
    lit += vec3(1.0, 0.85, 0.6) * uNight * strip * step(0.7, abs(rw.x) / 0.085) * step(0.6, fract(rw.y * 8.0)) * 1.4;

    // A faint survey line every 100 m, clearer once the land is a map.
    float m = vH / 100.0, w = fwidth(m);
    float line = (1.0 - smoothstep(0.0, w * 1.3, abs(fract(m - 0.5) - 0.5))) * (1.0 - smoothstep(0.25, 0.7, w));
    lit *= 1.0 - line * 0.3 * (1.0 - vUp) * crisp;

    // Air. Thicker when the reported visibility is shorter; mist lies in the basin.
    vec3 far = skyAt(normalize(vec3(view.x, 0.015, view.z)));
    float basin = (1.0 - smoothstep(1290.0, 1560.0, vH)) * (1.0 - smoothstep(16.0, 24.0, r));
    float wisps = texture2D(uNoise, (q + vec2(uTime * 0.05, -uTime * 0.03)) / 19.0).r;
    float mist = uHaze * basin * smoothstep(0.42, 0.78, wisps) * 0.62;
    float away = 1.0 - exp(-pow(vDepth / uRange, 1.35));
    away *= 1.0 - 0.38 * smoothstep(1.5, 11.0, vAt.y);
    lit = mix(lit, far * 0.92 + uAmbient * 0.12, mist);
    lit = mix(lit, far, clamp(max(away, smoothstep(uEdge * 0.8, uEdge * 0.98, max(abs(q.x), abs(q.y)))), 0.0, 1.0));
    vec3 shown = film(lit);
    // Under the instrument the ground steps back, so values read against something quiet.
    shown = mix(shown, mix(vec3(dot(shown, vec3(0.3, 0.6, 0.1))), uGround, 0.32 * (1.0 - uNight)), uLow * 0.36 * (1.0 - smoothstep(15.0, 34.0, r)));
    // A ring travels from the airport out to the reported visibility, then fades there.
    if (uVis > 0.0 && uPulse > 0.001) shown = mix(shown, uObs, exp(-pow((r - uPulse * uVis) * 8.0, 2.0)) * 0.5 * (1.0 - uPulse));
    gl_FragColor = vec4(shown, 1.0);
  }
`;

/** Walks from each point of the land toward the light. Redrawn only when the light moves. */
const SHADE_FRAG = /* glsl */ `
  uniform sampler2D uHeights; uniform vec3 uKey; uniform float uSpan; varying vec2 vUv;
  void main() {
    float y = texture2D(uHeights, vUv).r + 0.03;
    vec2 dir = normalize(uKey.xz + 1e-5); float climb = uKey.y / max(1e-3, length(uKey.xz));
    float open = 1.0, t = 0.12;
    for (int i = 0; i < 56; i++) {
      vec2 at = vUv + dir * t / uSpan;
      if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) break;
      open = min(open, (y + climb * t - texture2D(uHeights, at).r) / t * 9.0 + 0.5);
      t += 0.1 + t * 0.055;
    }
    gl_FragColor = vec4(vec3(smoothstep(0.0, 1.0, open)), 1.0);
  }
`;

let groundCache: { relief: Relief; elevM: number; small: boolean; geo: BufferGeometry; heights: DataTexture } | null = null;
const FIELD = 384;

function build(relief: Relief, elevM: number, small: boolean) {
  if (groundCache?.relief === relief && groundCache.elevM === elevM && groundCache.small === small) return groundCache;
  const yOf = (h: number) => ((h - elevM) / 1000) * VALLEY_STRETCH;
  // One grid: even and dense over the valley, then wider and wider out to the far ranges, so there is no seam.
  const inner = small ? 190 : 320, half = inner / 2;
  const along = (outward: number, even: number) => Array.from({ length: outward }, (_, i) => { const t = (i + 1) / outward; return relief.near + (relief.edge - relief.near) * (even * t + (1 - even) * t ** 2.1); });
  const middle = Array.from({ length: inner + 1 }, (_, i) => ((i - half) / half) * relief.near);
  // The high range stands to the north, so that is where the far rows go; the south is seldom seen.
  const side = along(small ? 50 : 96, 0.8), up = along(small ? 64 : 128, 0.95), down = along(small ? 16 : 30, 0.2);
  const back = (list: number[]) => [...list].reverse().map((q) => -q);
  const xs = [...back(side), ...middle, ...side], zs = [...back(up), ...middle, ...down];
  const n = xs.length, rows = zs.length;
  const pos = new Float32Array(n * rows * 3), hs = new Float32Array(n * rows), open = new Float32Array(n * rows);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < n; c += 1) {
    const i = r * n + c, h = relief.heightAt(xs[c], zs[r]);
    pos.set([xs[c], yOf(h), zs[r]], i * 3);
    hs[i] = h;
  }
  // How much sky each point can see: hollows and gullies hold less light.
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < n; c += 1) {
    const i = r * n + c, y = pos[i * 3 + 1];
    let seen = 0;
    for (const [dx, dz] of dirs) {
      let rise = 0;
      for (const k of [1, 2, 4, 8]) {
        const a = r + dz * k, b = c + dx * k;
        if (a < 0 || b < 0 || a >= rows || b >= n) break;
        rise = Math.max(rise, (pos[(a * n + b) * 3 + 1] - y) / Math.hypot(xs[b] - xs[c], zs[a] - zs[r]));
      }
      seen += 1 - rise / Math.hypot(1, rise);
    }
    open[i] = (seen / 8) ** 1.5;
  }
  const index = new Uint32Array((n - 1) * (rows - 1) * 6);
  for (let r = 0, k = 0; r < rows - 1; r += 1) for (let c = 0; c < n - 1; c += 1, k += 6) { const a = r * n + c; index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k); }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aHeight", new Float32BufferAttribute(hs, 1));
  geo.setAttribute("aOpen", new Float32BufferAttribute(open, 1));
  geo.setIndex(new BufferAttribute(index, 1));
  geo.computeVertexNormals();

  const field = new Uint16Array(FIELD * FIELD);
  const span = 2 * relief.near;
  for (let r = 0; r < FIELD; r += 1) for (let c = 0; c < FIELD; c += 1) field[r * FIELD + c] = DataUtils.toHalfFloat(yOf(relief.heightAt(((c + 0.5) / FIELD - 0.5) * span, ((r + 0.5) / FIELD - 0.5) * span)));
  const heights = new DataTexture(field, FIELD, FIELD, RedFormat, HalfFloatType);
  Object.assign(heights, { magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
  groundCache = { relief, elevM, small, geo, heights };
  return groundCache;
}

export function createLand(o: { relief: Relief; elevM: number; light: Light; palette: Palette; drift: Vector2; speed: number; threshold: number; cover: number; haze: number; visKm: number; reach: number; small: boolean }) {
  const { geo, heights } = build(o.relief, o.elevM, o.small);
  const span = 2 * o.relief.near;
  const shade = new WebGLRenderTarget(o.small ? 512 : 1024, o.small ? 512 : 1024, { depthBuffer: false });
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: {
      ...o.light, uNoise: { value: noiseMaps().flat }, uBumps: { value: noiseMaps().bumps }, uShade: { value: shade.texture }, uEye: { value: new Vector3() }, uObs: { value: o.palette.obs }, uGround: { value: o.palette.floor },
      uDrift: { value: o.drift }, uSpeed: { value: o.speed }, uTime: { value: 0 }, uThreshold: { value: o.threshold }, uCover: { value: 0 }, uHaze: { value: o.haze },
      // The scene is seen from far outside the valley, so the reported visibility sets how thick the air looks, not where the view ends.
      uRange: { value: 85 + 75 * Math.min(1, o.visKm / 10) }, uPulse: { value: 0 }, uVis: { value: o.reach }, uSpan: { value: span }, uEdge: { value: o.relief.edge }, uLow: { value: 0 },
    },
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  const shadeMat = new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: SHADE_FRAG, blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: { uHeights: { value: heights }, uKey: { value: new Vector3() }, uSpan: { value: span } },
  });
  const quad = new PlaneGeometry(2, 2);
  const shadeScene = new Scene();
  shadeScene.add(new Mesh(quad, shadeMat));
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    mesh, uniforms: material.uniforms,
    /** Call before drawing: refreshes the cast shadows if the light has moved. */
    prepare(renderer: WebGLRenderer, eye: Vector3) {
      (material.uniforms.uEye.value as Vector3).copy(eye);
      const key = o.light.uKey.value, was = shadeMat.uniforms.uKey.value as Vector3;
      if (key.distanceToSquared(was) < 4e-6) return;
      was.copy(key);
      renderer.setRenderTarget(shade);
      renderer.render(shadeScene, flat);
      renderer.setRenderTarget(null);
    },
    dispose() { shade.dispose(); shadeMat.dispose(); quad.dispose(); },
  };
}
