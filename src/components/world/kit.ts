/** Shared materials, shaders and geometry for the world's environments. */
import {
  BackSide,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

export const RAD = Math.PI / 180;
export const FT_TO_KM = 0.0003048;

export interface Palette {
  dark: boolean;
  bg: Color; body: Color; metal: Color; ink: Color; floor: Color; contour: Color;
  low: Color; high: Color; cloudLit: Color; cloudShade: Color;
  obs: Color; fc: Color; ok: Color; warn: Color; danger: Color;
}

export function readPalette(): Palette {
  const root = document.documentElement;
  const dark = root.dataset.theme === "dark";
  const css = getComputedStyle(root);
  const token = (name: string, fallback: string) => new Color().setStyle(css.getPropertyValue(name).trim() || fallback);
  return {
    dark,
    bg: token("--bg", dark ? "#0b0f17" : "#f7f5f0"),
    // Neutral instrument materials: orange stays the airport's, blue stays the model's.
    body: new Color(dark ? "#3a4559" : "#f1ece1"),
    metal: new Color(dark ? "#8d9aad" : "#8b857b"),
    ink: new Color(dark ? "#d5dce5" : "#3b3a37"),
    floor: new Color(dark ? "#182030" : "#e9e3d6"),
    contour: new Color(dark ? "#6d7d95" : "#988d7f"),
    low: new Color(dark ? "#1b2432" : "#e6dfd0"),
    high: new Color(dark ? "#5d6d84" : "#a4977f"),
    cloudLit: new Color(dark ? "#c3cddb" : "#ffffff"),
    cloudShade: new Color(dark ? "#3c485b" : "#b6b1a8"),
    obs: token("--obs-color", "#c2410c"),
    fc: token("--fc-color", "#1d4ed8"),
    ok: token("--ok", "#15803d"),
    warn: token("--warn", "#b45309"),
    danger: token("--danger", "#b91c1c"),
  };
}

/** Deterministic PRNG, so nothing reshuffles when data refreshes. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.29 + noise(p * 4.3 + 1.7) * 0.16; }
`;

export function solid(color: Color, opts: { rough?: number; metal?: number; opacity?: number; glow?: number } = {}): MeshStandardMaterial {
  const opacity = opts.opacity ?? 1;
  return new MeshStandardMaterial({
    color, roughness: opts.rough ?? 0.62, metalness: opts.metal ?? 0.05,
    transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: opacity < 1 ? DoubleSide : FrontSide,
    emissive: color, emissiveIntensity: opts.glow ?? 0,
  });
}

type LineOpts = { width?: number; opacity?: number; dash?: [number, number] };
const lineMaterial = (color: Color, o: LineOpts) => new LineMaterial({
  color, linewidth: o.width ?? 1.5, transparent: true, opacity: o.opacity ?? 1,
  dashed: Boolean(o.dash), dashSize: o.dash?.[0] ?? 1, gapSize: o.dash?.[1] ?? 1,
});

/** A line with a width in CSS pixels. */
export function polyline(points: Vector3[], color: Color, o: LineOpts = {}): Line2 {
  const geo = new LineGeometry();
  geo.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
  const l = new Line2(geo, lineMaterial(color, o));
  if (o.dash) l.computeLineDistances();
  return l;
}

/** Disconnected segments: [x1,y1,z1,x2,y2,z2, …]. */
export function segments(flat: number[], color: Color, o: LineOpts = {}): LineSegments2 {
  const geo = new LineSegmentsGeometry();
  geo.setPositions(flat);
  const l = new LineSegments2(geo, lineMaterial(color, o));
  if (o.dash) l.computeLineDistances();
  return l;
}

export function circle(radius: number, y: number, steps = 96): Vector3[] {
  return Array.from({ length: steps + 1 }, (_, k) => {
    const a = (k / steps) * Math.PI * 2;
    return new Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius);
  });
}

