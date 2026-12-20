/**
 * Tribhuvan International as it lies: runway 02/20, taxiways, aprons, terminals, tower, and the city at its fence.
 * Literal (OpenStreetMap): where every one of these is, its outline and its direction.
 * After photographs (Wikimedia Commons): the terminal's brick storeys, glazed bays, blue roof edge and lattice roof, the pale tower,
 * the masts on the apron, and the words of the sign and where they stand. The sign is drawn about three times its real width, to be read from the runway.
 * Runway markings follow the ICAO pattern for a runway this size. Illustrative: building heights where none is mapped, parked aircraft,
 * buses, cars and trees. The page says so.
 */
import { TAXI } from "../../../flight";
import {
  BoxGeometry, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DepthTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedBufferGeometry, LatheGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, Shape, Sphere, SRGBColorSpace,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from "three";
import { seeded } from "../kit";
import { SKY, type Light } from "./air";
import { inRunway, taxiWide, within, type Bay } from "./field";
import { groundsOf, paintRoads, turfMap } from "./grounds";

type Pt = number[]; // metres east and south of the centre
export interface Layout {
  runway: { ends: Pt[]; width: number }; fence: Pt[]; taxiways: Array<{ ref: string; pts: Pt[] }>; aprons: Pt[][]; stands: Pt[][];
  terminals: Array<{ name: string; pts: Pt[] }>; tower: Pt; roads: Array<{ w: number; loose?: boolean; pts: Pt[] }>; parking: Pt[][]; woods: Pt[][]; golf: Pt[][]; rivers: Pt[][]; buildings: string;
}

const M = 0.001; // metres to world units
/** Buildings stand half as tall again as they are: less than the land's stretch, or the city would look like towers. */
const TALL = 1.5 * M;
/** Half the painted ground around the runway, in km: across it and along it. */
export const HALF = new Vector2(0.95, 1.9);
export const CITY_KM = 0.95;

export function frameOf(layout: Layout) {
  const [s, n] = layout.runway.ends; // south end (threshold 02) first
  const len = Math.hypot(n[0] - s[0], n[1] - s[1]);
  return { cx: ((s[0] + n[0]) / 2) * M, cz: ((s[1] + n[1]) / 2) * M, ux: (n[0] - s[0]) / len, uz: (n[1] - s[1]) / len, len: len * M };
}
export type Frame = ReturnType<typeof frameOf>;

/** Distance in km from the airport's fence, 0 inside it. */
export function outsideFence(layout: Layout) {
  const p = layout.fence, xs = p.map((q) => q[0] * M), zs = p.map((q) => q[1] * M);
  const box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return (x: number, z: number) => {
    if (x < box[0] - 0.5 || x > box[1] + 0.5 || z < box[2] - 0.5 || z > box[3] + 0.5) return 1;
    let inside = false, best = Infinity;
    for (let i = 0, j = xs.length - 1; i < xs.length; j = i, i += 1) {
      if (zs[i] > z !== zs[j] > z && x < ((xs[j] - xs[i]) * (z - zs[i])) / (zs[j] - zs[i]) + xs[i]) inside = !inside;
      const dx = xs[j] - xs[i], dz = zs[j] - zs[i], t = Math.max(0, Math.min(1, ((x - xs[i]) * dx + (z - zs[i]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, (x - xs[i] - t * dx) ** 2 + (z - zs[i] - t * dz) ** 2);
    }
    return inside ? 0 : Math.sqrt(best);
  };
}

// ---- The ground, drawn from above ------------------------------------------------------------

/** The part of the field around the terminal and its apron, painted again several times finer: west, east, south and north edge, metres from the runway's middle. */
const CORE = [-430, 60, -155, 500];
/** The car parks and the roads between them, on the city side, the same way. */
const LOTS = [-615, -330, 190, 830];
let paintCache: { layout: Layout; small: boolean; maps: CanvasTexture[] } | null = null;
/** Everything flat, as pictures laid over the land: it follows the ground by itself and costs one texture read each. */
export function paint(layout: Layout, f: Frame, small: boolean): CanvasTexture[] {
  if (paintCache?.layout === layout && paintCache.small === small) return paintCache.maps;
  paintCache?.maps.forEach((m) => m.dispose());
  const wide = [-HALF.x * 1000, HALF.x * 1000, -HALF.y * 1000, HALF.y * 1000];
  paintCache = { layout, small, maps: [paintPart(layout, f, small, wide, small ? 0.5 : 1), paintPart(layout, f, small, CORE, small ? 2 : 4), paintPart(layout, f, small, LOTS, small ? 1.5 : 3)] };
  return paintCache.maps;
}
/** `s`: pixels per metre. */
function paintPart(layout: Layout, f: Frame, small: boolean, [a0, a1, l0, l1]: number[], s: number): CanvasTexture {
  const w = Math.round((a1 - a0) * s), h = Math.round((l1 - l0) * s);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext("2d")!;
  const rand = seeded(5);
  // From metres east and south to the picture: north end of the runway up.
  const at = ([x, z]: Pt): [number, number] => { const dx = x - f.cx * 1000, dz = z - f.cz * 1000; return [(-dx * f.uz + dz * f.ux - a0) * s, (l1 - dx * f.ux - dz * f.uz) * s]; };
  const trace = (pts: Pt[], close = false) => { c.beginPath(); pts.forEach((p, i) => { const [x, y] = at(p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); if (close) c.closePath(); };
  const fill = (pts: Pt[], color: string) => { trace(pts, true); c.fillStyle = color; c.fill(); };
  const line = (pts: Pt[], width: number, color: string, dash: number[] = [], from = 0) => { trace(pts); c.setLineDash(dash.map((d) => d * s)); c.lineDashOffset = from * s; c.lineWidth = Math.max(width * s, 0.6); c.strokeStyle = color; c.lineJoin = "round"; c.lineCap = dash.length ? "butt" : "round"; c.stroke(); c.setLineDash([]); };

  for (const p of layout.woods) fill(p, "rgb(50 62 38)");
  for (const p of layout.golf) fill(p, "rgb(100 108 66)");
  for (const p of layout.rivers) { line(p, 34, "rgb(128 116 90)"); line(p, 15, "rgb(74 84 80)"); }

  // Inside the fence: winter grass, worn in patches.
  c.save();
  trace(layout.fence, true); c.fillStyle = "rgb(122 118 86)"; c.fill(); c.clip();
  for (let i = 0; i < 360e-6 * (a1 - a0) * (l1 - l0); i += 1) {
    const r = (6 + rand() * 42) * s, x = rand() * w, y = rand() * h, g = c.createRadialGradient(x, y, 0, x, y, r), tone = rand();
    const rgb = tone < 0.46 ? "100 104 70" : tone < 0.82 ? "142 132 98" : "166 140 100";
    g.addColorStop(0, `rgb(${rgb} / 0.5)`); g.addColorStop(1, `rgb(${rgb} / 0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  c.restore();
  line([...layout.fence, layout.fence[0]], 3, "rgb(178 168 146)");

  // All paving is laid wider than it is; its true edge is cut on the ground itself (grounds.ts), so it is sharp and the grass can fray along it.
  paintRoads({ c, s, rand, fill, trace, line }, layout, groundsOf(layout, f, HALF));
  for (const t of layout.taxiways) line(t.pts, taxiWide(t) + 6, "rgb(100 100 98)");
  for (const p of layout.aprons) line([...p, p[0]], 4, "rgb(186 182 170)");
  // Aprons: pale concrete in slabs.
  for (const p of layout.aprons) {
    fill(p, "rgb(186 182 170)");
    c.save(); trace(p, true); c.clip();
    c.strokeStyle = "rgb(150 146 136 / 0.6)"; c.lineWidth = Math.max(0.5, 0.14 * s);
    for (let x = 0; x < w; x += 7.5 * s) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y < h; y += 7.5 * s) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    for (let i = 0; i < 0.007 * (a1 - a0) * (l1 - l0); i += 1) { c.fillStyle = `rgb(${rand() < 0.5 ? "110 106 98" : "206 202 192"} / ${0.05 + rand() * 0.1})`; c.fillRect(Math.floor(rand() * w / (7.5 * s)) * 7.5 * s, Math.floor(rand() * h / (7.5 * s)) * 7.5 * s, 7.5 * s, 7.5 * s * (1 + Math.floor(rand() * 3))); }
    c.restore();
  }
  // Taxiways: asphalt, darker where the wheels run, then one yellow line down the middle of every way an aircraft takes.
  for (const t of layout.taxiways) if (t.ref) { line(t.pts, 23, "rgb(100 100 98)"); line(t.pts, 22, "rgb(70 71 73 / 0.16)", [18 + rand() * 50, 90 + rand() * 200], rand() * 200); for (const k of [11, 8.5, 6, 3.5]) line(t.pts, k, "rgb(50 51 53 / 0.09)"); }
  for (const t of [...layout.taxiways.map((x) => x.pts), ...layout.stands]) { line(t, 1.1, "rgb(60 60 58 / 0.5)"); line(t, 0.55, "rgb(222 178 44)"); }
  // Where the apron gives way to the taxiway: the double yellow edge.
  for (const p of layout.aprons) for (const d of [0, 1.2]) { c.save(); trace(p, true); c.clip(); trace(p, true); c.lineWidth = (2.4 - d) * 2 * s; c.strokeStyle = d ? "rgb(186 182 170)" : "rgb(206 166 52)"; c.stroke(); c.restore(); }

  // The runway in its own straight frame: worn asphalt and rubber. Its markings are worked out per pixel on the ground itself (land.ts), so they stay sharp.
  const L = f.len * 1000, W = layout.runway.width;
  c.save();
  c.translate(-a0 * s, l1 * s); c.scale(s, s);
  const rect = (x: number, y: number, a: number, b: number, color: string) => { c.fillStyle = color; c.fillRect(x - a / 2, y - b / 2, a, b); };
  rect(0, 0, W + 21, L + 126, "rgb(107 105 100)");
  rect(0, 0, W, L, "rgb(56 58 62)");
  for (let y = -L / 2; y < L / 2; y += 24) rect((rand() - 0.5) * 4, y, W * 0.96, 24, `rgb(${rand() < 0.5 ? "40 42 46" : "78 79 82"} / ${rand() * 0.16})`);
  for (const e of [-1, 1]) for (let i = 0; i < 70; i += 1) rect((rand() < 0.5 ? -1 : 1) * (4 + rand() * 3.5), e * (L / 2 - 260 - rand() * 480), 1 + rand(), 60 + rand() * 120, "rgb(22 23 26 / 0.16)");
  c.restore();

  const map = new CanvasTexture(canvas);
  Object.assign(map, { colorSpace: SRGBColorSpace, premultiplyAlpha: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, anisotropy: small ? 4 : 12 });
  return map;
}

/** The two runway numbers, for the ground shader: 02 on the left half, 20 on the right. */
let numbers: CanvasTexture | null = null;
function numberMap(): CanvasTexture {
  if (numbers) return numbers;
  const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 128;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#000"; c.fillRect(0, 0, 256, 128); c.fillStyle = "#fff"; c.font = "700 150px Arial, Helvetica, sans-serif"; c.textAlign = "center"; c.textBaseline = "alphabetic";
  for (const [i, t] of ["02", "20"].entries()) { c.save(); c.translate(64 + 128 * i, 118); c.scale(0.68, 1); c.fillText(t, 0, 0); c.restore(); }
  numbers = new CanvasTexture(canvas);
  Object.assign(numbers, { minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 12 });
  return numbers;
}

/** The sign: free-standing white letters on the roof, and the same name in both languages in pale gold on the brick below. */
let signs: CanvasTexture | null = null;
function signMap(): CanvasTexture {
  if (signs) return signs;
  const canvas = document.createElement("canvas"); canvas.width = 2048; canvas.height = 384;
  const c = canvas.getContext("2d")!;
  c.textAlign = "center"; c.textBaseline = "middle";
  const put = (text: string, y: number, px: number, color: string, wide: number) => { c.font = `700 ${px}px Arial, "Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari", sans-serif`; c.fillStyle = color; c.fillText(text, 1024, y, wide); };
  put("TRIBHUVAN INTERNATIONAL AIRPORT", 66, 112, "#ffffff", 2030);
  put("त्रिभुवन अन्तर्राष्ट्रिय विमानस्थल", 190, 100, "#f0d9a0", 2030);
  put("TRIBHUVAN INTERNATIONAL AIRPORT", 322, 106, "#f0d9a0", 2030);
  signs = new CanvasTexture(canvas);
  Object.assign(signs, { colorSpace: SRGBColorSpace, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 12 });
  return signs;
}

// ---- Light shared by everything that stands --------------------------------------------------

/** Cast shadow of the buildings, from one depth picture taken from the light. */
export const CITY_SHADE = /* glsl */ `
  uniform sampler2D uCityDepth; uniform mat4 uCityView; uniform float uCityOn;
  float cityShade(vec3 p) {
    if (uCityOn < 0.5) return 1.0;
    vec3 s = (uCityView * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    if (min(s.x, s.y) < 0.01 || max(s.x, s.y) > 0.99) return 1.0;
    vec2 e = vec2(0.8) / vec2(textureSize(uCityDepth, 0)); float z = s.z - 0.0007, open = 0.0;
    for (int i = 0; i < 4; i++) open += step(z, texture2D(uCityDepth, s.xy + e * vec2(i < 2 ? -1.0 : 1.0, (i == 0 || i == 2) ? -1.0 : 1.0)).r);
    return open * 0.25;
  }
`;
const STAND_VERT = /* glsl */ `
  varying vec3 vN, vAt; varying float vDepth;
  void place(vec3 p, vec3 n, float base) {
    float k = standing(length(p.xz)); vN = n; vAt = vec3(p.x, base * k + (p.y - base) * smoothstep(0.05, 0.6, k), p.z);
    vec4 mv = viewMatrix * vec4(vAt, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
  }
`;
const LIT = /* glsl */ `
  uniform vec3 uKey, uKeyColor, uAmbient, uEye; uniform float uNight, uRange;
  varying vec3 vN, vAt; varying float vDepth;
  vec3 stand(vec3 col, vec3 n, float ground, vec3 own) {
    float sun = max(dot(n, uKey), 0.0) * cityShade(vAt + n * 0.004);
    vec3 lit = col * (uKeyColor * sun + uAmbient * (0.62 + 0.38 * n.y) * mix(0.62, 1.15, ground) + uKeyColor * 0.06 * ground) + own;
    vec3 view = normalize(vAt - uEye);
    return film(mix(lit, skyAt(normalize(vec3(view.x, 0.015, view.z))), 1.0 - exp(-pow(vDepth / uRange, 1.35))));
  }
`;

const BLOCK_VERT = (standing: string) => /* glsl */ `
  ${standing} ${STAND_VERT}
  attribute vec4 aSpot, aSize; // x, ground, z, turn; width, depth, height, seed
  varying vec3 vBox; varying float vSeed; varying vec3 vSize;
  void main() {
    float c = cos(aSpot.w), s = sin(aSpot.w); vec2 q = position.xz * aSize.xy;
    vBox = position; vSeed = aSize.w; vSize = aSize.xyz;
    place(vec3(aSpot.x + q.x * c - q.y * s, aSpot.y + position.y * aSize.z, aSpot.z + q.x * s + q.y * c), vec3(normal.x * c - normal.z * s, normal.y, normal.x * s + normal.z * c), aSpot.y);
  }
`;
const BLOCK_FRAG = /* glsl */ `
  ${SKY} ${CITY_SHADE} ${LIT}
  varying vec3 vBox, vSize; varying float vSeed;
  float pick(float k) { return fract(vSeed * k); }
  void main() {
    vec3 n = normalize(vN); float big = smoothstep(0.03, 0.05, min(vSize.x, vSize.y)), far = smoothstep(4.5, 13.0, vDepth);
    vec3 own = vec3(0.0), col;
    if (vSeed >= 2.0) {
      // Inside the fence nothing is a house: sheds, hangars and offices, in sheet metal and pale render.
      bool hangar = vSeed >= 4.0; float up = vBox.y * vSize.z / 0.0015, side = (abs(vBox.x) > 0.499 ? vBox.z * vSize.y : vBox.x * vSize.x) * 1000.0;
      float rib = fract((n.y > 0.5 ? vBox.x * vSize.x * 1000.0 : side) / 1.2), soft = 1.0 - smoothstep(0.2, 0.7, fwidth(side / 1.2));
      col = mix(vec3(0.33, 0.35, 0.36), vec3(0.45, 0.41, 0.34), pick(5.3)); if (n.y > 0.5) col = mix(vec3(0.34, 0.40, 0.46), vec3(0.44, 0.45, 0.45), pick(3.1));
      col *= 1.0 - 0.16 * smoothstep(0.6, 0.9, rib) * soft;
      if (n.y < 0.5) {
        float wide = (abs(vBox.x) > 0.499 ? vSize.y : vSize.x) * 1000.0;
        if (hangar) col = mix(col, vec3(0.20, 0.24, 0.29), step(abs(side), wide * 0.38) * step(up, 7.6) * 0.85);
        else { float pane = step(0.2, fract(side / 3.4)) * step(1.1, mod(up, 3.4)) * step(mod(up, 3.4), 2.5) * step(19.0, wide); col = mix(col, vec3(0.06, 0.08, 0.10), pane * 0.8); own = vec3(1.0, 0.80, 0.55) * uNight * pane * step(0.4, fract(sin(floor(side / 3.4) * 12.9 + vSeed * 91.0) * 437.5)) * 0.55; }
      }
      gl_FragColor = vec4(stand(col, n, n.y > 0.5 ? 1.0 : smoothstep(0.0, 0.5, vBox.y), own), 1.0);
      return;
    }
    if (n.y > 0.5) {
      // Flat concrete roofs, some brick-red, some sheet metal, with a parapet and a patch or two.
      float k = pick(7.13); vec3 slab = mix(vec3(0.30, 0.27, 0.24), vec3(0.50, 0.46, 0.41), pick(3.7));
      col = k < 0.70 ? slab : k < 0.86 ? vec3(0.28, 0.135, 0.09) : k < 0.95 ? vec3(0.20, 0.26, 0.32) : vec3(0.19, 0.25, 0.20);
      col = mix(col, vec3(0.46, 0.47, 0.47), big);
      vec2 rim = (0.5 - abs(vBox.xz)) * vSize.xy; float edge = min(rim.x, rim.y), w = fwidth(edge);
      col *= mix(1.0, 1.22, (1.0 - smoothstep(0.0008, 0.0008 + w, edge)) * (1.0 - big));
      col *= 0.9 + 0.2 * step(0.5, fract(vBox.x * 1.5 + pick(5.0))) * step(0.45, fract(vBox.z * 1.5 + pick(9.0)));
    } else {
      float k = pick(11.7);
      col = k < 0.34 ? mix(vec3(0.27, 0.125, 0.08), vec3(0.34, 0.175, 0.12), pick(2.3)) : k < 0.66 ? mix(vec3(0.34, 0.30, 0.25), vec3(0.44, 0.40, 0.34), pick(6.1)) : k < 0.80 ? vec3(0.39, 0.28, 0.22) : k < 0.92 ? vec3(0.30, 0.32, 0.33) : vec3(0.42, 0.34, 0.20);
      // Windows, one row a storey. From afar only their average is left.
      vec2 wall = vec2((abs(vBox.x) > 0.499 ? vBox.z * vSize.y : vBox.x * vSize.x) / 0.0032, vBox.y * vSize.z / 0.0045);
      vec2 cell = fract(wall), id = floor(wall); float near1 = 1.0 - smoothstep(0.25, 0.8, max(fwidth(wall.x), fwidth(wall.y)));
      float pane = step(0.24, cell.x) * step(cell.x, 0.76) * step(0.3, cell.y) * step(cell.y, 0.82), on = step(0.62, fract(sin(dot(id, vec2(12.9, 78.2)) + vSeed * 91.0) * 437.5));
      col = mix(col, vec3(0.06, 0.07, 0.08), mix(0.2, pane, near1) * 0.85);
      own = vec3(1.0, 0.62, 0.30) * uNight * mix(0.045, pane * on * 0.8, near1) * (0.4 + 0.9 * pick(13.0));
    }
    // Smaller than a pixel each, they are drawn as the grain they make together.
    col = mix(col, vec3(0.26, 0.225, 0.19), far * 0.85);
    gl_FragColor = vec4(stand(col, normalize(n + vec3(0.0, far * 1.6, 0.0)), n.y > 0.5 ? 1.0 : smoothstep(0.0, 0.7, vBox.y), own), 1.0);
  }
`;
/** What a built form is made of. Each is worked out from metres along the wall and up it, so nothing needs unwrapping. */
const K = { plain: 0, brick: 1, glazed: 2, ribbed: 3, concrete: 4, cab: 5, paint: 6, lattice: 7, leaf: 8 } as const;
type Kind = (typeof K)[keyof typeof K];
const SOLID_FRAG = /* glsl */ `
  ${SKY} ${CITY_SHADE} ${LIT}
  uniform vec4 uFrame;
  varying vec3 vTone; varying float vGlow, vBase; flat varying float vKind;
  float over(float v, float a, float b) { float w = fwidth(v) + 1e-4; return clamp((v - a) / w + 0.5, 0.0, 1.0) * clamp((b - v) / w + 0.5, 0.0, 1.0); }
  float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 n = normalize(vN), col = vTone, own = vec3(1.0, 0.66, 0.34) * vGlow * uNight; int kind = int(vKind + 0.5);
    vec2 rel = (vAt.xz - uFrame.xy) * 1000.0, rw = vec2(rel.y * uFrame.z - rel.x * uFrame.w, dot(rel, uFrame.zw));
    float up = (vAt.y - vBase) / float(TALL_KM); // metres above the ground it stands on
    float wall = abs(n.y) < 0.5 ? dot(rel, normalize(vec2(-n.z, n.x))) : 0.0; bool flatTop = n.y > 0.6;
    vec3 eye = normalize(vAt - uEye);
    vec3 glassy = mix(vec3(0.035, 0.05, 0.06), skyAt(normalize(reflect(eye, n) + vec3(0.0, 0.05, 0.0))) * 0.5, 0.18 + 0.6 * pow(1.0 - abs(dot(eye, n)), 3.0));
    if (kind == 1 || kind == 2) {
      if (flatTop) { col = vec3(0.40, 0.375, 0.345) * (0.9 + 0.2 * rnd(floor(rw / 9.0))) * (1.0 - 0.15 * over(fract(rw.y / 9.0) * 9.0, 0.0, 0.25)); }
      else {
        // Brick: courses close by, and the mottling they leave from further off.
        float course = over(fract(up / 0.3) * 0.3, 0.0, 0.05) * (1.0 - smoothstep(0.05, 0.2, fwidth(up)));
        col *= (0.86 + 0.28 * rnd(floor(vec2(wall / 2.2, up / 0.9)))) * (1.0 - 0.25 * course);
        if (kind == 1) {
          // A band of louvred windows to each storey, between brick piers.
          float storey = fract((up - 0.6) / 4.6) * 4.6, bay = fract(wall / 5.4) * 5.4;
          float hole = over(storey, 1.3, 3.5) * over(bay, 0.7, 4.7), slat = 0.65 + 0.35 * step(0.5, fract(storey / 0.44));
          slat = mix(slat, 0.82, smoothstep(0.1, 0.3, fwidth(storey)));
          col = mix(col, mix(vec3(0.10, 0.085, 0.07), glassy, 0.35) * slat, hole);
          col = mix(col, vec3(0.50, 0.44, 0.36), over(storey, 3.5, 3.85) * 0.8); // the pale lintel above each band
          own = vec3(1.0, 0.72, 0.42) * uNight * hole * slat * (rnd(floor(vec2(wall / 5.4, up / 4.6))) > 0.35 ? 0.5 : 0.06);
        } else {
          // Tall dark-framed glass between brick piers.
          float bay = fract(wall / 6.4) * 6.4, hole = over(up, 0.5, 5.4) * over(bay, 0.8, 5.6);
          float frame = max(over(fract((bay - 0.8) / 1.6) * 1.6, 0.0, 0.14), max(over(up, 2.6, 2.8), over(up, 4.2, 4.36)));
          col = mix(col, mix(glassy, vec3(0.04, 0.035, 0.03), frame), hole);
          own = vec3(1.0, 0.80, 0.54) * uNight * hole * (1.0 - frame) * (0.45 + 0.35 * rnd(floor(vec2(wall / 6.4, 3.0))));
        }
      }
    } else if (kind == 3) {
      float rib = fract(rw.y / 1.5) * 1.5; col *= 1.0 - 0.28 * over(rib, 0.0, 0.18) * (1.0 - smoothstep(0.4, 1.2, fwidth(rw.y)));
    } else if (kind == 4) {
      col *= 0.93 + 0.1 * rnd(floor(vec2(wall / 3.0, up / 3.0))); col *= 1.0 - 0.18 * over(fract(up / 3.0) * 3.0, 0.0, 0.12);
    } else if (kind == 5) {
      float frame = over(fract(wall / 1.7) * 1.7, 0.0, 0.16); col = mix(glassy, vec3(0.5), frame); own = vec3(1.0, 0.86, 0.62) * uNight * 0.38 * (1.0 - frame);
    } else if (kind == 6) {
      col += skyAt(normalize(reflect(eye, n) + vec3(0.0, 0.03, 0.0))) * (0.05 + 0.5 * pow(1.0 - abs(dot(eye, n)), 4.0)) * 0.5;
    } else if (kind == 8) {
      // Crowns: clumps of leaf, shaded as a mass rather than as facets.
      float clump = rnd(floor(vAt.xz * 520.0) + floor(up * 0.8)); col *= 0.62 + 0.45 * clump + 0.25 * max(n.y, 0.0); n = normalize(n + vec3(0.0, 0.75, 0.0));
    } else if (kind == 7) {
      // The city side's lattice roof: deep square coffers in brick ribs.
      vec2 cell = fract(rw / 6.0) * 6.0; float ribs = max(over(cell.x, 0.0, 1.0), over(cell.y, 0.0, 1.0)); col = mix(col * 0.42, col, ribs);
    }
    gl_FragColor = vec4(stand(col, n, flatTop ? 1.0 : 0.45 + 0.4 * smoothstep(0.0, 7.0, up), own), 1.0);
  }
`;
/** Letters: lit by the day like anything else, and by their own lamps at night. */
const SIGN_FRAG = /* glsl */ `
  ${SKY} ${CITY_SHADE} ${LIT}
  uniform sampler2D uSigns; varying vec2 vUv2;
  void main() {
    vec4 t = texture2D(uSigns, vUv2); if (t.a < 0.04) discard;
    vec3 c = t.rgb / max(t.a, 0.001);
    gl_FragColor = vec4(stand(min(c, vec3(1.0)) * 0.95, normalize(vN), 1.0, c * uNight * 1.25), t.a);
  }
`;

// ---- Built forms -----------------------------------------------------------------------------

/** Collects simple forms into one mesh: one draw for terminals, tower, aircraft, masts and trees together. */
function collector() {
  const pos: number[] = [], normal: number[] = [], tone: number[] = [], glow: number[] = [], base: number[] = [], kinds: number[] = [];
  const v = new Vector3(), n = new Vector3();
  return {
    add(geo: BufferGeometry, m: Matrix4, color: [number, number, number], ground: number, lit = 0, kind: Kind = K.plain) {
      const g = geo.index ? geo.toNonIndexed() : geo, p = g.getAttribute("position"), q = g.getAttribute("normal");
      for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(m); n.fromBufferAttribute(q, i).transformDirection(m);
        pos.push(v.x, v.y, v.z); normal.push(n.x, n.y, n.z); tone.push(...color); glow.push(Math.abs(n.y) < 0.5 ? lit : 0); base.push(ground); kinds.push(kind);
      }
      if (g !== geo) g.dispose();
    },
    geometry() {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
      g.setAttribute("aTone", new Float32BufferAttribute(tone, 3)); g.setAttribute("aGlow", new Float32BufferAttribute(glow, 1)); g.setAttribute("aBase", new Float32BufferAttribute(base, 1)); g.setAttribute("aKind", new Float32BufferAttribute(kinds, 1));
      return g;
    },
  };
}

type Rgb = [number, number, number];
const BRICK: Rgb = [0.33, 0.145, 0.10], SAND: Rgb = [0.60, 0.46, 0.33], METAL: Rgb = [0.56, 0.58, 0.60], PALE: Rgb = [0.62, 0.60, 0.555], BLUE: Rgb = [0.12, 0.23, 0.36], DARK: Rgb = [0.09, 0.09, 0.10], WHITE: Rgb = [0.82, 0.83, 0.84];

const centreOf = (pts: Pt[]) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

function forms(layout: Layout, f: Frame, bays: Bay[], groundY: (x: number, z: number) => number, small: boolean) {
  const out = collector(), rand = seeded(23), up = new Vector3(0, 1, 0), m = new Matrix4();
  const spin = (deg: number) => new Quaternion().setFromAxisAngle(up, deg);
  const alongRunway = Math.atan2(-f.uz, f.ux); // turn about y that lays +x along the runway, northward
  const box = new BoxGeometry(1, 1, 1);
  /** A prism on a real outline, between two heights in metres, its plan scaled about its middle. */
  const prism = (pts: Pt[], y0: number, y1: number, scale: number, color: Rgb, kind: Kind = K.plain) => {
    const [cx, cz] = centreOf(pts), ground = groundY(cx * M, cz * M);
    const geo = new ExtrudeGeometry(new Shape(pts.slice(0, -1).map(([x, z]) => new Vector2((x - cx) * scale, -(z - cz) * scale))), { depth: 1, bevelEnabled: false });
    m.compose(new Vector3(cx * M, ground + y0 * TALL, cz * M), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2), new Vector3(M, M, (y1 - y0) * TALL));
    out.add(geo, m, color, ground, 0, kind); geo.dispose();
    return { cx, cz, ground };
  };
  const block = (x: number, z: number, y0: number, y1: number, long: number, deep: number, turn: number, color: Rgb, ground: number, kind: Kind = K.plain, lit = 0) => {
    m.compose(new Vector3(x * M, ground + ((y0 + y1) / 2) * TALL, z * M), spin(turn), new Vector3(long * M, (y1 - y0) * TALL, deep * M));
    out.add(box, m, color, ground, lit, kind);
  };
  /** Metres east and south of a place given across and along the runway. */
  const place = (across: number, along: number): Pt => [f.cx * 1000 - f.uz * across + f.ux * along, f.cz * 1000 + f.ux * across + f.uz * along];
  const inFrame = inRunway(f);
  let sign: { across: number; along: number; roof: number; wall: number; ground: number } | null = null;

  for (const t of layout.terminals) {
    if (t.name.startsWith("Domestic")) { prism(t.pts, -4, 7, 1, SAND, K.glazed); prism(t.pts, 7, 8, 1.04, METAL, K.ribbed); prism(t.pts, 8, 11.6, 0.62, SAND, K.brick); prism(t.pts, 11.6, 12.4, 0.66, METAL, K.ribbed); continue; }
    // Toward the apron: a long glazed ground floor between brick piers, a blue metal roof edge, and louvred brick storeys stepping back above.
    const tall = t.name.startsWith("International");
    const { cx, cz, ground } = prism(t.pts, -4, 6, 1, BRICK, K.glazed);
    prism(t.pts, 6, 7.3, 1.03, BLUE, K.ribbed);
    if (!tall) { prism(t.pts, 7.3, 9.8, 0.8, BRICK, K.brick); continue; }
    prism(t.pts, 7.3, 14.4, 0.88, BRICK, K.brick); prism(t.pts, 14.4, 15.2, 0.9, PALE, K.concrete); prism(t.pts, 15.2, 19.6, 0.5, BRICK, K.brick); prism(t.pts, 19.6, 20.3, 0.53, PALE, K.concrete);
    const own = t.pts.map(inFrame), [ca, cl] = inFrame([cx, cz]), face = Math.max(...own.filter(([, l]) => Math.abs(l - cl) < 60).map(([q]) => q));
    sign = { across: ca + (face - ca) * 0.88, along: cl, roof: 15.4, wall: 8.2, ground };
    // The long lattice roof that slopes down to the forecourt on the city side.
    const slope = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.34), [x, z] = place(ca - 78, cl);
    m.compose(new Vector3(x * M, ground + 9 * TALL, z * M), spin(alongRunway).multiply(slope), new Vector3(158 * M, 1.4 * TALL, 46 * M));
    out.add(box, m, [0.36, 0.17, 0.10], ground, 0, K.lattice);
    // Water tanks and plant, as on every roof here.
    for (let i = 0; i < 9; i += 1) { const [px, pz] = place(ca + (rand() - 0.5) * 34, cl - 60 + rand() * 24 + (i % 2) * 96); block(px, pz, 15.2, 16.6 + rand() * 1.2, 3 + rand() * 4, 2.4 + rand() * 2, alongRunway, i % 3 ? METAL : DARK, ground); }
  }
  if (sign) {
    // What carries the letters: a rail and posts on the roof, and the plain brick they stand on below.
    const { across, along, roof, wall, ground } = sign;
    for (let k = -5; k <= 5; k += 1) { const [x, z] = place(across - 1.6, along + k * 6); block(x, z, roof - 0.4, roof + 2.6, 0.3, 0.3, alongRunway, DARK, ground); }
    const [x, z] = place(across - 1.6, along); block(x, z, roof + 0.3, roof + 0.5, 64, 0.25, alongRunway, DARK, ground);
    const [x2, z2] = place(across - 0.3, along); block(x2, z2, wall - 0.9, wall + 6.2, 46, 1.6, alongRunway, [0.29, 0.12, 0.08], ground, K.concrete);
  }

  // The tower: a pale concrete shaft, flaring to its gallery, a glass cab, a flat cap and its mast.
  {
    const [x, z] = layout.tower, ground = groundY(x * M, z * M);
    const ring = (r0: number, r1: number, y0: number, y1: number, color: Rgb, kind: Kind = K.concrete) => {
      const geo = new CylinderGeometry(r1, r0, 1, 8); m.compose(new Vector3(x * M, ground + ((y0 + y1) / 2) * TALL, z * M), spin(alongRunway + Math.PI / 8), new Vector3(M, (y1 - y0) * TALL, M)); out.add(geo, m, color, ground, 0, kind); geo.dispose();
    };
    ring(4.4, 3.9, -3, 25, PALE); ring(3.9, 7.6, 25, 28.4, PALE); ring(7.6, 7.6, 28.4, 29.4, [0.50, 0.48, 0.45]);
    ring(5.4, 6.6, 29.4, 33.6, DARK, K.cab); ring(7.3, 6.8, 33.6, 34.8, PALE); ring(0.25, 0.12, 34.8, 43, [0.6, 0.2, 0.12], K.plain);
  }

  // Floodlight masts along the apron, clear of the sign, and a few white apron buses.
  const apronY = (p: Pt) => groundY(p[0] * M, p[1] * M);
  for (const along of [40, 140, 470, 590]) {
    const p = place(-268, along), y = apronY(p);
    block(p[0], p[1], 0, 24, 0.5, 0.5, alongRunway, METAL, y); block(p[0], p[1], 23.2, 24.6, 4.6, 0.7, alongRunway, [0.72, 0.72, 0.7], y, K.plain, 2.4);
  }
  for (const [across, along, turn] of [[-272, 236, 0.1], [-266, 372, -0.2], [-258, 388, -0.15], [-270, 118, 1.5]]) {
    const p = place(across, along), y = apronY(p), t = alongRunway + turn;
    block(p[0], p[1], 0.45, 1.5, 12, 2.6, t, WHITE, y, K.paint); block(p[0], p[1], 1.5, 2.5, 11.8, 2.62, t, DARK, y, K.paint); block(p[0], p[1], 2.5, 3, 12, 2.6, t, WHITE, y, K.paint); block(p[0], p[1], 0, 0.5, 9.5, 2.3, t, DARK, y);
  }
  // The wall round the airfield.
  layout.fence.forEach((a, i) => {
    const b = layout.fence[(i + 1) % layout.fence.length], long = Math.hypot(b[0] - a[0], b[1] - a[1]), parts = Math.max(1, Math.ceil(long / 60)), turn = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    for (let k = 0; k < parts; k += 1) { const u = (k + 0.5) / parts, x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u; block(x, z, -1.5, 2.4, long / parts + 0.3, 0.35, turn, [0.47, 0.44, 0.39], groundY(x * M, z * M)); }
  });

  // Aircraft on the stands that are mapped: a spot is the blind end of a lead-in line on an apron.
  const all = layout.taxiways.map((t) => t.pts), ends = [...all, ...layout.stands].flatMap((p) => [p[0], p[p.length - 1]]);
  const spots: Array<{ at: Pt; turn: number }> = [];
  for (const pts of [...all, ...layout.stands]) for (const [tip, next] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
    if (ends.filter((e) => Math.hypot(e[0] - tip[0], e[1] - tip[1]) < 6).length > 1 || !layout.aprons.some((a) => within(tip, a))) continue;
    const [across, along] = inFrame(tip); if (Math.hypot(across + TAXI[TAXI.length - 1][0], along - TAXI[TAXI.length - 1][1]) < 50) continue; // kept free for the aircraft that comes home
    if (all.some((o) => o !== pts && o.some((q) => Math.hypot(q[0] - tip[0], q[1] - tip[1]) < 9)) || spots.some((s) => Math.hypot(s.at[0] - tip[0], s.at[1] - tip[1]) < 34)) continue;
    spots.push({ at: tip, turn: Math.atan2(-(tip[1] - next[1]), tip[0] - next[0]) });
  }
  // Plain white aircraft with a plain coloured fin: no airline is meant. Jets on the main apron, high-winged propeller types by the domestic terminal.
  const tails: Rgb[] = [[0.30, 0.07, 0.07], [0.05, 0.13, 0.28], [0.34, 0.22, 0.07], [0.06, 0.20, 0.19], [0.16, 0.18, 0.21]];
  // One turned body from nose to tail cone, nose at x = 0, 1 unit round and 37 long.
  const hull = new LatheGeometry([[0, 0], [0.34, 0.35], [0.68, 1.3], [0.9, 2.7], [1, 4.6], [1, 26], [0.9, 29.5], [0.62, 33], [0.24, 36.4], [0, 37]].map(([q, y]) => new Vector2(q, y)), 18).rotateZ(Math.PI / 2);
  const pod = new CylinderGeometry(1, 0.82, 1, 14).rotateZ(-Math.PI / 2), disc = new CylinderGeometry(1, 1, 0.12, 18).rotateZ(Math.PI / 2);
  /** A thin plate on both sides of the body, from [x, span] corners root to tip. */
  const plate = (corners: number[][], thick: number) => {
    const g = new BufferGeometry(), tri: number[] = [];
    for (const k of [1, -1]) for (const y of [thick, -thick]) { const p = corners.map(([x, z]) => [x, y, z * k]), order = k * y > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; for (const i of order) tri.push(...p[i]); }
    g.setAttribute("position", new Float32BufferAttribute(tri, 3)); g.computeVertexNormals(); return g;
  };
  const swept = plate([[3.2, 0], [-2.8, 0], [-5.8, 17], [-4.2, 17]], 0.14), straight = plate([[1.4, 0], [-1.4, 0], [-0.9, 15], [0.6, 15]], 0.14);
  const fin = plate([[3.2, 0], [-2.2, 0], [-4.4, 6.6], [-2.2, 6.6]], 0.16).rotateX(-Math.PI / 2);
  const upright = new BufferGeometry(); upright.setAttribute("position", new Float32BufferAttribute(Array.from(fin.getAttribute("position").array).slice(0, 36), 3)); upright.computeVertexNormals();
  spots.forEach(({ at, turn }, i) => {
    if (rand() < 0.12) return; // not every stand is taken
    const jet = inFrame(at)[1] < 640, size = (jet ? (rand() < 0.3 ? 1.18 : 1) : 0.72) * M, ground = groundY(at[0] * M, at[1] * M), q = spin(turn), body = 1.98;
    const part = (geo: BufferGeometry, x: number, y: number, z: number, k: Rgb, color: Rgb, kind: Kind = K.paint) => {
      m.compose(new Vector3(x, y, z).multiplyScalar(size).applyQuaternion(q).add(new Vector3(at[0] * M, ground, at[1] * M)), q, new Vector3(...k).multiplyScalar(size)); out.add(geo, m, color, ground, 0, kind);
    };
    const y = jet ? 3.7 : 3;
    part(hull, 0, y, 0, [1, body, body], WHITE);
    part(box, -16.5, y + 0.55, 0, [23, 0.34, body * 2 * 0.965], DARK); // the line of windows
    part(box, -2.5, y + 0.95, 0, [0.9, 0.5, 2.5], DARK); // the flight deck
    part(upright, -31.2, y + 1.3, 0, [1, 1, 1], tails[i % tails.length]);
    if (jet) {
      part(swept, -14.5, y - 0.9, 0, [1, 1, 1], [0.62, 0.64, 0.67]); part(swept, -32.6, y + 0.7, 0, [0.5, 1, 0.37], [0.62, 0.64, 0.67]);
      for (const z of [5.8, -5.8]) { part(pod, -14, y - 1.9, z, [4.4, 1.15, 1.15], WHITE); part(disc, -11.8, y - 1.9, z, [1, 0.98, 0.98], DARK, K.plain); }
    } else {
      part(straight, -14.5, y + body, 0, [1.3, 1, 1.25], [0.66, 0.68, 0.70]); part(straight, -34, y + 7.6, 0, [0.9, 1, 0.36], [0.66, 0.68, 0.70]);
      for (const z of [5.4, -5.4]) { part(pod, -13.5, y + body - 0.5, z, [5.6, 0.8, 0.8], WHITE); part(disc, -10.6, y + body - 0.5, z, [0.6, 2.4, 2.4], [0.16, 0.16, 0.17], K.plain); }
    }
    for (const [x, z] of [[-4.5, 0], [-17, 2.6], [-17, -2.6]]) part(box, x, (y - 1.4) / 2, z, [0.9, y - 1.4, 0.5], DARK, K.plain);
  });
  for (const g of [hull, pod, disc, swept, straight, fin, upright]) g.dispose();

  // Trees where woodland is mapped, and along nothing else.
  const leaf = new IcosahedronGeometry(1, 0), woods = layout.woods.map((p) => ({ p, x0: Math.min(...p.map((q) => q[0])), x1: Math.max(...p.map((q) => q[0])), z0: Math.min(...p.map((q) => q[1])), z1: Math.max(...p.map((q) => q[1])) }));
  for (const { p, x0, x1, z0, z1 } of woods) {
    const tries = Math.min(small ? 900 : 4200, ((x1 - x0) * (z1 - z0)) / (small ? 900 : 170));
    for (let i = 0; i < tries; i += 1) {
      const q = [x0 + rand() * (x1 - x0), z0 + rand() * (z1 - z0)];
      const dx = q[0] * M - f.cx, dz = q[1] * M - f.cz;
      if (Math.abs(-dx * f.uz + dz * f.ux) > 1.15 || !within(q, p)) continue;
      const r = 5 + rand() * 6, g = groundY(q[0] * M, q[1] * M), k = rand();
      m.compose(new Vector3(q[0] * M, g + r * 0.8 * TALL, q[1] * M), spin(rand() * 3), new Vector3(r * M, r * (0.85 + rand() * 0.45) * TALL, r * M));
      out.add(leaf, m, [0.055 + k * 0.045, 0.08 + k * 0.04, 0.04 + k * 0.015], g, 0, K.leaf);
    }
  }
  // Cars in some of the marked bays, in the colours cars here mostly are.
  const cabin = new BoxGeometry(1, 1, 1), top = cabin.getAttribute("position");
  for (let i = 0; i < top.count; i += 1) if (top.getY(i) > 0) top.setXYZ(i, top.getX(i) * 0.62, 0.5, top.getZ(i) * 0.8);
  const coats: Rgb[] = [WHITE, WHITE, [0.50, 0.52, 0.54], [0.15, 0.155, 0.165], [0.30, 0.31, 0.33], [0.32, 0.035, 0.03], [0.035, 0.09, 0.22], [0.62, 0.60, 0.555]];
  for (const b of bays) {
    if (rand() > (small ? 0.2 : 0.46)) continue;
    const ground = groundY(b.x * M, b.z * M), q = spin(Math.atan2(-b.uz, b.ux) + (rand() - 0.5) * 0.07 + (rand() < 0.25 ? Math.PI : 0)), long = 3.7 + rand() * 0.8, slip = (rand() - 0.5) * 0.4, coat = coats[Math.floor(rand() * coats.length)];
    const part = (geo: BufferGeometry, y0: number, y1: number, l: number, w: number, color: Rgb, kind: Kind) => { m.compose(new Vector3(slip, (y0 + y1) / 2, 0).multiplyScalar(M).applyQuaternion(q).add(new Vector3(b.x * M, ground, b.z * M)), q, new Vector3(l, y1 - y0, w).multiplyScalar(M)); out.add(geo, m, color, ground, 0, kind); };
    part(box, 0, 0.36, long - 0.7, 1.5, DARK, K.plain); part(box, 0.3, 0.92, long, 1.7, coat, K.paint); part(cabin, 0.9, 1.5, long * 0.6, 1.56, [0.05, 0.06, 0.07], K.paint); part(box, 1.47, 1.53, long * 0.36, 1.22, coat, K.paint);
  }
  leaf.dispose(); box.dispose(); cabin.dispose();
  return { geometry: out.geometry(), sign };
}

// ---- Lights on the ground --------------------------------------------------------------------

function groundLights(layout: Layout, f: Frame, groundY: (x: number, z: number) => number, scale: { value: number }) {
  const pos: number[] = [], color: number[] = [], order: number[] = [], size: number[] = [];
  const L = f.len * 1000, W = layout.runway.width;
  const put = (across: number, along: number, rgb: [number, number, number], px = 1) => {
    const x = f.cx + (-f.uz * across + f.ux * along) * M, z = f.cz + (f.ux * across + f.uz * along) * M;
    pos.push(x, groundY(x, z) + 0.0006, z); color.push(...rgb); order.push(along / L + 0.5); size.push(px);
  };
  for (let a = -L / 2; a <= L / 2 + 1; a += 60) for (const s of [-1, 1]) put(s * (W / 2 + 2), a, Math.abs(a) > L / 2 - 600 ? [1, 0.82, 0.42] : [1, 0.95, 0.84]);
  for (const e of [-1, 1]) {
    for (let k = -5; k <= 5; k += 1) put(k * 4.4, e * (L / 2 + 3), [0.25, 1, 0.5], 1.1);
    for (let d = 60; d <= 420; d += 60) for (let k = -2; k <= 2; k += 1) put(k * 3, e * (L / 2 + d), [1, 0.95, 0.86], 0.8);
    for (let k = 0; k < 4; k += 1) put(-(W / 2 + 18 + k * 9), e * (L / 2 - 400), k < 2 ? [1, 1, 1] : [1, 0.2, 0.14], 1.2);
  }
  for (const t of layout.taxiways) if (t.ref) t.pts.forEach((p, i) => {
    const q = t.pts[i + 1]; if (!q) return;
    const n = Math.max(1, Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / 45)), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    for (let k = 0; k < n; k += 1) for (const s of [-1, 1]) {
      const mx = p[0] + ((q[0] - p[0]) * k) / n - (s * 12.5 * (q[1] - p[1])) / l, mz = p[1] + ((q[1] - p[1]) * k) / n + (s * 12.5 * (q[0] - p[0])) / l;
      const dx = mx - f.cx * 1000, dz = mz - f.cz * 1000;
      if (Math.abs(-dx * f.uz + dz * f.ux) > W / 2 + 6) put(-dx * f.uz + dz * f.ux, dx * f.ux + dz * f.uz, [0.25, 0.5, 1], 0.7);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("aColor", new Float32BufferAttribute(color, 3)); g.setAttribute("aOrder", new Float32BufferAttribute(order, 1)); g.setAttribute("aPx", new Float32BufferAttribute(size, 1));
  return (standing: string, light: Light, sweep: { value: number }, lit: { value: number }, low: { value: number }) => {
    const points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...light, uScale: scale, uSweep: sweep, uLit: lit, uLow: low },
      vertexShader: `${standing} attribute vec3 aColor; attribute float aOrder, aPx; uniform float uScale, uSweep, uLit, uNight; varying vec3 vC; varying float vA;
        void main() { float k = standing(length(position.xz)); vec4 mv = modelViewMatrix * vec4(position.x, position.y * k, position.z, 1.0); mv.xyz *= 0.985; // drawn a touch nearer, so the ground does not cut the glow in half
          float front = exp(-pow((aOrder - uSweep) * 9.0, 2.0)), on = smoothstep(aOrder - 0.02, aOrder + 0.05, uSweep);
          vC = aColor; vA = (on * mix(0.32, 0.8, uNight) + front * 0.9) * uLit * k;
          gl_PointSize = clamp(0.0065 * aPx * (1.0 + 1.1 * front) * uScale / -mv.z, 1.6 * aPx, 26.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: "varying vec3 vC; varying float vA; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float core = smoothstep(0.42, 0.18, r), halo = pow(max(0.0, 1.0 - r), 2.4); gl_FragColor = vec4(mix(vC, vec3(1.0), core * 0.6), (core + halo * 0.5) * vA); if (gl_FragColor.a < 0.01) discard; }",
    }));
    points.frustumCulled = false; points.renderOrder = 3;
    return points;
  };
}

// ---- Together --------------------------------------------------------------------------------

export function createAirport(o: { layout: Layout; light: Light; standing: string; groundY: (x: number, z: number) => number; low: { value: number }; eye: { value: Vector3 }; range: { value: number }; pointScale: { value: number }; small: boolean }) {
  const f = frameOf(o.layout), rand = seeded(91), airside = outsideFence(o.layout);
  const { boxes, bays, paving } = groundsOf(o.layout, f, HALF), count = o.small ? Math.min(boxes.length, 5200) : boxes.length;
  const spot: number[] = [], size: number[] = [];
  const put = (x: number, z: number, y: number, turn: number, w: number, d: number, h: number, seed: number) => { spot.push(x, y, z, turn); size.push(w, d, h, seed); };
  for (let i = 0; i < count; i += 1) {
    const { w, d, turn, levels } = boxes[i], x = boxes[i].x * M, z = boxes[i].z * M;
    // Storeys where they are mapped; otherwise what is usual here for a plot of that size.
    const ops = airside(x, z) === 0, seed = rand(), plain = w * d > 900 ? 2 : w * d < 45 ? 1 + Math.floor(seed * 2) : 2 + Math.floor(seed * seed * 4.4);
    const tall = (levels === 255 ? 11 : ops ? 4.2 + Math.min(2, levels || (w * d > 500 ? 2 : 1)) * 2.4 : (levels || plain) * 3.1) * TALL, ground = o.groundY(x, z);
    put(x, z, ground - 0.02, turn, w * M, d * M, tall + 0.02, ops ? (levels === 255 || w * d > 1300 ? 4 : 2) + seed : seed);
    // A stair head on many of the flat roofs.
    if (!o.small && !ops && levels !== 255 && w * d < 420 && w * d > 70 && rand() < 0.5) put(x + (rand() - 0.5) * w * 0.4 * M, z + (rand() - 0.5) * d * 0.3 * M, ground + tall, turn, w * 0.3 * M, d * 0.34 * M, 2.6 * TALL, rand());
  }
  // Largest first, so that from far off, where a house is less than a pixel, the smallest can be left out (see prepare).
  const order = Array.from({ length: spot.length / 4 }, (_, i) => i).sort((a, b) => size[b * 4] * size[b * 4 + 1] - size[a * 4] * size[a * 4 + 1]);
  const sorted = (list: number[]) => Float32Array.from(order.flatMap((i) => list.slice(i * 4, i * 4 + 4)));
  const unit = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  unit.setIndex(Array.from(unit.index!.array).filter((_, i) => Math.floor(i / 6) !== 3)); // no undersides
  const geo = new InstancedBufferGeometry();
  geo.index = unit.index; geo.setAttribute("position", unit.getAttribute("position")); geo.setAttribute("normal", unit.getAttribute("normal"));
  geo.setAttribute("aSpot", new InstancedBufferAttribute(sorted(spot), 4)); geo.setAttribute("aSize", new InstancedBufferAttribute(sorted(size), 4));
  geo.instanceCount = order.length;

  const px = o.small ? 1024 : 2048;
  const shade = new WebGLRenderTarget(px, px, { depthTexture: new DepthTexture(px, px), minFilter: NearestFilter, magFilter: NearestFilter });
  const cityView = new Matrix4();
  const shared = { ...o.light, uEye: o.eye, uRange: o.range, uLow: o.low, uCityDepth: { value: shade.depthTexture }, uCityView: { value: cityView }, uCityOn: { value: 1 }, uFrame: { value: new Vector4(f.cx, f.cz, f.ux, f.uz) } };
  const blockVert = BLOCK_VERT(o.standing);
  const solidVert = `${o.standing} ${STAND_VERT} attribute vec3 aTone; attribute float aGlow, aBase, aKind; varying vec3 vTone; varying float vGlow, vBase; flat varying float vKind; void main() { vTone = aTone; vGlow = aGlow; vBase = aBase; vKind = aKind; place(position, normal, aBase); }`;
  const blocks = new Mesh(geo, new ShaderMaterial({ vertexShader: blockVert, fragmentShader: BLOCK_FRAG, uniforms: shared }));
  const built = forms(o.layout, f, bays, o.groundY, o.small);
  const solids = new Mesh(built.geometry, new ShaderMaterial({ vertexShader: solidVert, fragmentShader: SOLID_FRAG, uniforms: shared, defines: { TALL_KM: TALL.toFixed(6) }, side: DoubleSide }));
  const sweep = { value: -0.2 }, lit = { value: 0 };
  const lamps = groundLights(o.layout, f, o.groundY, o.pointScale)(o.standing, o.light, sweep, lit, o.low);
  const group = new Group();
  // Where each building stands is worked out on the GPU, so the space they take is given here.
  for (const m of [blocks, solids]) { m.geometry.boundingSphere = new Sphere(new Vector3(f.cx, o.groundY(f.cx, f.cz), f.cz), f.len / 2 + CITY_KM + 0.3); group.add(m); }
  group.add(lamps);
  let signAt: Vector3 | null = null;
  if (built.sign) {
    const { across, along, roof, wall, ground } = built.sign, lines: BufferGeometry[] = [];
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-f.uz, f.ux)), m = new Matrix4();
    const at = (a: number, y: number) => new Vector3(f.cx + (-f.uz * a + f.ux * along) * M, ground + y * TALL, f.cz + (f.ux * a + f.uz * along) * M);
    // The part of the picture each line uses, how wide it stands, and where.
    const line = (v0: number, v1: number, wide: number, a: number, y: number) => {
      const g = new PlaneGeometry(1, 1), tall = (wide * 384 * (v1 - v0)) / 2048, uv = g.getAttribute("uv");
      for (let i = 0; i < 4; i += 1) uv.setY(i, uv.getY(i) > 0.5 ? 1 - v0 : 1 - v1);
      m.compose(at(a, y).add(new Vector3(0, (tall * M) / 2, 0)), turn, new Vector3(wide * M, tall * M, M)); g.applyMatrix4(m); lines.push(g);
    };
    line(0, 0.34, 64, across - 1.2, roof + 0.2); line(0.34, 0.67, 43, across + 0.75, wall + 2.6); line(0.67, 1, 43, across + 0.75, wall - 0.5);
    const letters = new ShaderMaterial({
      vertexShader: `${o.standing} ${STAND_VERT} varying vec2 vUv2; void main() { vUv2 = uv; place(position, normal, ${ground.toFixed(6)}); }`,
      fragmentShader: SIGN_FRAG, uniforms: { ...shared, uSigns: { value: signMap() } }, transparent: true, side: DoubleSide,
    });
    for (const g of lines) { const mesh = new Mesh(g, letters); mesh.frustumCulled = false; mesh.renderOrder = 2; group.add(mesh); }
    signAt = at(across, roof + 2);
  }

  // The same two forms again, seen from the light, for their shadows.
  const upright = { uLow: { value: 0 } }, depthFrag = "void main() { gl_FragColor = vec4(1.0); }";
  const shadeScene = new Scene(), from = new OrthographicCamera(-2.75, 2.75, 2.75, -2.75, 0.1, 14);
  const depthMats = [new ShaderMaterial({ vertexShader: blockVert, fragmentShader: depthFrag, uniforms: upright }), new ShaderMaterial({ vertexShader: solidVert, fragmentShader: depthFrag, uniforms: upright })];
  [geo, solids.geometry].forEach((g, i) => { const m = new Mesh(g, depthMats[i]); m.frustumCulled = false; shadeScene.add(m); });
  const middle = new Vector3(f.cx, 0, f.cz), was = new Vector3(), key = new Vector3(), pictures = paint(o.layout, f, o.small);

  return {
    group, frame: f, sweep, lit, signAt,
    ground: { uField: { value: pictures[0] }, uCore: { value: pictures[1] }, uCoreBox: { value: new Vector4(...CORE.map((q) => q * M)) }, uLots: { value: pictures[2] }, uLotsBox: { value: new Vector4(...LOTS.map((q) => q * M)) }, uPave: { value: paving }, uTurf: { value: turfMap() }, uNums: { value: numberMap() }, uFrame: { value: new Vector4(f.cx, f.cz, f.ux, f.uz) }, uHalf: { value: HALF }, uRunway: { value: new Vector2(o.layout.runway.width * M * 0.5, f.len / 2) }, uSweep: sweep, uLit: lit, uCityDepth: shared.uCityDepth, uCityView: shared.uCityView, uCityOn: shared.uCityOn },
    /** Retakes the shadows when the light has moved and there is still height to cast them. */
    prepare(renderer: WebGLRenderer) {
      const off = o.eye.value.distanceTo(middle), part = 1 - Math.min(1, Math.max(0, (off - 7) / 10)) ** 0.7;
      // Past the last of them the town's own roofs and lights, drawn on the land, have taken over (land.ts: built).
      geo.instanceCount = Math.round(order.length * part); blocks.visible = solids.visible = part > 0;
      const up = o.low.value < 0.3;
      shared.uCityOn.value = up ? 1 : 0;
      key.copy(o.light.uKey.value);
      if (!up || key.distanceToSquared(was) < 2e-5) return;
      was.copy(key);
      from.position.set(f.cx, 0, f.cz).addScaledVector(key, 7); from.lookAt(f.cx, 0, f.cz); from.updateMatrixWorld(); from.updateProjectionMatrix();
      cityView.multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse);
      geo.instanceCount = order.length;
      renderer.setRenderTarget(shade); renderer.clear(); renderer.render(shadeScene, from); renderer.setRenderTarget(null);
    },
    dispose() { shade.depthTexture?.dispose(); shade.dispose(); unit.dispose(); for (const m of depthMats) m.dispose(); },
  };
}
