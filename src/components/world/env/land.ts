/**
 * The Kathmandu Valley and the Himalaya behind it, from surveyed heights.
 * Literal: every height, the layout of the airport (see airport.ts), the direction of the light.
 * Illustrative: ground cover, which follows height and slope, and the lights of the city at night.
 */
import { BufferAttribute, BufferGeometry, Box3, DataTexture, DataUtils, Float32BufferAttribute, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, Sphere, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer } from "three";
import { clamp01, ramp } from "../../../journey";
import { RAD, seeded, type Palette } from "../kit";
import { noiseMaps, SKY, type Light } from "./air";
import { CITY_KM, CITY_SHADE, createAirport, frameOf, HALF, outsideFence, type Layout, paint } from "./airport";
import { createGrass, GROUNDS, groundsOf, PAVED, SUNLIT, turfMap } from "./grounds";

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
export const STANDING = /* glsl */ `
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
export function reliefOf(terrain: Terrain, layout: Layout): Relief {
  if (reliefCache?.terrain === terrain) return reliefCache.relief;
  const { lat } = terrain.center;
  const near = surface(terrain.near, lat), north = surface(terrain.north, lat), far = surface(terrain.far, lat);
  const rim = Math.min(near.box.east, near.box.bottom), hill = north.box.bottom;
  // The survey is coarser than a runway is wide, so inside the fence its noise gives way to one even slope through it.
  const f = frameOf(layout), outside = outsideFence(layout);
  const mean = (a: number) => [-0.12, 0, 0.12].reduce((s, b) => s + near.at(f.cx + f.ux * (a + b), f.cz + f.uz * (a + b)) / 3, 0);
  const south = mean(-f.len * 0.3), north1 = mean(f.len * 0.3), rise = (north1 - south) / (f.len * 0.6);
  const valley = (x: number, z: number) => {
    const h = near.at(x, z), k = 1 - ramp(0, 0.24, outside(x, z));
    return k > 0 ? h + ((south + north1) / 2 + rise * ((x - f.cx) * f.ux + (z - f.cz) * f.uz) - h) * k : h;
  };
  const relief: Relief = {
    near: rim, edge: Math.min(far.box.east, far.box.bottom),
    // Each survey hands over to the coarser one around it across a few kilometres, so there is no seam.
    heightAt(x, z) {
      const k = 1 - ramp(rim - 3.5, rim - 0.3, Math.max(Math.abs(x), Math.abs(z)));
      if (k >= 1) return valley(x, z);
      const n = 1 - ramp(hill - 3.2, hill - 0.2, z);
      const around = (n > 0 ? north.at(x, z) * n : 0) + (n < 1 ? far.at(x, z) * (1 - n) : 0);
      return k > 0 ? near.at(x, z) * k + around * (1 - k) : around;
    },
  };
  reliefCache = { terrain, relief };
  return relief;
}

/**
 * The grain of a city seen from far off, baked once and tiled: R the tone of a roof, G roof against lane,
 * B a courtyard with trees, A a lit window at night. Worked out per pixel it cost more than all the rest of the land.
 */
let roofCache: DataTexture | null = null;
const ROOF_KM = 0.52;
function roofMap(): DataTexture {
  if (roofCache) return roofCache;
  const n = 512, cells = 36, rand = seeded(17), step = cells / n;
  // Houses of the size they are here, loosely lined up with their neighbours, some yards left open.
  const pts = Array.from({ length: cells * cells }, (_, i) => { const a = Math.sin(Math.floor(i / cells / 6) * 2.1 + Math.floor((i % cells) / 6) * 1.3) * 0.5 + (rand() - 0.5) * 0.2; return { x: 0.25 + 0.5 * rand(), y: 0.25 + 0.5 * rand(), w: rand() < 0.1 ? 0 : 0.25 + 0.22 * rand(), h: 0.25 + 0.22 * rand(), c: Math.cos(a), s: Math.sin(a), tone: rand(), tree: rand() < 0.13, lamp: rand() < 0.66 ? 0 : 0.3 + 2 * rand() ** 3 }; });
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
    // The rows bend, or from the air they would show as a grid.
    const p = i * step, q0 = j * step, k = (2 * Math.PI) / cells, u = (p + 1.5 * Math.sin(q0 * k * 2) + cells) % cells, v = (q0 + 1.2 * Math.sin(p * k * 2 + 2) + cells) % cells, cu = Math.floor(u), cv = Math.floor(v);
    let best = -9, own = pts[0], lamp = 0;
    for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
      const q = pts[((cv + b + cells) % cells) * cells + ((cu + a + cells) % cells)], dx = u - cu - a - q.x, dy = v - cv - b - q.y;
      const inside = Math.min(q.w - Math.abs(dx * q.c + dy * q.s), q.h - Math.abs(dy * q.c - dx * q.s));
      if (inside > best) { best = inside; own = q; }
      lamp = Math.max(lamp, Math.max(0, 1 - Math.hypot(dx, dy) / 0.22) * q.lamp);
    }
    data.set([own.tone * 255, ramp(-0.04, 0.04, best) * 255, own.tree ? 255 : 0, Math.min(255, lamp * 130)], (j * n + i) * 4);
  }
  roofCache = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  Object.assign(roofCache, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
  return roofCache;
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
  #define LOOK(map, at) texture2D(map, at)
  #define GRAIN fwidth(rw.x)
  #define PLANE 2
  ${SKY} ${CITY_SHADE}
  uniform sampler2D uNoise, uBumps, uShade, uRoofs, uField, uCore, uLots, uNums; uniform vec4 uCoreBox, uLotsBox; uniform vec4 uFrame; uniform vec2 uHalf, uRunway;
  uniform vec3 uKey, uKeyColor, uAmbient, uEye, uObs, uGround; uniform vec2 uDrift;
  uniform sampler2D uPlane; uniform mat4 uPlaneView; uniform float uPlaneOn, uPlaneSoft;
  uniform float uNight, uTime, uSpeed, uThreshold, uCover, uHaze, uRange, uPulse, uVis, uVeil, uSpan, uEdge, uLow, uSweep, uLit;
  varying float vH, vOpen, vUp, vDepth; varying vec3 vN, vAt;
  float over(float v, float a, float b, float w) { return clamp((v - a) / w + 0.5, 0.0, 1.0) * clamp((b - v) / w + 0.5, 0.0, 1.0); }
  ${GROUNDS} ${PAVED} ${SUNLIT}
  /** A finer picture of part of the field, with how far inside it this place is. */
  vec4 finer(vec4 laid, sampler2D map, vec4 box, vec2 rw) { vec2 at = (rw - box.xz) / (box.yw - box.xz), rim = min(at, 1.0 - at); return mix(laid, texture2D(map, clamp(at, 0.0, 1.0)), smoothstep(0.0, 0.05, min(rim.x, rim.y))); }
  /** Paint on the runway, in metres across and along from its middle: edge and centre lines, threshold bars, number, touchdown and aiming marks. */
  float runwayPaint(vec2 m, vec2 dx, vec2 dy, float half_) {
    float x = abs(m.x), d = half_ - abs(m.y), wx = abs(dx.x) + abs(dy.x) + 1e-3, wy = abs(dx.y) + abs(dy.y) + 1e-3;
    float on = over(x, 21.2, 22.1, wx);
    on = max(on, over(x, -1.0, 0.45, wx) * step(78.0, d) * mix(0.6, over(mod(m.y, 50.0), 10.0, 40.0, wy), 1.0 - smoothstep(12.0, 40.0, wy)));
    on = max(on, over(d, 6.0, 36.0, wy) * over(x, 1.8, 21.0, wx) * mix(0.5, over(mod(x, 3.6), 1.8, 3.6, wx), 1.0 - smoothstep(1.0, 3.0, wx)));
    on = max(on, over(d, 400.0, 455.0, wy) * over(x, 9.0, 18.0, wx));
    on = max(on, (over(d, 150.0, 172.5, wy) * over(x, 9.0, 17.2, wx) + over(d, 300.0, 322.5, wy) * over(x, 9.0, 14.0, wx)) * over(mod(x - 9.0, 3.2), -1.0, 1.8, wx));
    on = max(on, (over(d, 600.0, 622.5, wy) + over(d, 750.0, 772.5, wy)) * over(x, 9.0, 10.8, wx));
    // The number reads for a pilot landing toward it.
    vec2 n = vec2(m.x * -sign(m.y), d - 48.0) / vec2(9.4, 9.4); bool north = m.y > 0.0;
    vec2 uvN = vec2((n.x + 0.5 + (north ? 1.0 : 0.0)) * 0.5, n.y); float inside = step(abs(n.x), 0.49) * step(0.0, n.y) * step(n.y, 1.0);
    return max(on, textureGrad(uNums, uvN, dx / vec2(18.8, 9.4), dy / vec2(18.8, 9.4)).r * inside);
  }
  void main() {
    vec2 q = vAt.xz; float r = length(q);
    vec4 a = texture2D(uNoise, q / 31.0), b = texture2D(uNoise, q / 7.3 + 0.37), c = texture2D(uNoise, q / 1.9 + 0.11);
    float crisp = 1.0 - smoothstep(14.0, 60.0, vDepth);
    // Gullies and fields finer than the survey, pressed into the surface rather than painted on it.
    vec2 bump = (texture2D(uBumps, q / 5.2).rg - 0.5) * 1.5 + (texture2D(uBumps, q / 1.7 + 0.3).rg - 0.5) * 0.9 * crisp + (texture2D(uBumps, q / 1.3).ba - 0.5) * 0.7 * crisp;
    bump *= 0.3 + 0.7 * vUp;
    float lying = uLow * (1.0 - smoothstep(18.0, 44.0, r)), steep = (1.0 - normalize(vN).y) * (1.0 - 0.85 * lying);
    vec3 n = normalize(vN + vec3(-bump.x, 0.0, -bump.y) * (0.25 + 1.6 * smoothstep(0.03, 0.4, steep)));
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), lying * 0.88)); // land that lies flat is lit as flat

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

    col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.78); // winter: the hills are dull, not lush

    // Kathmandu, Lalitpur and Bhaktapur, where they are, as a grain of roofs.
    float town = max(max(1.0 - length((q - vec2(-4.1, -0.9)) / vec2(5.6, 5.2)), 1.0 - length((q - vec2(-3.4, 3.2)) / vec2(3.9, 3.0))), 1.0 - length((q - vec2(6.9, 2.7)) / vec2(2.9, 1.9)));
    town = max(town, 1.15 - length((q - vec2(-0.1, -0.7)) / vec2(3.1, 3.6))); // Chabahil, Boudha and Koteshwor, right round the airport
    town = smoothstep(0.0, 0.42, town + (b.r - 0.5) * 0.9 + 0.08) * (1.0 - smoothstep(0.04, 0.19, steep)) * step(vH, 1440.0);
    // Roofs and lanes; from afar the texture's own smaller levels leave only their average.
    vec4 roof = town > 0.0 ? texture2D(uRoofs, q / float(ROOF_KM)) : vec4(0.0);
    // Concrete, brick and a little painted metal; and each house throws its shadow on the lane beside it.
    vec3 roofs = mix(vec3(0.27, 0.235, 0.20), vec3(0.52, 0.485, 0.44), fract(roof.r * 3.7));
    roofs = mix(roofs, vec3(0.40, 0.20, 0.135) * (0.8 + 0.5 * fract(roof.r * 7.1)), smoothstep(0.58, 0.62, roof.r) * (1.0 - smoothstep(0.90, 0.92, roof.r)));
    roofs = mix(mix(roofs, vec3(0.22, 0.30, 0.38), smoothstep(0.955, 0.965, roof.r)), vec3(0.13, 0.17, 0.08), roof.b * 0.85);
    vec3 streets = vec3(0.235, 0.215, 0.18);
    if (town > 0.0) { float fall = texture2D(uRoofs, (q + normalize(uKey.xz + 1e-4) * 0.0065 * min(2.2, 0.8 / max(uKey.y, 0.2))) / float(ROOF_KM)).g; streets *= 1.0 - 0.5 * fall * (1.0 - roof.g) * (1.0 - uNight); }

    // The airport: everything painted flat, in the runway's own frame. Around it real buildings stand, so only streets are left under them.
    vec2 rel = q - uFrame.xy, rw = vec2(rel.y * uFrame.z - rel.x * uFrame.w, dot(rel, uFrame.zw));
    float built = (1.0 - smoothstep(float(CITY_KM) - 0.12, float(CITY_KM), length(vec2(rw.x, max(abs(rw.y) - uRunway.y, 0.0))))) * (1.0 - smoothstep(8.0, 17.0, length(uEye)));
    vec3 yard = mix(streets * 1.12, vec3(0.20, 0.205, 0.12), smoothstep(0.45, 0.62, c.g) * 0.7) * (0.85 + 0.3 * b.g);
    col = mix(col, mix(mix(streets, roofs, roof.g) * (0.86 + 0.28 * c.g), yard, built * (1.0 - smoothstep(0.1, 0.7, uLow))), max(town * 0.9, built * step(steep, 0.2) * 0.8));
    vec4 laid = vec4(0.0); float hard = 0.0;
    if (max(abs(rw.x) - uHalf.x, abs(rw.y) - uHalf.y) < 0.0) {
      laid = texture2D(uField, rw / (2.0 * uHalf) + 0.5);
      laid *= 1.0 - smoothstep(0.85, 1.0, max(abs(rw.x) / uHalf.x, abs(rw.y) / uHalf.y));
      // Near the terminal and over the car parks the same picture again, finer.
      laid = finer(finer(laid, uLots, uLotsBox, rw), uCore, uCoreBox, rw);
      // The picture gives the tone; what is paved and what grows is told apart by distance to the edge, which stays sharp.
      vec4 pave = texture2D(uPave, rw / (2.0 * uHalf) + 0.5); vec2 m = rw * 1000.0; vec3 pic = laid.rgb / max(laid.a, 0.01);
      float edge = (pave.r - 0.50196) * 25.5, on = clamp(0.5 - edge / (fwidth(edge) + 0.02), 0.0, 1.0);
      vec3 turf = lawn(pic, pave, edge, rw), t1 = texture2D(uTurf, m / 2.7).rgb, t2 = texture2D(uTurf, vec2(m.x * 0.8 - m.y * 0.6, m.x * 0.6 + m.y * 0.8) / 13.0).rgb, t3 = texture2D(uTurf, vec2(m.x * 0.5 + m.y * 0.866, m.y * 0.5 - m.x * 0.866) / 47.0).rgb;
      turf *= (0.26 + 0.55 * t1.r + 0.30 * t2.g + 0.30 * t2.r + 0.62 * t3.r) * (1.0 - 0.3 * smoothstep(0.35, 0.0, edge)); // blades and clumps; and the small shade where it meets paving
      turf *= 1.0 + 0.11 * gust(q); // a gust lays the blades over and the field pales as it passes
      hard = laid.a * on * (1.0 - smoothstep(0.26, 0.32, abs(rw.x))); // the airfield's own paving
      laid.rgb = mix(turf, paved(pic, pave, edge, m), on) * laid.a;
      col = col * (1.0 - laid.a) + laid.rgb * (0.9 + 0.2 * c.g);
      vec2 dx = dFdx(m), dy = dFdy(m); // taken before the branch: at its rim they would be wrong, and speckle
      if (abs(rw.x) < uRunway.x && abs(rw.y) < uRunway.y) col = mix(col, vec3(0.80, 0.80, 0.77) * (0.82 + 0.3 * texture2D(uNoise, rw * 9.0).g), runwayPaint(m, dx, dy, uRunway.y * 1000.0) * 0.9);
      n = normalize(mix(n, normalize(vN), laid.a));
    }
    float strip = smoothstep(0.004, 0.0, abs(rw.x) - uRunway.x) * smoothstep(0.004, 0.0, abs(rw.y) - uRunway.y);

    // Light. When the land is lowered its relief stays as shading, like a printed map.
    float sun = max(dot(n, uKey), 0.0) * sunlit(vAt, vUp, built);
    float open = mix(1.0, vOpen, 0.4 + 0.6 * vUp);
    vec3 lit = col * (uKeyColor * sun + uAmbient * open * (0.6 + 0.4 * n.y) * 1.15 + uKeyColor * 0.05 * open);
    vec3 view = normalize(vAt - uEye);
    lit += uKeyColor * snow * pow(max(dot(reflect(view, n), uKey), 0.0), 18.0) * 0.12;

    // Lit windows and streets.
    float near1 = 1.0 - smoothstep(0.5, 1.6, max(fwidth(q.x), fwidth(q.y)) / 0.022);
    // Windows and street lamps: single points close by, and from further off only where they gather.
    if (uNight > 0.01) {
      float gathered = texture2D(uRoofs, q / 7.3).a + 0.6 * texture2D(uRoofs, q.yx / 3.1).a;
      vec3 lamps = mix(vec3(1.0, 0.55, 0.24), vec3(1.0, 0.80, 0.56), roof.r);
      lit += lamps * town * (1.0 - laid.a) * mix(0.07 + 1.3 * gathered, 0.04 + roof.a * 3.2, near1) * uNight * (0.25 + 1.9 * b.r * b.r * b.r + 0.5 * c.g) * (1.0 - 0.8 * built);
      // Floodlit aprons: the only pale ground inside the fence.
      lit += col * vec3(1.0, 0.84, 0.62) * smoothstep(0.34, 0.5, laid.b) * laid.a * uNight * 1.5 * (1.0 - smoothstep(0.1, 0.5, uLow));
    }
    // Low over the runway at night, the aircraft's own lights find the surface ahead.
    lit += col * vec3(1.0, 0.94, 0.82) * uNight * uLit * laid.a * 0.55 * exp(-length(vAt - uEye) / 0.17);
    // As the eye arrives, light runs the length of the runway once and settles on it.
    float at = rw.y / (2.0 * uRunway.y) + 0.5, front = at - uSweep;
    float run = exp(-pow(front * (front > 0.0 ? 26.0 : 7.0), 2.0));
    lit += uLit * (vec3(1.0, 0.78, 0.50) * strip * run * 0.34 + vec3(1.0, 0.82, 0.6) * exp(-pow(rw.x / 0.07, 2.0)) * step(abs(rw.y), uRunway.y) * run * mix(0.20, 0.07, uNight));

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
    vec3 shown = film(lit, uLift * (1.0 - hard)); // asphalt stays dark
    // Under the instrument the ground steps back, so values read against something quiet.
    shown = mix(shown, mix(vec3(dot(shown, vec3(0.3, 0.6, 0.1))), uGround, 0.32 * (1.0 - uNight)), uLow * 0.36 * (1.0 - smoothstep(15.0, 34.0, r)));
    // While the visibility is told, the land beyond it goes behind haze: the report vouches for no further.
    if (uVeil > 0.0) { float past = smoothstep(uVis * 0.995, uVis * 1.1, r) * uVeil; shown = mix(shown, film(far * 0.8 + uAmbient * 0.2, uLift), past * 0.56); }
    // A ring travels from the airport out to the reported visibility, then fades there.
    if (uVis > 0.0 && uPulse > 0.001) shown = mix(shown, uObs, exp(-pow((r - uPulse * uVis) * 8.0, 2.0)) * 0.5 * (1.0 - uPulse));
    gl_FragColor = vec4(kept(shown), 1.0);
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

let groundCache: { relief: Relief; elevM: number; small: boolean; tiles: BufferGeometry[]; heights: DataTexture } | null = null;
const FIELD = 384;

function build(relief: Relief, elevM: number, small: boolean) {
  if (groundCache?.relief === relief && groundCache.elevM === elevM && groundCache.small === small) return groundCache;
  const yOf = (h: number) => ((h - elevM) / 1000) * VALLEY_STRETCH;
  // One grid: dense over the valley, then wider and wider out to the far ranges, so there is no seam.
  const inner = small ? 190 : 320, half = inner / 2;
  const along = (outward: number, even: number) => Array.from({ length: outward }, (_, i) => { const t = (i + 1) / outward; return relief.near + (relief.edge - relief.near) * (even * t + (1 - even) * t ** 2.1); });
  // Three times finer at the airport, where the eye goes closest.
  const middle = Array.from({ length: inner + 1 }, (_, i) => { const t = (i - half) / half; return (0.34 * t + 0.66 * t ** 3) * relief.near; });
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
  const cells = (r0: number, r1: number, c0: number, c1: number) => {
    const index = new Uint32Array((r1 - r0) * (c1 - c0) * 6);
    for (let r = r0, k = 0; r < r1; r += 1) for (let c = c0; c < c1; c += 1, k += 6) { const a = r * n + c; index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k); }
    return new BufferAttribute(index, 1);
  };
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aHeight", new Float32BufferAttribute(hs, 1));
  geo.setAttribute("aOpen", new Float32BufferAttribute(open, 1));
  geo.setIndex(cells(0, rows - 1, 0, n - 1));
  geo.computeVertexNormals();
  // The same points in tiles, so what is out of view is not drawn and what is near is drawn first.
  const tiles: BufferGeometry[] = [], TILES = 7, cut = (k: number, of: number) => Math.round((k * (of - 1)) / TILES);
  for (let i = 0; i < TILES; i += 1) for (let j = 0; j < TILES; j += 1) {
    const r0 = cut(i, rows), r1 = cut(i + 1, rows), c0 = cut(j, n), c1 = cut(j + 1, n), tile = new BufferGeometry();
    for (const k of Object.keys(geo.attributes)) tile.setAttribute(k, geo.attributes[k]);
    tile.setIndex(cells(r0, r1, c0, c1));
    const box = new Box3(new Vector3(xs[c0], 0, zs[r0]), new Vector3(xs[c1], 0, zs[r1])); // from the level the land is lowered to
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) { const y = pos[(r * n + c) * 3 + 1]; box.min.y = Math.min(box.min.y, y); box.max.y = Math.max(box.max.y, y); }
    tile.boundingSphere = box.getBoundingSphere(new Sphere());
    tiles.push(tile);
  }

  const field = new Uint16Array(FIELD * FIELD);
  const span = 2 * relief.near;
  for (let r = 0; r < FIELD; r += 1) for (let c = 0; c < FIELD; c += 1) field[r * FIELD + c] = DataUtils.toHalfFloat(yOf(relief.heightAt(((c + 0.5) / FIELD - 0.5) * span, ((r + 0.5) / FIELD - 0.5) * span)));
  const heights = new DataTexture(field, FIELD, FIELD, RedFormat, HalfFloatType);
  Object.assign(heights, { magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
  groundCache = { relief, elevM, small, tiles, heights };
  return groundCache;
}

/** The airport's height in its own reports. Should one ever differ, the ground is simply built again for it. */
export const AIRPORT_M = 1334;
/** Everything about the ground that no weather changes, in pieces, so it can be made while the page still waits for its data. */
export const groundwork = (terrain: Terrain, layout: Layout, small: boolean): Array<() => unknown> => [
  noiseMaps, roofMap, turfMap, () => reliefOf(terrain, layout), () => build(reliefOf(terrain, layout), AIRPORT_M, small), () => groundsOf(layout, frameOf(layout), HALF), () => paint(layout, frameOf(layout), small),
];

export function createLand(o: { relief: Relief; elevM: number; light: Light; palette: Palette; drift: Vector2; speed: number; threshold: number; cover: number; haze: number; visKm: number; reach: number; small: boolean; layout: Layout; pointScale: { value: number } }) {
  const { tiles, heights } = build(o.relief, o.elevM, o.small);
  const span = 2 * o.relief.near;
  const shade = new WebGLRenderTarget(o.small ? 512 : 1024, o.small ? 512 : 1024, { depthBuffer: false });
  const low = { value: 0 }, eye = { value: new Vector3() };
  // The scene is seen from far outside the valley, so the reported visibility sets how thick the air looks, not where the view ends.
  const range = { value: 85 + 75 * Math.min(1, o.visKm / 10) };
  const airport = createAirport({ layout: o.layout, light: o.light, standing: STANDING, groundY: (x, z) => ((o.relief.heightAt(x, z) - o.elevM) / 1000) * VALLEY_STRETCH, low, eye, range, pointScale: o.pointScale, small: o.small });
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines: { ROOF_KM, CITY_KM },
    uniforms: {
      ...o.light, ...airport.ground, uRoofs: { value: roofMap() }, uNoise: { value: noiseMaps().flat }, uBumps: { value: noiseMaps().bumps }, uShade: { value: shade.texture }, uEye: eye, uObs: { value: o.palette.obs }, uGround: { value: o.palette.floor },
      uDrift: { value: o.drift }, uSpeed: { value: o.speed }, uTime: { value: 0 }, uThreshold: { value: o.threshold }, uCover: { value: 0 }, uHaze: { value: o.haze },
      uRange: range, uPulse: { value: 0 }, uVis: { value: o.reach }, uVeil: { value: 0 }, uSpan: { value: span }, uEdge: { value: o.relief.edge }, uLow: low, uPlane: { value: null }, uPlaneView: { value: null }, uPlaneOn: { value: 0 }, uPlaneSoft: { value: 0 },
    },
  });
  const groundY = (x: number, z: number) => ((o.relief.heightAt(x, z) - o.elevM) / 1000) * VALLEY_STRETCH;
  const grass = createGrass({ uniforms: material.uniforms, standing: STANDING, shade: CITY_SHADE, frame: airport.frame, grounds: groundsOf(o.layout, airport.frame, HALF), half: HALF, groundY, pointScale: o.pointScale, small: o.small });
  const mesh = new Group().add(...tiles.map((tile) => new Mesh(tile, material)), grass.group);
  const shadeMat = new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: SHADE_FRAG, blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: { uHeights: { value: heights }, uKey: { value: new Vector3() }, uSpan: { value: span } },
  });
  const quad = new PlaneGeometry(2, 2);
  const shadeScene = new Scene();
  shadeScene.add(new Mesh(quad, shadeMat));
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    mesh, uniforms: material.uniforms, airport,
    /** Call before drawing: refreshes the cast shadows if the light has moved. */
    prepare(renderer: WebGLRenderer, camera: PerspectiveCamera) {
      eye.value.copy(camera.position);
      airport.prepare(renderer); grass.look(camera, low.value);
      const key = o.light.uKey.value, was = shadeMat.uniforms.uKey.value as Vector3;
      if (key.distanceToSquared(was) < 4e-6) return;
      was.copy(key);
      renderer.setRenderTarget(shade);
      renderer.render(shadeScene, flat);
      renderer.setRenderTarget(null);
    },
    dispose() { airport.dispose(); shade.dispose(); shadeMat.dispose(); quad.dispose(); },
  };
}