export function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
    else mesh.material?.dispose();
  });
  root.removeFromParent();
}

// ---- Cloud -------------------------------------------------------------------------------

const CLOUD_VERT = /* glsl */ `
  attribute float aSize; attribute float aSeed;
  uniform float uTime, uScale, uRadius, uSpeed, uStretch; uniform vec2 uDrift;
  varying float vSeed, vEdge;
  void main() {
    vec3 p = position;
    // The deck slides along the reported wind and wraps at its rim, where puffs have faded out.
    vec2 side = vec2(-uDrift.y, uDrift.x);
    float across = dot(p.xz, side);
    float along = mod(dot(p.xz, uDrift) + uTime * uSpeed + uRadius, 2.0 * uRadius) - uRadius;
    p.xz = uDrift * along + side * across;
    p.y += sin(uTime * 0.22 + aSeed * 6.28) * 0.05 * uStretch;
    vEdge = 1.0 - smoothstep(0.62, 1.0, length(p.xz) / uRadius);
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vEdge *= smoothstep(aSize * 0.8, aSize * 2.2, -mv.z); // a puff the camera passes through thins out
    gl_PointSize = aSize * (1.0 + 0.06 * sin(uTime * 0.3 + aSeed * 12.0)) * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const CLOUD_FRAG = /* glsl */ `
  uniform vec3 uLit, uShade; uniform float uTime, uOpacity;
  varying float vSeed, vEdge;
  ${NOISE}
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float n = fbm(gl_PointCoord * 3.2 + vSeed * 40.0 + vec2(uTime * 0.02, 0.0));
    float d = smoothstep(0.5, 0.08, length(q) + (n - 0.5) * 0.34);
    float a = d * vEdge * uOpacity;
    if (a < 0.012) discard;
    float light = smoothstep(0.42, -0.4, q.y + (n - 0.5) * 0.5);
    gl_FragColor = vec4(mix(uShade, uLit, light), a);
    #include <colorspace_fragment>
  }
`;

export interface CloudDeck { points: Points; uniforms: ShaderMaterial["uniforms"] }

/** A deck of cloud at height y. Only the number of clusters carries data: the reported cover. */
export function cloudDeck(o: { y: number; radius: number; cover: number; seed: number; puff: number; thickness: number; drift: Vector2; speed: number; scale: { value: number }; palette: Palette }): CloudDeck {
  const rand = seeded(o.seed);
  const clusters = Math.max(3, Math.round(95 * o.cover));
  const pos: number[] = [], size: number[] = [], seeds: number[] = [];
  for (let c = 0; c < clusters; c += 1) {
    const r = o.radius * Math.sqrt(rand());
    const a = rand() * Math.PI * 2;
    const members = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < members; k += 1) {
      const g = Math.sqrt(-2 * Math.log(Math.max(1e-6, rand()))) * o.puff * 0.42;
      const t = rand() * Math.PI * 2;
      pos.push(Math.cos(a) * r + Math.cos(t) * g, o.y + rand() * o.thickness, Math.sin(a) * r + Math.sin(t) * g);
      size.push(o.puff * (0.7 + rand() * 0.8));
      seeds.push(rand());
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aSize", new Float32BufferAttribute(size, 1));
  geo.setAttribute("aSeed", new Float32BufferAttribute(seeds, 1));
  const mat = new ShaderMaterial({
    vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uScale: o.scale, uRadius: { value: o.radius }, uSpeed: { value: o.speed }, uDrift: { value: o.drift },
      uStretch: { value: o.thickness }, uLit: { value: o.palette.cloudLit }, uShade: { value: o.palette.cloudShade }, uOpacity: { value: o.palette.dark ? 0.5 : 0.62 },
    },
  });
  const points = new Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, uniforms: mat.uniforms };
}

// ---- Wind --------------------------------------------------------------------------------

const WIND_VERT = /* glsl */ `
  attribute vec3 aBase; attribute vec2 aSeed;
  uniform vec3 uDir; uniform float uTime, uSpeed, uSpan, uLen, uWidth, uWobble; uniform vec2 uRes;
  varying float vAlpha; varying float vSide;
  vec3 at(float s) {
    vec3 p = aBase + uDir * s;
    p.y += sin(s * 0.55 + aSeed.x * 6.28 + uTime * 0.4) * uWobble;
    return p;
  }
  void main() {
    float s = mod(aSeed.x * uSpan + uTime * uSpeed * (0.8 + 0.4 * aSeed.y), uSpan) - uSpan * 0.5;
    vec4 head = projectionMatrix * modelViewMatrix * vec4(at(s), 1.0);
    vec4 tail = projectionMatrix * modelViewMatrix * vec4(at(s - uLen), 1.0);
    vec2 d = (head.xy / head.w - tail.xy / tail.w) * uRes;
    vec2 n = length(d) > 0.001 ? normalize(vec2(-d.y, d.x)) : vec2(0.0, 1.0);
    vec4 p = mix(tail, head, position.x);
    p.xy += n * position.y * uWidth / uRes * 2.0 * p.w * position.x;
    vAlpha = position.x * (1.0 - smoothstep(0.3, 0.5, abs(s) / uSpan));
    vSide = position.y;
    gl_Position = p;
  }
