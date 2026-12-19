/**
 * Tribhuvan International as it lies: runway 02/20, taxiways, aprons, terminals, tower, and the city at its fence.
 * Literal (OpenStreetMap): where every one of these is, its outline and its direction.
 * Illustrative: building heights where none is mapped, roof and wall colours, the shape of the terminal roofs
 * (after photographs), runway markings, parked aircraft and trees. The page says so.
 */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DepthTexture, ExtrudeGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, OctahedronGeometry, OrthographicCamera, Points, Quaternion, Scene, ShaderMaterial, Shape, SRGBColorSpace,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from "three";
import { seeded } from "../kit";
import { SKY, type Light } from "./air";

type Pt = number[]; // metres east and south of the centre
export interface Layout {
  runway: { ends: Pt[]; width: number }; fence: Pt[]; taxiways: Array<{ ref: string; pts: Pt[] }>; aprons: Pt[][]; stands: Pt[][];
  terminals: Array<{ name: string; pts: Pt[] }>; tower: Pt; roads: Array<{ w: number; pts: Pt[] }>; woods: Pt[][]; golf: Pt[][]; rivers: Pt[][]; buildings: string;
}

const M = 0.001; // metres to world units
/** Buildings stand half as tall again as they are: less than the land's stretch, or the city would look like towers. */
const TALL = 1.5 * M;
/** Half the painted ground around the runway, in km: across it and along it. */
const HALF = new Vector2(0.95, 1.9);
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

