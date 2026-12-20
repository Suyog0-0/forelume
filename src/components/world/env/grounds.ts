/**
 * The ground of the airport close by: grass that stands and moves, asphalt with its edges, kerbs and lane lines, marked car parks.
 * Literal: every outline (field.ts, from OpenStreetMap), and which way and how hard the grass is pushed: the reported wind.
 * Illustrative: the grass itself, lane lines, bays and wear.
 */
import { DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, RepeatWrapping, RGBAFormat, ShaderMaterial, Sphere, UnsignedByteType, Vector2, type IUniform, type PerspectiveCamera } from "three";
import { seeded } from "../kit";
import { SKY } from "./air";
import type { Frame, Layout } from "./airport";
import { AIRSIDE, baysOf, boxesOf, cornersOf, inRunway, PAVE_M, PAVE_REACH, pavingOf, roadsOf, type Bay, type Box, type Road } from "./field";

type Pt = number[];

export interface Grounds { roads: Road[]; boxes: Box[]; bays: Bay[]; paving: DataTexture }
let cache: { layout: Layout; made: Grounds } | null = null;
/** What field.ts works out, once, with the distances as a picture: R the edge, G off the centreline, A along it; B is the paint on a road and, off it, where grass can stand. */
export function groundsOf(layout: Layout, f: Frame, half: Vector2): Grounds {
  if (cache?.layout === layout) return cache.made;
  const roads = roadsOf(layout, f), boxes = boxesOf(layout), { w, h, edge, off, dash, marked } = pavingOf(layout, f, roads, half), to = inRunway(f);
  // Where grass can stand: inside the fence, clear of it, and not where a building is.
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  const trace = (pts: Pt[]) => { c.beginPath(); for (const p of pts) { const [a, l] = to(p); c.lineTo((a + half.x * 1000) / PAVE_M, (l + half.y * 1000) / PAVE_M); } c.closePath(); };
  trace(layout.fence); c.fillStyle = "#fff"; c.fill(); c.strokeStyle = c.fillStyle = "#000"; c.lineWidth = 8 / PAVE_M; c.stroke();
  for (const t of layout.terminals) { trace(t.pts); c.fill(); c.stroke(); }
  c.lineWidth = 3 / PAVE_M;
  for (const b of boxes) { trace(cornersOf(b, 1)); c.fill(); }
  c.beginPath(); { const [a, l] = to(layout.tower); c.arc((a + half.x * 1000) / PAVE_M, (l + half.y * 1000) / PAVE_M, 9 / PAVE_M, 0, 7); } c.fill();
  const open = c.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h * 4), far = (v: number) => 128 + Math.max(-PAVE_REACH, Math.min(PAVE_REACH, v)) * 10;
  for (let i = 0; i < w * h; i += 1) { data[i * 4] = far(edge[i]); data[i * 4 + 1] = far(off[i]); data[i * 4 + 2] = edge[i] < 0 ? marked[i] * 255 : open[i * 4]; data[i * 4 + 3] = dash[i] * 255; }
  const paving = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  Object.assign(paving, { magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  cache = { layout, made: { roads, boxes, bays: baysOf(layout, roads, boxes), paving } };
  return cache.made;
}

/** Seen from straight above, tiling: R blades of grass lying every way, G the clumps they stand in, B the stones in asphalt. */
let turfCache: DataTexture | null = null;
export function turfMap(): DataTexture {
  if (turfCache) return turfCache;
  const n = 512, rand = seeded(47), data = new Uint8Array(n * n * 4), blade = new Float32Array(n * n).fill(0.25), clump = new Float32Array(n * n);
  for (let k = 0; k < 420; k += 1) { const x = rand() * n, y = rand() * n, r = 8 + rand() * 22, v = 0.35 + rand() * 0.5; for (let j = -Math.ceil(r); j <= r; j += 1) for (let i = -Math.ceil(r); i <= r; i += 1) { const q = 1 - Math.hypot(i, j) / r; if (q > 0) { const at = ((Math.floor(y + j) + n) % n) * n + ((Math.floor(x + i) + n) % n); clump[at] = Math.max(clump[at], v * q * (2 - q)); } } }
  for (let k = 0; k < 15000; k += 1) {
    const a = rand() * 6.283, long = 7 + rand() * 20, bend = (rand() - 0.5) * 0.06, tone = 0.12 + 0.88 * rand(); let x = rand() * n, y = rand() * n, dir = a;
    for (let s = 0; s < long; s += 0.7) { const at = ((Math.floor(y) + n) % n) * n + ((Math.floor(x) + n) % n); blade[at] = blade[at] * 0.25 + tone * (0.45 + 0.55 * (s / long)) * 0.75; x += Math.cos(dir) * 0.7; y += Math.sin(dir) * 0.7; dir += bend; }
  }
  for (let i = 0; i < n * n; i += 1) { const v = rand(); data.set([Math.min(1, blade[i]) * 255, clump[i] * 255, (v < 0.12 ? 0.75 + rand() * 0.25 : v > 0.86 ? rand() * 0.25 : 0.4 + rand() * 0.2) * 255, 255], i * 4); }
  turfCache = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  Object.assign(turfCache, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  return turfCache;
}

// ---- Painted on the ground ---------------------------------------------------------------------

export interface Brush { c: CanvasRenderingContext2D; /** Pixels per metre. */ s: number; rand: () => number; fill(pts: Pt[], color: string): void; trace(pts: Pt[], close?: boolean): void; line(pts: Pt[], width: number, color: string, dash?: number[], at?: number): void }
const ASPHALT = "rgb(88 88 87)", WORN = "rgb(112 109 102)", LOOSE = "rgb(142 126 100)", LOT = "rgb(96 95 93)";
/** The tones of roads and car parks. Their edges and lane lines are not here but worked out per pixel (PAVED); what is laid reaches past the edge, which then cuts it. */
export function paintRoads(b: Brush, layout: Layout, { roads, bays }: Grounds) {
  const { rand } = b, order = [...roads].sort((p, q) => Number(q.loose ?? 0) - Number(p.loose ?? 0) || p.w - q.w), closed = (p: Pt[]) => [...p, p[0]];
  const tone = (r: Road) => (r.loose ? LOOSE : WORN);
  for (const r of order) b.line(r.pts, r.w + 6, tone(r));
  for (const p of layout.parking) { b.line(closed(p), 6, LOT); b.fill(p, LOT); }
  for (const r of order) { b.line(r.pts, r.w, tone(r)); if (!r.loose) b.line(r.pts, r.w - 1.3, ASPHALT); }
  // Relaid lengths, some darker and newer, some bleached, and the dark seams they leave.
  for (const r of order) if (!r.loose) for (const [k, color] of [[0.94, "rgb(58 59 61 / 0.4)"], [0.44, "rgb(134 130 122 / 0.28)"]] as const) b.line(r.pts, r.w * k, color, [6 + rand() * 26, 40 + rand() * 150], rand() * 300);
  for (const p of layout.parking) {
    b.c.save(); b.trace(p, true); b.c.clip();
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), dx = Math.max(...xs) - x0, dz = Math.max(...zs) - z0;
    for (let i = 0; i < (dx * dz) / 260; i += 1) { const x = x0 + rand() * dx, z = z0 + rand() * dz, w = 3 + rand() * 11, d = 2 + rand() * 6; b.fill([[x, z], [x + w, z + d * 0.3], [x + w - d * 0.3, z + d], [x - d * 0.3, z + d * 0.8]], rand() < 0.6 ? "rgb(62 63 65 / 0.26)" : "rgb(138 134 126 / 0.24)"); }
    b.c.restore();
  }
  // Each bay: its two long sides and its head, and the oil of years where engines stand.
  const bright = b.s < 2 ? 0.34 : 0.72;
  for (const { x, z, ux, uz } of bays) {
    const at = (along: number, across: number): Pt => [x + ux * along - uz * across, z + uz * along + ux * across];
    b.line([at(0.7, 0), at(1.5, 0)], 1 + rand() * 0.5, `rgb(34 34 35 / ${(0.12 + rand() * 0.3).toFixed(2)})`);
    b.line([at(2.5, -1.3), at(-2.5, -1.3), at(-2.5, 1.3), at(2.5, 1.3)], 0.15, `rgb(222 220 210 / ${bright * (0.7 + rand() * 0.3)})`);
  }
  for (const p of layout.parking) b.line(closed(p), 0.4, "rgb(176 172 160)");
}

// ---- Worked out per pixel ------------------------------------------------------------------------

/** Declarations every ground shader needs first. `LOOK(map, at)` reads a texture: by its mip level on the land, at its finest from a blade's root; `GRAIN` is a pixel, in km. */
export const GROUNDS = /* glsl */ `
  uniform sampler2D uPave, uTurf;
  float gust(vec2 q) {
    // Patches of moving air, longer across the wind than along it, carried the way it blows at the speed it blows. Still air carries nothing.
    float force = clamp((uSpeed - 0.1) / 0.75, 0.0, 1.0); if (force <= 0.0) return 0.0;
    vec2 p = q - uDrift * uTime * (uSpeed - 0.1) * 0.0174; p = vec2(dot(p, uDrift), dot(p, vec2(-uDrift.y, uDrift.x)));
    return sqrt(force) * smoothstep(0.40, 0.64, LOOK(uNoise, p / vec2(0.30, 0.52)).r * 0.62 + LOOK(uNoise, p / vec2(0.105, 0.17) + 0.31).r * 0.38);
  }
  /** Short, 1, beside runway and taxiways; left to grow further out. */
  float mown(vec2 rw, float edge) { return max(1.0 - smoothstep(0.068, 0.084, abs(rw.x)), 1.0 - smoothstep(7.0, 15.0, edge)); }
  /** The colour of the grass at a place: green where it is damp, straw where it is dry, and bare soil along whatever is paved. */
  vec3 lawn(vec3 pic, vec4 pave, float edge, vec2 rw) {
    float n = LOOK(uNoise, rw * 2.9).r, m = LOOK(uNoise, rw * 17.0 + 0.2).r, k = LOOK(uNoise, rw * 83.0 + 0.6).r, l = dot(pic, vec3(0.3, 0.6, 0.1));
    float close = 1.0 - smoothstep(3.0, 6.0, edge), green = max(smoothstep(0.01, 0.04, pic.g - pic.b * 1.12), close);
    float dry = smoothstep(0.36, 0.64, n * 0.42 + m * 0.36 + k * 0.22);
    vec3 grass = mix(vec3(0.128, 0.146, 0.063), vec3(0.305, 0.258, 0.142), dry * 0.85) * mix(clamp(l / 0.178, 0.25, 1.35), 1.0, close);
    vec3 col = mix(pic, grass, green * 0.82);
    col *= 1.0 + 0.07 * (smoothstep(0.35, 0.65, abs(fract(rw.x / 0.0146) - 0.5) * 2.0) - 0.5) * (1.0 - smoothstep(0.068, 0.084, abs(rw.x))) * (1.0 - smoothstep(0.002, 0.006, GRAIN)); // the mower's passes
    // Worn: dust and grit at the edge, thinning out unevenly, and scuffed patches here and there.
    float bare = (1.0 - smoothstep(0.1, 2.9, edge + (k - 0.5) * 5.0)) * mix(0.62, 0.92, 1.0 - pave.b) + 0.55 * smoothstep(0.60, 0.68, m * 0.55 + k * 0.45);
    return mix(col, vec3(0.262, 0.212, 0.146) * (0.8 + 0.4 * k), clamp(bare, 0.0, 1.0) * green);
  }
`;
/** Roads and other paving. `m` is metres in the runway's frame. Needs over() and what GROUNDS declares. */
export const PAVED = /* glsl */ `
  vec3 paved(vec3 pic, vec4 pave, float edge, vec2 m) {
    float off = (pave.g - 0.50196) * 25.5, dashed = pave.a, half_ = abs(off) - edge, marked = pave.b * smoothstep(2.2, 3.2, half_); // an unmarked edge has no width of its own
    float stone = texture2D(uTurf, m / 1.9).b, stain = texture2D(uNoise, m / 47.0).r, fine = texture2D(uNoise, m / 9.0 + 0.4).g, dark = 1.0 - smoothstep(0.16, 0.34, pic.b);
    vec3 col = pic * (1.0 + (stone - 0.5) * mix(0.16, 0.55, dark)) * (0.80 + 0.4 * stain) * (0.92 + 0.16 * fine);
    if (marked > 0.02 && abs(m.x) < ${AIRSIDE}.0 && abs(m.y) < uRunway.y * 1000.0) {
      // A taxiway: one yellow line. The picture's own, blurred where the picture is coarse, is cleared from under it.
      col = mix(col, vec3(0.098, 0.098, 0.096) * (0.72 + 0.5 * stain) * (1.0 + (stone - 0.5) * 0.5), marked * (1.0 - smoothstep(3.0, 6.0, abs(off))));
      col = mix(col, vec3(0.66, 0.42, 0.04), marked * over(abs(off), -1.0, 0.28, fwidth(off) + 1e-3) * (0.75 + 0.25 * fine));
    } else if (marked > 0.02) {
      // Lanes of equal width. Tyres polish two tracks in each, and dust gathers at the kerb.
      float lanes = half_ > 6.2 ? 4.0 : 2.0, lane = 2.0 * half_ / lanes, at = fract(abs(off) / max(lane, 1.0)), wo = fwidth(off) + 1e-3, we = fwidth(edge) + 1e-3;
      col *= 1.0 - 0.17 * marked * (exp(-pow((at - 0.27) * 9.0, 2.0)) + exp(-pow((at - 0.73) * 9.0, 2.0)));
      col = mix(col, vec3(0.27, 0.24, 0.19), 0.35 * marked * smoothstep(-1.3, -0.1, edge + (fine - 0.5)));
      float gap = smoothstep(0.50, 0.50 - 0.04 - fwidth(dashed), dashed), on = over(edge, -0.78, -0.58, we);
      on = max(on, lanes > 3.0 ? max(over(abs(off), 0.12, 0.34, wo), over(abs(abs(off) - half_ * 0.5), -1.0, 0.11, wo) * gap) : over(abs(off), -1.0, 0.11, wo) * gap);
      col = mix(col, vec3(0.62, 0.61, 0.57), on * marked * (0.55 + 0.35 * smoothstep(0.3, 0.6, fine)));
      col = mix(col, vec3(0.40, 0.385, 0.35), over(edge, -0.26, 0.2, we) * marked);
    }
    return col;
  }
`;
/** What keeps the sun off a place on the ground: hills, drifting cloud, buildings and the aircraft. */
export const SUNLIT = /* glsl */ `
  float sunlit(vec3 at, float up, float built) {
    vec2 q = at.xz;
    float shade = mix(1.0, LOOK(uShade, q / uSpan + 0.5).r, step(max(abs(q.x), abs(q.y)), uSpan * 0.5));
    shade = mix(1.0, shade, 0.35 + 0.65 * up);
    float over_ = uCover > 0.001 ? smoothstep(uThreshold, uThreshold + 0.16, LOOK(uNoise, (q + uKey.xz / max(uKey.y, 0.25) * 1.6 - uDrift * uTime * uSpeed) / 46.0).a) * uCover : 0.0;
    shade *= 1.0 - 0.72 * over_;
    if (built > 0.0) shade *= mix(1.0, cityShade(at + vec3(0.0, 0.002, 0.0)), built);
    // The aircraft's own shadow, softer the higher it is.
    if (uPlaneOn > 0.0) {
      vec2 s = (uPlaneView * vec4(at, 1.0)).xy * 0.5 + 0.5;
      if (max(abs(s.x - 0.5), abs(s.y - 0.5)) < 0.5) { float k = 0.0; for (int i = -PLANE; i <= PLANE; i++) for (int j = -PLANE; j <= PLANE; j++) k += LOOK(uPlane, s + vec2(i, j) * uPlaneSoft).r; shade *= 1.0 - 0.94 * uPlaneOn * k / float((2 * PLANE + 1) * (2 * PLANE + 1)); }
    }
    return shade;
  }
`;

// ---- Grass that stands ---------------------------------------------------------------------------

/**
 * Tufts of a few blades, in square patches laid out over the field in three sizes: small and dense close by, large and thin further off. Only patches that are in
 * view, near enough and have grass in them are drawn; toward the end of a patch's reach each tuft has sunk into the ground by itself, so none is seen to go.
 * Everything, light included, is worked out at the blade's corners.
 */
const GRASS_VERT = (shade: string, standing: string) => /* glsl */ `
  #define LOOK(map, at) textureLod(map, at, 0.0)
  #define PLANE 0
  ${standing} ${SKY.replace("gl_FragCoord.xy", "vec2(0.0)") /* the dither, unused here, is for pixels */} ${shade}
  uniform sampler2D uNoise, uShade, uField, uPlane; uniform vec4 uFrame; uniform vec2 uPlain, uHalf, uDrift;
  uniform vec3 uKey, uKeyColor, uAmbient, uEye; uniform mat4 uPlaneView; uniform float uPlaneOn, uPlaneSoft, uNight, uLit, uTime, uSpeed, uThreshold, uCover, uSpan, uHaze, uScale;
  #define GRAIN 0.0
  ${GROUNDS} ${SUNLIT}
  const vec2 PATCH = vec2(SIDE, REACH);
  attribute vec4 aAt; attribute vec2 aCell; // where in its patch, two chances; which patch
  varying vec3 vCol;
  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0);
    // The same tufts stand in every patch, so each takes them turned about its own way.
    float own1 = fract(sin(dot(aCell, vec2(12.9898, 78.233))) * 43758.5453); vec2 in1 = own1 < 0.5 ? aAt.xy : aAt.yx; in1 = vec2(fract(own1 * 8.0) < 0.5 ? in1.x : 1.0 - in1.x, fract(own1 * 4.0) < 0.5 ? in1.y : 1.0 - in1.y);
    vec2 rw = (aCell + in1) * PATCH.x, p = uFrame.xy + vec2(-uFrame.w * rw.x + uFrame.z * rw.y, uFrame.z * rw.x + uFrame.w * rw.y);
    vec3 root = vec3(p.x, uPlain.x + uPlain.y * rw.y, p.y);
    float away = distance(root, uEye), left = 1.0 - smoothstep(0.70, 1.0, away / (PATCH.y * mix(0.5, 1.0, aAt.z)));
    if (left < 0.03) return;
    vec4 pave = LOOK(uPave, rw / (2.0 * uHalf) + 0.5); float edge = (pave.r - 0.50196) * 25.5, chance = fract(aAt.w + own1);
    float open = smoothstep(0.6, 0.95, pave.b) * smoothstep(0.25, 2.4, edge - chance * 1.4);
    if (open < 0.05) return;
    float k = LOOK(uNoise, rw * 83.0 + 0.6).r, m = LOOK(uNoise, rw * 17.0 + 0.2).r, full = smoothstep(0.34, 0.60, k * 0.5 + m * 0.5);
    if (chance > 0.35 + 0.65 * full) return;
    float coarse = smoothstep(0.012, 0.06, PATCH.x), tall = mix(0.62, 0.27, mown(rw, edge)) * (0.55 + 0.75 * full) * (0.65 + 0.7 * aAt.z) * (0.72 + 0.6 * coarse) * open * left; // metres, and half as tall again as it is, like the buildings (airport.ts: TALL)
    float turn = aAt.z * 91.0 + position.z * 2.39996, own = fract(aAt.w * 37.0 + position.z * 0.618), t = position.y;
    vec2 out_ = vec2(cos(turn), sin(turn)); p = root.xz + out_ * (0.015 + 0.085 * own) * (1.0 + 1.6 * coarse) * 0.001;
    tall *= 0.55 + 0.6 * own;
    // Each blade leans its own way and bends with the air: steadily, more as a gust passes, with a small shiver of its own.
    float push = gust(root.xz), force = sqrt(clamp((uSpeed - 0.1) / 0.75, 0.0, 1.0));
    vec2 bend = out_ * (0.18 + 0.42 * fract(own * 7.0)) + uDrift * (0.10 * force + 0.62 * push) * (0.75 + 0.5 * own) + vec2(-out_.y, out_.x) * sin(uTime * (1.6 + 1.7 * own) + turn * 5.0) * (0.012 + 0.07 * push);
    vec3 at = vec3(p.x, root.y, p.y) + vec3(bend.x * t * t, t * (1.0 - 0.22 * dot(bend, bend) * t), bend.y * t * t) * tall * 0.001;
    // Never thinner than a pixel, or it would flicker.
    vec2 aside = normalize(vec2(-(root.z - uEye.z), root.x - uEye.x)); float wide = max(0.008 + 0.006 * own, 0.95 * away / uScale * 1000.0) * (1.0 - 0.82 * t * t);
    at.xz += aside * position.x * wide * 0.001;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);

    vec4 laid = LOOK(uField, rw / (2.0 * uHalf) + 0.5); vec3 col = lawn(laid.rgb / max(laid.a, 0.01), pave, edge, rw);
    float apart = exp(-away / 0.3); // close by every blade is seen; from further off only the tone they make together
    col = mix(col, mix(vec3(0.40, 0.335, 0.19), vec3(0.140, 0.172, 0.068), step(0.42, fract(own * 13.0 + aAt.z * 5.0))), 0.42 * apart * (0.4 + 0.6 * t));
    col *= mix(1.0 + 0.10 * (t - 0.4), (0.60 + 0.66 * t) * (0.82 + 0.36 * fract(own * 3.0)), apart) * (1.0 + 0.16 * push * t);
    vec3 view = normalize(at - uEye);
    float sun = sunlit(root, 1.0, 1.0), through = pow(max(dot(view, uKey), 0.0), 3.0) * t * apart;
    vec3 lit = col * (uKeyColor * sun * (uKey.y * (1.0 - 0.25 * apart * (1.0 - t)) + 0.5 * through) + uAmbient * 1.15 + uKeyColor * 0.05);
    lit += col * vec3(1.0, 0.94, 0.82) * uNight * uLit * 0.55 * exp(-away / 0.17);
    float mist = uHaze * 0.93 * smoothstep(0.42, 0.78, LOOK(uNoise, (root.xz + vec2(uTime * 0.05, -uTime * 0.03)) / 19.0).r) * 0.62;
    vCol = film(mix(lit, skyAt(normalize(vec3(view.x, 0.015, view.z))) * 0.92 + uAmbient * 0.12, mist), uLift);
  }
`;

/** Side of a patch and how far off it is drawn, in km, and the tufts in it for a large screen and a small one. */
const PATCHES = [[0.01, 0.04, 460, 280], [0.024, 0.15, 620, 260], [0.064, 0.32, 1400, 280]] as const, BLADES = 4;
/** The most patches of one size that can be in view. */
const MOST = 160;
/** Which patches of a size have any grass in them. */
function standOf({ paving }: Grounds, half: Vector2, side: number): Uint8Array {
  const { data, width: w, height: h } = paving.image as { data: Uint8Array; width: number; height: number }, across = Math.ceil((2 * half.x) / side / 2) * 2, rows = Math.ceil((2 * half.y) / side / 2) * 2, out = new Uint8Array(across * rows), step = (PAVE_M * 0.001) / side;
  for (let r = 0; r < h; r += 1) for (let c = 0; c < w; c += 1) { const i = (r * w + c) * 4; if (data[i] > 128 && data[i + 2] > 140) out[Math.floor((r + 0.5 - h / 2) * step + rows / 2) * across + Math.floor((c + 0.5 - w / 2) * step + across / 2)] = 1; }
  return out;
}

export function createGrass(o: { uniforms: Record<string, IUniform>; standing: string; shade: string; frame: Frame; grounds: Grounds; half: Vector2; groundY: (x: number, z: number) => number; pointScale: { value: number }; small: boolean }) {
  const { frame: f, half } = o, rand = seeded(63), group = new Group(), seen = new Matrix4(), frustum = new Frustum(), ball = new Sphere();
  // Inside the fence the land is one even slope (land.ts: reliefOf), so a blade's root needs no look-up.
  const y0 = o.groundY(f.cx, f.cz), rise = o.groundY(f.cx + f.ux, f.cz + f.uz) - y0;
  // The land's own uniforms, not a copy: what is set on one is set on the other.
  Object.assign(o.uniforms, { uPlain: { value: new Vector2(y0, rise) }, uScale: o.pointScale });
  const vertexShader = GRASS_VERT(o.shade, o.standing), fragmentShader = "varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0); }";
  const tiers = PATCHES.map(([side, reach, many, few], k) => {
    const geo = new InstancedBufferGeometry(), tufts = o.small ? few : many, pos: number[] = [], at: number[] = [], index: number[] = [];
    for (let i = 0; i < tufts; i += 1) {
      const own = [rand(), rand(), rand(), rand()];
      for (let b = 0; b < BLADES; b += 1) {
        const n = pos.length / 3; // further off a blade is one triangle: its bend could not be seen
        if (k < 2) { pos.push(-0.5, 0, b, 0.5, 0, b, -0.5, 0.5, b, 0.5, 0.5, b, 0, 1, b); index.push(n, n + 1, n + 2, n + 2, n + 1, n + 3, n + 2, n + 3, n + 4); } else { pos.push(-0.5, 0, b, 0.5, 0, b, 0, 1, b); index.push(n, n + 1, n + 2); }
        for (let v = k < 2 ? 5 : 3; v > 0; v -= 1) at.push(...own);
      }
    }
    const cells = new InstancedBufferAttribute(new Float32Array(2 * MOST), 2).setUsage(DynamicDrawUsage);
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3)); geo.setAttribute("aAt", new Float32BufferAttribute(at, 4)); geo.setAttribute("aCell", cells); geo.setIndex(index);
    const material = new ShaderMaterial({ vertexShader, fragmentShader, side: DoubleSide, uniforms: o.uniforms, defines: { SIDE: side, REACH: reach } });
    const mesh = new Mesh(geo, material); mesh.frustumCulled = false; mesh.renderOrder = 0.5; group.add(mesh);
    return { side, reach, geo, mesh, cells, across: Math.ceil((2 * half.x) / side / 2) * 2, stand: standOf(o.grounds, half, side) };
  });
  return {
    group,
    /** Call before drawing: which patches there are to draw. From higher up the land's own tones are all there is to see. */
    look(camera: PerspectiveCamera, low: number) {
      const { x, y, z } = camera.position, dx = x - f.cx, dz = z - f.cz, across = -dx * f.uz + dz * f.ux, along = dx * f.ux + dz * f.uz, up = y - y0 - rise * along;
      frustum.setFromProjectionMatrix(seen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const t of tiers) {
        let n = 0;
        if (low < 0.01 && up < t.reach) for (let i = Math.floor((across - t.reach) / t.side); i <= (across + t.reach) / t.side; i += 1) for (let j = Math.floor((along - t.reach) / t.side); j <= (along + t.reach) / t.side; j += 1) {
          const a = (i + 0.5) * t.side, l = (j + 0.5) * t.side, c = i + t.across / 2;
          if (n >= MOST || c < 0 || c >= t.across || !t.stand[(j + t.stand.length / t.across / 2) * t.across + c] || Math.hypot(a - across, l - along) > t.reach + t.side * 0.71) continue;
          ball.center.set(f.cx - f.uz * a + f.ux * l, y0 + rise * l, f.cz + f.ux * a + f.uz * l); ball.radius = t.side * 0.72;
          if (frustum.intersectsSphere(ball)) { t.cells.setXY(n, i, j); n += 1; }
        }
        t.geo.instanceCount = n; t.mesh.visible = n > 0; t.cells.needsUpdate = n > 0;
      }
    },
  };
}