`;
const WIND_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uOpacity; varying float vAlpha; varying float vSide;
  void main() {
    gl_FragColor = vec4(uColor, vAlpha * uOpacity * (1.0 - vSide * vSide));
    #include <colorspace_fragment>
  }
`;

/** Streaks that travel the way the reported wind blows; speed scales with the reported speed. */
export function windField(o: { towardDeg: number; speed: number; count: number; radius: number; yMin: number; yMax: number; length: number; width: number; wobble: number; seed: number; res: { value: Vector2 }; color: Color; opacity: number }): { mesh: Mesh; uniforms: ShaderMaterial["uniforms"] } {
  const b = o.towardDeg * RAD;
  const dir = new Vector3(Math.sin(b), 0, -Math.cos(b));
  const side = new Vector3(-dir.z, 0, dir.x);
  const rand = seeded(o.seed);
  const base: number[] = [], seeds: number[] = [];
  for (let i = 0; i < o.count; i += 1) {
    const across = (rand() * 2 - 1) * o.radius;
    base.push(side.x * across, o.yMin + rand() * (o.yMax - o.yMin), side.z * across);
    seeds.push(rand(), rand());
  }
  const geo = new InstancedBufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute("aBase", new InstancedBufferAttribute(new Float32Array(base), 3));
  geo.setAttribute("aSeed", new InstancedBufferAttribute(new Float32Array(seeds), 2));
  geo.instanceCount = o.count;
  const mat = new ShaderMaterial({
    vertexShader: WIND_VERT, fragmentShader: WIND_FRAG, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: {
      uTime: { value: 0 }, uDir: { value: dir }, uSpeed: { value: o.speed }, uSpan: { value: o.radius * 2 }, uLen: { value: o.length },
      uWidth: { value: o.width }, uWobble: { value: o.wobble }, uRes: o.res, uColor: { value: o.color }, uOpacity: { value: o.opacity },
    },
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return { mesh, uniforms: mat.uniforms };
}

// ---- Instrument parts --------------------------------------------------------------------

let studioCache: { for: WebGLRenderer; map: Texture } | null = null;
/** A quiet studio for polished parts to reflect: one large window, one strip, a darker floor. Made once. */
export function studio(renderer: WebGLRenderer): Texture {
  if (studioCache?.for === renderer) return studioCache.map;
  const room = new Scene();
  const panel = (w: number, h: number, at: [number, number, number], power: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(power, power, power * 0.97), side: DoubleSide }));
    m.position.set(...at); m.lookAt(0, 0, 0); room.add(m);
  };
  const shell = new Mesh(new SphereGeometry(20, 24, 16), new MeshBasicMaterial({ color: new Color(0.34, 0.37, 0.41), side: BackSide }));
  const floor = new Mesh(new CircleGeometry(19, 32), new MeshBasicMaterial({ color: new Color(0.2, 0.18, 0.15), side: DoubleSide }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -5;
  room.add(shell, floor);
  panel(9, 14, [-13, 7, 6], 7); panel(2.5, 16, [13, 6, 3], 5); panel(14, 6, [0, 16, -4], 3);
  const maker = new PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.03).texture;
  maker.dispose();
  disposeTree(room);
  studioCache = { for: renderer, map };
  return map;
}