let paintCache: { layout: Layout; small: boolean; map: CanvasTexture } | null = null;
/** Everything flat, as one picture laid over the land: it follows the ground by itself and costs one texture read. */
function paint(layout: Layout, f: Frame, small: boolean): CanvasTexture {
  if (paintCache?.layout === layout && paintCache.small === small) return paintCache.map;
  const h = small ? 1920 : 3840, s = h / (2 * HALF.y * 1000), w = Math.round(2 * HALF.x * 1000 * s); // s: pixels per metre
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext("2d")!;
  const rand = seeded(5);
  // From metres east and south to the picture: north end of the runway up.
  const at = ([x, z]: Pt): [number, number] => { const dx = x - f.cx * 1000, dz = z - f.cz * 1000; return [w / 2 + (-dx * f.uz + dz * f.ux) * s, h / 2 - (dx * f.ux + dz * f.uz) * s]; };
  const trace = (pts: Pt[], close = false) => { c.beginPath(); pts.forEach((p, i) => { const [x, y] = at(p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); if (close) c.closePath(); };
  const fill = (pts: Pt[], color: string) => { trace(pts, true); c.fillStyle = color; c.fill(); };
  const line = (pts: Pt[], width: number, color: string, dash: number[] = []) => { trace(pts); c.setLineDash(dash.map((d) => d * s)); c.lineWidth = Math.max(width * s, 0.6); c.strokeStyle = color; c.lineJoin = "round"; c.lineCap = dash.length ? "butt" : "round"; c.stroke(); c.setLineDash([]); };

  for (const p of layout.woods) fill(p, "rgb(50 62 38)");
  for (const p of layout.golf) fill(p, "rgb(100 108 66)");
  for (const p of layout.rivers) { line(p, 34, "rgb(128 116 90)"); line(p, 15, "rgb(74 84 80)"); }
  for (const r of layout.roads) if (r.w < 9) line(r.pts, r.w + 1, "rgb(126 119 108)");
  for (const r of layout.roads) if (r.w >= 9) { line(r.pts, r.w + 5, "rgb(150 142 128)"); line(r.pts, r.w, "rgb(86 85 84)"); if (r.w >= 16) line(r.pts, 1.4, "rgb(196 190 176)"); }

  // Inside the fence: winter grass, worn in patches.
  c.save();
  trace(layout.fence, true); c.fillStyle = "rgb(122 118 86)"; c.fill(); c.clip();
  for (let i = 0; i < 2600; i += 1) {
    const r = (6 + rand() * 42) * s, x = rand() * w, y = rand() * h, g = c.createRadialGradient(x, y, 0, x, y, r), tone = rand();
    const rgb = tone < 0.46 ? "100 104 70" : tone < 0.82 ? "142 132 98" : "166 140 100";
    g.addColorStop(0, `rgb(${rgb} / 0.5)`); g.addColorStop(1, `rgb(${rgb} / 0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (const r of layout.roads) line(r.pts, r.w + 1, "rgb(112 110 104)");
  c.restore();
  line([...layout.fence, layout.fence[0]], 3, "rgb(178 168 146)");

  // Aprons: pale concrete in slabs.
  for (const p of layout.aprons) {
    fill(p, "rgb(186 182 170)");
    c.save(); trace(p, true); c.clip();
    c.strokeStyle = "rgb(150 146 136 / 0.6)"; c.lineWidth = Math.max(0.5, 0.5 * s);
    for (let x = 0; x < w; x += 7.5 * s) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 0; y < h; y += 7.5 * s) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    for (let i = 0; i < 900; i += 1) { c.fillStyle = `rgb(${rand() < 0.5 ? "110 106 98" : "206 202 192"} / ${0.05 + rand() * 0.1})`; c.fillRect(Math.floor(rand() * w / (7.5 * s)) * 7.5 * s, Math.floor(rand() * h / (7.5 * s)) * 7.5 * s, 7.5 * s, 7.5 * s * (1 + Math.floor(rand() * 3))); }
    c.restore();
  }
  // Taxiways: asphalt with shoulders, then one yellow line down the middle of every way an aircraft takes.
  const ways = layout.taxiways.filter((t) => t.ref);
  for (const t of ways) line(t.pts, 34, "rgb(136 130 110)");
  for (const t of ways) line(t.pts, 23, "rgb(104 104 102)");
  for (const t of [...layout.taxiways.map((x) => x.pts), ...layout.stands]) line(t, 0.9, "rgb(222 178 44)");

  // The runway and its markings, in its own straight frame.
  const L = f.len * 1000, W = layout.runway.width;
  c.save();
  c.translate(w / 2, h / 2); c.scale(s, s);
  const rect = (x: number, y: number, a: number, b: number, color: string) => { c.fillStyle = color; c.fillRect(x - a / 2, y - b / 2, a, b); };
  rect(0, 0, W + 15, L + 120, "rgb(112 108 98)");
  rect(0, 0, W, L, "rgb(56 58 62)");
  for (let y = -L / 2; y < L / 2; y += 24) rect((rand() - 0.5) * 4, y, W * 0.96, 24, `rgb(${rand() < 0.5 ? "40 42 46" : "78 79 82"} / ${rand() * 0.16})`);
  for (const e of [-1, 1]) for (let i = 0; i < 70; i += 1) rect((rand() < 0.5 ? -1 : 1) * (4 + rand() * 3.5), e * (L / 2 - 260 - rand() * 480), 1 + rand(), 60 + rand() * 120, "rgb(22 23 26 / 0.16)");
  const white = "rgb(238 238 232)";
  for (const x of [-1, 1]) rect(x * (W / 2 - 1), 0, 1.5, L, white);
  for (let y = -L / 2 + 130; y < L / 2 - 130; y += 50) rect(0, y + 15, 1.6, 30, white);
  for (const e of [-1, 1]) {
    const end = (d: number) => e * (L / 2 - d);
    for (let k = 0; k < 6; k += 1) for (const x of [-1, 1]) rect(x * (3 + k * 3.3), end(21), 1.9, 30, white);
    for (const x of [-1, 1]) { rect(x * 10, end(430), 8, 55, white); for (const d of [160, 310, 610, 760]) for (let k = 0; k < (d === 160 ? 3 : d === 310 ? 2 : 1); k += 1) rect(x * (9 + k * 3.4), end(d), 2, 22.5, white); }
    c.save(); c.translate(0, end(62)); if (e < 0) c.rotate(Math.PI);
    c.fillStyle = white; c.font = "700 26px 'Plus Jakarta Sans', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(e > 0 ? "02" : "20", 0, 0); c.restore();
  }
  c.restore();

  const map = new CanvasTexture(canvas);
  Object.assign(map, { colorSpace: SRGBColorSpace, premultiplyAlpha: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, anisotropy: small ? 4 : 12 });
  paintCache?.map.dispose();
  paintCache = { layout, small, map };
  return map;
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
const SOLID_FRAG = /* glsl */ `
  ${SKY} ${CITY_SHADE} ${LIT}
  varying vec3 vTone; varying float vGlow;
  void main() { gl_FragColor = vec4(stand(vTone, normalize(vN), 0.8, vec3(1.0, 0.66, 0.34) * vGlow * uNight), 1.0); }
`;

// ---- Built forms -----------------------------------------------------------------------------

/** Collects simple forms into one mesh: one draw for terminals, tower, aircraft, masts and trees together. */
function collector() {
  const pos: number[] = [], normal: number[] = [], tone: number[] = [], glow: number[] = [], base: number[] = [];
  const v = new Vector3(), n = new Vector3();
  return {
    add(geo: BufferGeometry, m: Matrix4, color: [number, number, number], ground: number, lit = 0) {
      const g = geo.index ? geo.toNonIndexed() : geo, p = g.getAttribute("position"), q = g.getAttribute("normal");
      for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(m); n.fromBufferAttribute(q, i).transformDirection(m);
        pos.push(v.x, v.y, v.z); normal.push(n.x, n.y, n.z); tone.push(...color); glow.push(Math.abs(n.y) < 0.5 ? lit : 0); base.push(ground);
      }
      if (g !== geo) g.dispose();
    },
    geometry() {
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new Float32BufferAttribute(normal, 3));
      g.setAttribute("aTone", new Float32BufferAttribute(tone, 3)); g.setAttribute("aGlow", new Float32BufferAttribute(glow, 1)); g.setAttribute("aBase", new Float32BufferAttribute(base, 1));
      return g;
    },
  };
}

const BRICK: [number, number, number] = [0.43, 0.165, 0.085], TILE: [number, number, number] = [0.20, 0.135, 0.105], SAND: [number, number, number] = [0.60, 0.46, 0.33], METAL: [number, number, number] = [0.56, 0.58, 0.60];

const centreOf = (pts: Pt[]) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

function forms(layout: Layout, f: Frame, groundY: (x: number, z: number) => number, small: boolean) {
  const out = collector(), rand = seeded(23), up = new Vector3(0, 1, 0), m = new Matrix4();
  const spin = (deg: number) => new Quaternion().setFromAxisAngle(up, deg);
  const alongRunway = Math.atan2(-f.uz, f.ux); // turn about y that lays +x along the runway, northward
  const box = new BoxGeometry(1, 1, 1);
  /** A prism on a real outline, between two heights in metres, its plan scaled about its middle. */
  const prism = (pts: Pt[], y0: number, y1: number, scale: number, color: [number, number, number], lit = 0) => {
    const [cx, cz] = centreOf(pts), ground = groundY(cx * M, cz * M);
    const geo = new ExtrudeGeometry(new Shape(pts.slice(0, -1).map(([x, z]) => new Vector2((x - cx) * scale, -(z - cz) * scale))), { depth: 1, bevelEnabled: false });
    m.compose(new Vector3(cx * M, ground + y0 * TALL, cz * M), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2), new Vector3(M, M, (y1 - y0) * TALL));
    out.add(geo, m, color, ground, lit); geo.dispose();
    return { cx, cz, ground };
  };
  const block = (x: number, z: number, y0: number, y1: number, long: number, deep: number, turn: number, color: [number, number, number], ground: number, lit = 0) => {
    m.compose(new Vector3(x * M, ground + ((y0 + y1) / 2) * TALL, z * M), spin(turn), new Vector3(long * M, (y1 - y0) * TALL, deep * M));
    out.add(box, m, color, ground, lit);
  };

  for (const t of layout.terminals) {
    if (t.name.startsWith("Domestic")) { prism(t.pts, -4, 7, 1, SAND, 0.5); prism(t.pts, 7, 8.4, 1.04, METAL); prism(t.pts, 8.4, 11, 0.6, METAL); continue; }
    // Brick storeys stepping back, each under a dark tiled skirt, as in every photograph of it.
    const tall = t.name.startsWith("International");
    const { cx, cz, ground } = prism(t.pts, -4, 7.5, 1, BRICK, 0.6);
    prism(t.pts, 7.5, 9, 1.035, TILE);
    if (!tall) continue;
    prism(t.pts, 9, 14, 0.78, BRICK, 0.7); prism(t.pts, 14, 15.4, 0.82, TILE); prism(t.pts, 15.4, 19, 0.46, BRICK, 0.5); prism(t.pts, 19, 20, 0.5, TILE);
    // The long ribbed roof that slopes down to the forecourt on the city side.
    const west = [f.uz * 78, -f.ux * 78]; // away from the runway
    for (let k = 0; k < 13; k += 1) {
      const a = (k - 6) * 12.5, x = cx + west[0] + f.ux * a, z = cz + west[1] + f.uz * a;
      const slope = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.34);
      m.compose(new Vector3(x * M, ground + 9 * TALL, z * M), spin(alongRunway).multiply(slope), new Vector3(11.6 * M, 1.1 * TALL, 46 * M));
      out.add(box, m, k % 2 ? TILE : [0.26, 0.17, 0.125], ground);
    }
  }

  // The tower: a brick shaft, a wider gallery, a dark glass cab, a cap and its mast.
  {
    const [x, z] = layout.tower, ground = groundY(x * M, z * M);
    const ring = (r0: number, r1: number, y0: number, y1: number, color: [number, number, number], lit = 0) => {
      const geo = new CylinderGeometry(r1, r0, 1, 8); m.compose(new Vector3(x * M, ground + ((y0 + y1) / 2) * TALL, z * M), spin(alongRunway + Math.PI / 8), new Vector3(M, (y1 - y0) * TALL, M)); out.add(geo, m, color, ground, lit); geo.dispose();
    };
    ring(5, 4.4, -3, 27, BRICK); ring(4.4, 4.8, 18, 19.2, SAND); ring(4.6, 8, 27, 29.5, SAND); ring(8, 8, 29.5, 30.6, [0.62, 0.60, 0.56]);
    ring(5.6, 6.8, 30.6, 35, [0.05, 0.08, 0.10], 1.6); ring(7.4, 6.4, 35, 36.4, [0.66, 0.65, 0.62]); ring(0.4, 0.2, 36.4, 45, [0.6, 0.2, 0.12]);
  }

  // Aircraft on the stands that are mapped: a spot is the blind end of a lead-in line on an apron.
  const all = layout.taxiways.map((t) => t.pts), ends = [...all, ...layout.stands].flatMap((p) => [p[0], p[p.length - 1]]);
  const within = (p: Pt, poly: Pt[]) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) if (poly[i][1] > p[1] !== poly[j][1] > p[1] && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) k = !k; return k; };
  const spots: Array<{ at: Pt; turn: number }> = [];
  for (const pts of [...all, ...layout.stands]) for (const [tip, next] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
    if (ends.filter((e) => Math.hypot(e[0] - tip[0], e[1] - tip[1]) < 6).length > 1 || !layout.aprons.some((a) => within(tip, a))) continue;
    if (all.some((o) => o !== pts && o.some((q) => Math.hypot(q[0] - tip[0], q[1] - tip[1]) < 9)) || spots.some((s) => Math.hypot(s.at[0] - tip[0], s.at[1] - tip[1]) < 34)) continue;
    spots.push({ at: tip, turn: Math.atan2(-(tip[1] - next[1]), tip[0] - next[0]) });
  }
  const tails: Array<[number, number, number]> = [[0.42, 0.06, 0.07], [0.05, 0.16, 0.36], [0.46, 0.30, 0.04], [0.03, 0.26, 0.24], [0.28, 0.05, 0.22]];
  const tube = new CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2), nose = new ConeGeometry(1, 1, 10).rotateZ(-Math.PI / 2);
  const wing = new BufferGeometry();
  { // one swept wing plan, thin, from root to tip, both sides
    const s = [[3.2, 0], [-2.6, 0], [-5.6, 16.5], [-3.8, 16.5]], tri: number[] = [];
    for (const k of [1, -1]) for (const y of [0.12, -0.12]) { const p = s.map(([x, z]) => [x, y, z * k]); const order = (k * y > 0) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; for (const i of order) tri.push(...p[i]); }
    wing.setAttribute("position", new Float32BufferAttribute(tri, 3)); wing.computeVertexNormals();
  }
  const fin = new BufferGeometry();
  { const tri: number[] = []; for (const k of [1, -1]) { const p = [[3, 0], [-2.2, 0], [-4.4, 6.4], [-2.2, 6.4]].map(([x, y]) => [x, y, 0.15 * k]); for (const i of k > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) tri.push(...p[i]); } fin.setAttribute("position", new Float32BufferAttribute(tri, 3)); fin.computeVertexNormals(); }
  spots.forEach(({ at, turn }, i) => {
    if (rand() < 0.18) return; // not every stand is taken
    const size = rand() < 0.35 ? 0.72 : 1.08, ground = groundY(at[0] * M, at[1] * M), paintwork: [number, number, number] = [0.80, 0.81, 0.82], K = size * M;
    const part = (geo: BufferGeometry, x: number, y: number, z: number, s: [number, number, number], color: [number, number, number]) => {
      m.compose(new Vector3(x, y, z).multiplyScalar(K).applyQuaternion(spin(turn)).add(new Vector3(at[0] * M, ground, at[1] * M)), spin(turn), new Vector3(...s).multiplyScalar(K)); out.add(geo, m, color, ground);
    };
    part(tube, -16, 4, 0, [27, 1.95, 1.95], paintwork); part(nose, -0.2, 4, 0, [4.6, 1.95, 1.95], paintwork);
    m.identity();
    part(nose, -33, 4.5, 0, [-7.5, 1.9, 1.9], paintwork);
    part(wing, -15, 3.4, 0, [1, 1, 1], [0.62, 0.64, 0.67]); part(wing, -33, 4.8, 0, [0.42, 1, 0.36], [0.62, 0.64, 0.67]); part(fin, -32, 5.4, 0, [1, 1, 1], tails[i % tails.length]);
    for (const z of [5.6, -5.6]) part(tube, -13.4, 2.2, z, [3.6, 1.05, 1.05], [0.45, 0.47, 0.5]);
  });
  for (const g of [tube, nose, wing, fin]) g.dispose();

  // Trees where woodland is mapped, and along nothing else.
  const leaf = new OctahedronGeometry(1, 0), woods = layout.woods.map((p) => ({ p, x0: Math.min(...p.map((q) => q[0])), x1: Math.max(...p.map((q) => q[0])), z0: Math.min(...p.map((q) => q[1])), z1: Math.max(...p.map((q) => q[1])) }));
  for (const { p, x0, x1, z0, z1 } of woods) {
    const tries = Math.min(small ? 900 : 4200, ((x1 - x0) * (z1 - z0)) / (small ? 900 : 170));
    for (let i = 0; i < tries; i += 1) {
      const q = [x0 + rand() * (x1 - x0), z0 + rand() * (z1 - z0)];
      const dx = q[0] * M - f.cx, dz = q[1] * M - f.cz;
      if (Math.abs(-dx * f.uz + dz * f.ux) > 1.15 || !within(q, p)) continue;
      const r = 5 + rand() * 6, g = groundY(q[0] * M, q[1] * M), k = rand();
      m.compose(new Vector3(q[0] * M, g + r * 0.8 * TALL, q[1] * M), spin(rand() * 3), new Vector3(r * M, r * (1 + rand() * 0.5) * TALL, r * M));
      out.add(leaf, m, [0.045 + k * 0.05, 0.085 + k * 0.05, 0.035 + k * 0.015], g);
    }
  }
  leaf.dispose(); box.dispose();
  return out.geometry();
}

// ---- Lights on the ground --------------------------------------------------------------------

function groundLights(layout: Layout, f: Frame, groundY: (x: number, z: number) => number, scale: { value: number }) {
  const pos: number[] = [], color: number[] = [], order: number[] = [], size: number[] = [];
  const L = f.len * 1000, W = layout.runway.width;
  const put = (across: number, along: number, rgb: [number, number, number], px = 1) => {
    const x = f.cx + (-f.uz * across + f.ux * along) * M, z = f.cz + (f.ux * across + f.uz * along) * M;
    pos.push(x, groundY(x, z) + 0.004, z); color.push(...rgb); order.push(along / L + 0.5); size.push(px);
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
        void main() { float k = standing(length(position.xz)); vec4 mv = modelViewMatrix * vec4(position.x, position.y * k + 0.002, position.z, 1.0);
          float front = exp(-pow((aOrder - uSweep) * 9.0, 2.0)), on = smoothstep(aOrder - 0.02, aOrder + 0.05, uSweep);
          vC = aColor; vA = (on * mix(0.32, 0.8, uNight) + front * 0.9) * uLit * k;
          gl_PointSize = clamp(0.015 * aPx * (1.0 + 1.1 * front) * uScale / -mv.z, 1.6 * aPx, 26.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: "varying vec3 vC; varying float vA; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float core = smoothstep(0.42, 0.18, r), halo = pow(max(0.0, 1.0 - r), 2.4); gl_FragColor = vec4(mix(vC, vec3(1.0), core * 0.6), (core + halo * 0.5) * vA); if (gl_FragColor.a < 0.01) discard; }",
    }));
    points.frustumCulled = false; points.renderOrder = 3;
    return points;
  };
}

// ---- Together --------------------------------------------------------------------------------

export function createAirport(o: { layout: Layout; light: Light; standing: string; groundY: (x: number, z: number) => number; low: { value: number }; eye: { value: Vector3 }; range: { value: number }; pointScale: { value: number }; small: boolean }) {
  const f = frameOf(o.layout), rand = seeded(91);
  const bytes = Uint8Array.from(atob(o.layout.buildings), (c) => c.charCodeAt(0)), view = new DataView(bytes.buffer);
  const total = bytes.length / 8, count = o.small ? Math.min(total, 5200) : total;
  const spot: number[] = [], size: number[] = [];
  const put = (x: number, z: number, y: number, turn: number, w: number, d: number, h: number, seed: number) => { spot.push(x, y, z, turn); size.push(w, d, h, seed); };
  for (let i = 0; i < count; i += 1) {
    const x = view.getInt16(i * 8, true) / 2 * M, z = view.getInt16(i * 8 + 2, true) / 2 * M, w = view.getUint8(i * 8 + 4), d = view.getUint8(i * 8 + 5), turn = (view.getUint8(i * 8 + 6) / 256) * Math.PI, levels = view.getUint8(i * 8 + 7);
    // Storeys where they are mapped; otherwise what is usual here for a plot of that size.
    const seed = rand(), plain = w * d > 900 ? 2 : w * d < 45 ? 1 + Math.floor(seed * 2) : 2 + Math.floor(seed * seed * 4.4);
    const tall = (levels === 255 ? 11 : (levels || plain) * 3.1) * TALL, ground = o.groundY(x, z);
    put(x, z, ground - 0.02, turn, w * M, d * M, tall + 0.02, seed);
    // A stair head on many of the flat roofs.
    if (!o.small && levels !== 255 && w * d < 420 && w * d > 70 && rand() < 0.5) put(x + (rand() - 0.5) * w * 0.4 * M, z + (rand() - 0.5) * d * 0.3 * M, ground + tall, turn, w * 0.3 * M, d * 0.34 * M, 2.6 * TALL, rand());
  }
  const unit = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  unit.setIndex(Array.from(unit.index!.array).filter((_, i) => Math.floor(i / 6) !== 3)); // no undersides
  const geo = new InstancedBufferGeometry();
  geo.index = unit.index; geo.setAttribute("position", unit.getAttribute("position")); geo.setAttribute("normal", unit.getAttribute("normal"));
  geo.setAttribute("aSpot", new InstancedBufferAttribute(new Float32Array(spot), 4)); geo.setAttribute("aSize", new InstancedBufferAttribute(new Float32Array(size), 4));
  geo.instanceCount = spot.length / 4;

  const px = o.small ? 1024 : 2048;
  const shade = new WebGLRenderTarget(px, px, { depthTexture: new DepthTexture(px, px), minFilter: NearestFilter, magFilter: NearestFilter });
  const cityView = new Matrix4();
  const shared = { ...o.light, uEye: o.eye, uRange: o.range, uLow: o.low, uCityDepth: { value: shade.depthTexture }, uCityView: { value: cityView }, uCityOn: { value: 1 } };
  const blockVert = BLOCK_VERT(o.standing);
  const solidVert = `${o.standing} ${STAND_VERT} attribute vec3 aTone; attribute float aGlow, aBase; varying vec3 vTone; varying float vGlow; void main() { vTone = aTone; vGlow = aGlow; place(position, normal, aBase); }`;
  const blocks = new Mesh(geo, new ShaderMaterial({ vertexShader: blockVert, fragmentShader: BLOCK_FRAG, uniforms: shared }));
  const solids = new Mesh(forms(o.layout, f, o.groundY, o.small), new ShaderMaterial({ vertexShader: solidVert, fragmentShader: SOLID_FRAG, uniforms: shared }));
  const sweep = { value: -0.2 }, lit = { value: 0 };
  const lamps = groundLights(o.layout, f, o.groundY, o.pointScale)(o.standing, o.light, sweep, lit, o.low);
  const group = new Group();
  for (const m of [blocks, solids]) { m.frustumCulled = false; group.add(m); }
  group.add(lamps);

  // The same two forms again, seen from the light, for their shadows.
  const upright = { uLow: { value: 0 } }, depthFrag = "void main() { gl_FragColor = vec4(1.0); }";
  const shadeScene = new Scene(), from = new OrthographicCamera(-2.75, 2.75, 2.75, -2.75, 0.1, 14);
  const depthMats = [new ShaderMaterial({ vertexShader: blockVert, fragmentShader: depthFrag, uniforms: upright }), new ShaderMaterial({ vertexShader: solidVert, fragmentShader: depthFrag, uniforms: upright })];
  [geo, solids.geometry].forEach((g, i) => { const m = new Mesh(g, depthMats[i]); m.frustumCulled = false; shadeScene.add(m); });
  const was = new Vector3(), key = new Vector3();

  return {
    group, frame: f, sweep, lit,
    ground: { uField: { value: paint(o.layout, f, o.small) }, uFrame: { value: new Vector4(f.cx, f.cz, f.ux, f.uz) }, uHalf: { value: HALF }, uRunway: { value: new Vector2(o.layout.runway.width * M * 0.5, f.len / 2) }, uSweep: sweep, uLit: lit, uCityDepth: shared.uCityDepth, uCityView: shared.uCityView, uCityOn: shared.uCityOn },
    /** Retakes the shadows when the light has moved and there is still height to cast them. */
    prepare(renderer: WebGLRenderer) {
      const up = o.low.value < 0.3;
      shared.uCityOn.value = up ? 1 : 0;
      key.copy(o.light.uKey.value);
      if (!up || key.distanceToSquared(was) < 2e-5) return;
      was.copy(key);
      from.position.set(f.cx, 0, f.cz).addScaledVector(key, 7); from.lookAt(f.cx, 0, f.cz); from.updateMatrixWorld(); from.updateProjectionMatrix();
      cityView.multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse);
      renderer.setRenderTarget(shade); renderer.clear(); renderer.render(shadeScene, from); renderer.setRenderTarget(null);
    },
    dispose() { shade.depthTexture?.dispose(); shade.dispose(); unit.dispose(); for (const m of depthMats) m.dispose(); },
  };
}