/** Lacquered colour with a clear coat: holds its hue from every side, and catches the window. */
export function lacquer(color: Color, env: Texture, o: { rough?: number; metal?: number; opacity?: number; env?: number } = {}): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ color, roughness: o.rough ?? 0.42, metalness: o.metal ?? 0, clearcoat: 0.7, clearcoatRoughness: 0.18, envMap: env, envMapIntensity: o.env ?? 0.34, transparent: true, opacity: o.opacity ?? 1 });
}

/** Clear tube: nearly nothing face-on, bright at its edges. */
export function glass(color: Color): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uColor: { value: color }, uAlpha: { value: 1 } },
    vertexShader: "varying vec3 vN, vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform vec3 uColor; uniform float uAlpha; varying vec3 vN, vV; void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float streak = smoothstep(0.93, 0.99, dot(normalize(vN), normalize(vec3(-0.62, 0.1, 0.78)))); gl_FragColor = vec4(mix(uColor, vec3(1.0), streak), uAlpha * (0.05 + 0.5 * pow(f, 2.6) + 0.5 * streak));\n#include <colorspace_fragment>\n}",
  });
}

const turned = (points: Array<[number, number]>, steps = 56) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), steps);

export interface Column { group: Group; /** Stands the column from y0 to y1, both exact. */ set(y0: number, y1: number, width: number, opacity: number): void }
/** A round column with softened ends. The ends keep their shape whatever the length, and lie inside it. */
export function columnOf(color: Color, env: Texture, radius: number): Column {
  const bevel = 0.07, material = lacquer(color, env);
  const body = new Mesh(new CylinderGeometry(radius, radius, 1, 56, 1, true), material);
  const arc: Array<[number, number]> = Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * (Math.PI / 2); return [radius - bevel + Math.cos(a) * bevel, Math.sin(a) * bevel]; });
  const cap = new Mesh(turned([...arc, [0, bevel]]), material);
  const foot = new Mesh(cap.geometry, material);
  foot.rotation.x = Math.PI;
  const group = new Group();
  for (const m of [body, cap, foot]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  return {
    group,
    set(y0, y1, width, opacity) {
      const h = Math.max(0.002, y1 - y0), b = Math.min(bevel, h / 2), inner = Math.max(0.0005, h - 2 * b);
      body.position.y = y0 + h / 2; body.scale.set(width, inner, width);
      cap.position.y = y1 - b; cap.scale.set(width, b / bevel, width);
      foot.position.y = y0 + b; foot.scale.set(width, b / bevel, width);
      material.opacity = opacity; material.depthWrite = opacity > 0.6;
      group.visible = opacity > 0.01;
    },
  };
}

/** A ring with a softened section, for the dial's rim and the posts' feet. Its top is at `top`. */
export function rimOf(inner: number, outer: number, top: number, material: Material, steps = 180): Mesh {
  const b = Math.min(0.05, (outer - inner) / 4, top / 2);
  const m = new Mesh(turned([[outer, 0], [outer, top - b], [outer - b * 0.3, top - b * 0.3], [outer - b, top], [inner + b, top], [inner + b * 0.3, top - b * 0.3], [inner, top - b], [inner, 0]], steps), material);
  m.receiveShadow = true;
  return m;
}
