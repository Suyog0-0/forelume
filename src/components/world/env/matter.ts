/**
 * Materials and places shared by the five data pages: stone, metal and land that take light properly, the shade where a
 * thing stands on another, and the light of the place reflected in both. The valley has its own (air.ts, land.ts).
 */
import { smallScreen } from "./valley";
import {
  BackSide, BoxGeometry, BufferGeometry, CircleGeometry, Color, Data3DTexture, DataTexture, Float32BufferAttribute, LatheGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, PMREMGenerator, RedFormat, RepeatWrapping, RGFormat, Scene, ShaderMaterial, Vector2, Vector3,
  type IUniform, type Object3D, type Texture, type WebGLRenderer,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seeded, type Palette } from "../kit";
import type { EnvContext } from "../stage";

// ---- Grain, made once ------------------------------------------------------------------------

const ease = (t: number) => t * t * (3 - 2 * t);
const tileable = (map: Texture) => Object.assign(map, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, needsUpdate: true });

let grainMap: DataTexture | null = null;
/** Tiling noise: R broad, G fine. */
export function grain(): DataTexture {
  if (grainMap) return grainMap;
  const N = 256, sum = [new Float32Array(N * N), new Float32Array(N * N)];
  [[0, 4, 0.5], [0, 8, 0.28], [0, 16, 0.22], [1, 32, 0.6], [1, 64, 0.4]].forEach(([channel, cells, weight], k) => {
    const rand = seeded(11 + k * 13), grid = Float32Array.from({ length: cells * cells }, rand), out = sum[channel], step = cells / N;
    for (let y = 0; y < N; y += 1) {
      const j = Math.floor(y * step), fy = ease(y * step - j), a = j * cells, b = ((j + 1) % cells) * cells;
      for (let x = 0; x < N; x += 1) {
        const i = Math.floor(x * step), fx = ease(x * step - i), n = (i + 1) % cells;
        const top = grid[a + i] + (grid[a + n] - grid[a + i]) * fx;
        out[y * N + x] += weight * (top + (grid[b + i] + (grid[b + n] - grid[b + i]) * fx - top) * fy);
      }
    }
  });
  const data = new Uint8Array(N * N * 2);
  for (let i = 0; i < N * N; i += 1) { data[i * 2] = sum[0][i] * 255; data[i * 2 + 1] = sum[1][i] * 255; }
  grainMap = tileable(new DataTexture(data, N, N, RGFormat)) as DataTexture;
  Object.assign(grainMap, { minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4 });
  return grainMap;
}

let lobeMap: Data3DTexture | null = null;
/** Round lobes packed against each other, tiling: what cumulus is made of. */
export function lobes(): Data3DTexture {
  if (lobeMap) return lobeMap;
  const N = 24, cells = 4, data = new Uint8Array(N ** 3), rand = seeded(5), pts = Float32Array.from({ length: cells ** 3 * 3 }, rand), s = cells / N;
  for (let z = 0, at = 0; z < N; z += 1) for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1, at += 1) {
    const px = x * s, py = y * s, pz = z * s, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let best = 1;
    for (let c = -1; c <= 1; c += 1) for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
      const k = ((((iz + c + cells) % cells) * cells + ((iy + b + cells) % cells)) * cells + ((ix + a + cells) % cells)) * 3;
      const dx = ix + a + pts[k] - px, dy = iy + b + pts[k + 1] - py, dz = iz + c + pts[k + 2] - pz, d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    data[at] = (1 - Math.sqrt(best)) * 255;
  }
  lobeMap = tileable(new Data3DTexture(data, N, N, N)) as Data3DTexture;
  Object.assign(lobeMap, { format: RedFormat, wrapR: RepeatWrapping, minFilter: LinearFilter, unpackAlignment: 1 });
  return lobeMap;
}

// ---- Light of the place ----------------------------------------------------------------------

const roomCache = new WeakMap<WebGLRenderer, Map<boolean, Texture>>();
/** What polished things reflect: a pale room with a tall window, or the same room in the evening with its lamps on. Kept for the life of the renderer. */
function room(renderer: WebGLRenderer, dark: boolean): Texture {
  const kept = roomCache.get(renderer) ?? new Map<boolean, Texture>();
  roomCache.set(renderer, kept);
  const known = kept.get(dark);
  if (known) return known;
  const scene = new Scene();
  const panel = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, power: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: BackSide }));
    if (w < 18) m.material.side = 2;
    m.position.set(x, y, z);
    scene.add(m);
  };
  panel(20, 12, 20, 0, 4, 0, dark ? "#5c6f8c" : "#efe9dd", dark ? 0.09 : 0.62);
  panel(19, 0.1, 19, 0, -1.9, 0, dark ? "#39465a" : "#d9ceb9", dark ? 0.08 : 0.45);
  panel(0.1, 7, 11, -9.6, 4.6, 2, dark ? "#b9cdec" : "#fffaf0", dark ? 0.9 : 4.6);
  panel(12, 0.1, 2.4, 1, 9.6, -2, "#fff3df", dark ? 1.5 : 2.2);
  panel(3, 4, 0.1, 6, 4, 9.6, dark ? "#ffdfb4" : "#ffffff", dark ? 0.7 : 1.6);
  const maker = new PMREMGenerator(renderer), map = maker.fromScene(scene, 0.03).texture;
  maker.dispose();
  scene.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose(); } });
  kept.set(dark, map);
  return map;
}

export interface Look { color?: Color | string; rough?: number; metal?: number; opacity?: number; env?: number; shine?: number }
export interface Paint {
  /** GLSL before lighting. May change `diffuseColor.rgb`, `roughnessFactor` and `push`, which leans the surface (world space). Has `at`, `up` (world place and normal), `grainAt(uv)`. */
  paint?: string;
  /** GLSL after lighting; may change `outgoingLight`. */
  after?: string;
  head?: string;
  uniforms?: Record<string, IUniform>;
}

/** A standard material lit by the room, with its own surface painted in world space. Highlights roll off instead of clipping. */
export function matter(ctx: EnvContext, look: Look, paint: Paint = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    color: look.color ?? "#ffffff", roughness: look.rough ?? 0.6, metalness: look.metal ?? 0, envMap: room(ctx.renderer, ctx.palette.dark), envMapIntensity: look.env ?? 1,
    transparent: look.opacity !== undefined, opacity: look.opacity ?? 1, depthWrite: look.opacity === undefined,
  });
  if (look.shine) { m.emissive.set(m.color); m.emissiveIntensity = look.shine; }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, paint.uniforms, { uGrain: { value: grain() } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 at, up;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        { vec4 w = vec4(transformed, 1.0); vec3 n = objectNormal;
        #ifdef USE_INSTANCING
          w = instanceMatrix * w; n = mat3(instanceMatrix) * n;
        #endif
        at = (modelMatrix * w).xyz; up = mat3(modelMatrix) * n; }`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 at, up; uniform sampler2D uGrain;
        vec2 grainAt(vec2 p) { return texture2D(uGrain, p).rg; }
        vec3 rolled(vec3 c) { vec3 over = max(c - 0.62, 0.0); return min(c, 0.62) + 0.38 * over / (over + 0.38); }
        ${paint.head ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\nvec3 push = vec3(0.0); { ${paint.paint ?? ""} }`)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(push, 0.0)).xyz);")
      .replace("#include <opaque_fragment>", `outgoingLight = rolled(outgoingLight); { ${paint.after ?? ""} }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `${paint.head ?? ""}${paint.paint ?? ""}${paint.after ?? ""}`;
  return m;
}

/** The metals and stones the five places are built from. */
export function stock(ctx: EnvContext) {
  const { dark } = ctx.palette;
  const brushed = `float b = grainAt(vec2(at.x * 0.35, at.y * 4.0 + at.z * 4.0)).g - 0.5; roughnessFactor += b * 0.14; diffuseColor.rgb *= 1.0 + b * 0.07;`;
  return {
    steel: matter(ctx, { color: dark ? "#8f9bab" : "#c3c5c6", rough: 0.34, metal: 0.92 }, { paint: brushed }),
    iron: matter(ctx, { color: dark ? "#4a5568" : "#565a5f", rough: 0.46, metal: 0.55 }),
    shell: matter(ctx, { color: dark ? "#6d7c93" : "#e9e5db", rough: 0.42 }),
    rubber: matter(ctx, { color: dark ? "#161b24" : "#2c2e31", rough: 0.82 }),
    obs: matter(ctx, { color: ctx.palette.obs, rough: 0.36, shine: dark ? 0.06 : 0 }),
    fc: matter(ctx, { color: ctx.palette.fc, rough: 0.36, shine: dark ? 0.14 : 0.05 }),
  };
}

// ---- Building --------------------------------------------------------------------------------

/** Gathers shapes by material and turns them into one mesh each, so a machine of a hundred parts costs a handful of draws. */
export class Parts {
  private by = new Map<MeshStandardMaterial, BufferGeometry[]>();
  add(mat: MeshStandardMaterial, geo: BufferGeometry, x = 0, y = 0, z = 0, turn: [number, number, number] = [0, 0, 0]): this {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    if (flat !== geo) geo.dispose();
    for (const name of Object.keys(flat.attributes)) if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
    flat.clearGroups();
    if (turn[2]) flat.rotateZ(turn[2]);
    if (turn[0]) flat.rotateX(turn[0]);
    if (turn[1]) flat.rotateY(turn[1]);
    flat.translate(x, y, z);
    this.by.set(mat, [...(this.by.get(mat) ?? []), flat]);
    return this;
  }
  into(parent: Object3D, cast = true): Mesh[] {
    const made = [...this.by].map(([mat, list]) => {
      const mesh = new Mesh(mergeGeometries(list), mat);
      list.forEach((g) => g.dispose());
      mesh.castShadow = cast; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    });
    this.by.clear();
    return made;
  }
}

/** A box with its edges broken, as anything machined has. */
export const block = (w: number, h: number, d: number, edge = 0.03) => new RoundedBoxGeometry(w, h, d, 1, Math.min(edge, w / 2.01, h / 2.01, d / 2.01));
/** Something turned on a lathe: [radius, height] from the bottom up. */
export const turned = (profile: Array<[number, number]>, steps = 48) => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), smallScreen() ? Math.max(8, Math.round(steps * 0.6)) : steps);
/** A round bar or disc with broken edges, standing on y = 0. */
export const rod = (r: number, h: number, steps = 24, edge = Math.min(r, h) * 0.18) => turned([[0, 0], [r - edge, 0], [r, edge], [r, h - edge], [r - edge, h], [0, h]], steps);

/** The soft shade where things meet the ground: [x, z, half width, half depth, spread, strength?]. Round when `round`. */
export function contact(spots: Array<[number, number, number, number, number, number?]>, p: Palette, y = 0.006, round = false): Mesh {
  const pos: number[] = [], half: number[] = [], rest: number[] = [], idx: number[] = [];
  for (const [x, z, w, d, s, strength = 1] of spots) {
    const i = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(a * (w + s), b * (d + s), 0); half.push(w, d, x, z); rest.push(s, strength); }
    idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aHalf", new Float32BufferAttribute(half, 4));
  geo.setAttribute("aRest", new Float32BufferAttribute(rest, 2));
  geo.setIndex(idx);
  const m = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uY: { value: y }, uDark: { value: p.dark ? 0.7 : 0.42 }, uInk: { value: new Color(p.dark ? "#03050a" : "#3a2f22") } }, defines: round ? { ROUND: "" } : {},
    vertexShader: "uniform float uY; attribute vec4 aHalf; attribute vec2 aRest; varying vec2 vP, vHalf, vRest; void main() { vP = position.xy; vHalf = aHalf.xy; vRest = aRest; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x + aHalf.z, uY, position.y + aHalf.w, 1.0); }",
    fragmentShader: `uniform vec3 uInk; uniform float uDark; varying vec2 vP, vHalf, vRest; void main() {
      #ifdef ROUND
        float a = 1.0 - smoothstep(-0.7, 1.0, (length(vP / vHalf) - 1.0) * vHalf.x / vRest.x);
      #else
        vec2 k = 1.0 - smoothstep(vec2(-0.7), vec2(1.0), (abs(vP) - vHalf) / vRest.x); float a = k.x * k.y;
      #endif
      gl_FragColor = vec4(uInk, a * a * uDark * vRest.y);
      #include <colorspace_fragment>
    }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 1;
  return m;
}

// ---- Opening ---------------------------------------------------------------------------------

let open: { id: string; k: number } = { id: "", k: 0 };
/**
 * 0 to 1 over a view's first seconds, on its own clock. A view rebuilt where it stands (newer data, other colours) goes on from where it was,
 * and one that is not allowed to move is already open: without motion every frame after the first passes no time.
 */
export function opening(id: string, seconds: number): (dt: number) => number {
  let first = true;
  return (dt) => {
    if (open.id !== id) open = { id, k: 0 };
    if (!first) open.k = dt === 0 ? 1 : Math.min(1, open.k + dt / seconds);
    first = false;
    return ease(open.k);
  };
}

/** Sets the two lights for a place; a change of page puts them back. */
export function lightUp(ctx: EnvContext, from: [number, number, number], sun: number, fill: number): void {
  ctx.sun.position.set(...from);
  ctx.sun.intensity = sun;
  ctx.fill.intensity = fill;
}

/** The floor of a place: stone that takes light and shadow and goes over into the page's air before it ends. */
export function ground(ctx: EnvContext, o: { color: string; from: number; to: number; y?: number; rough?: number; head?: string; paint?: string; after?: string; uniforms?: Record<string, IUniform> }): Mesh {
  const mat = matter(ctx, { color: o.color, rough: o.rough ?? 0.7, opacity: 1, env: 0.8 }, {
    head: o.head,
    paint: `vec2 g = grainAt(at.xz * 0.06), f = grainAt(at.xz * 0.43); diffuseColor.rgb *= 0.95 + 0.1 * g.r + 0.05 * (f.g - 0.5); roughnessFactor += (g.g - 0.5) * 0.16; ${o.paint ?? ""}`,
    after: `diffuseColor.a *= 1.0 - smoothstep(${o.from.toFixed(1)}, ${o.to.toFixed(1)}, length(at.xz)); ${o.after ?? ""}`, uniforms: o.uniforms,
  });
  const m = new Mesh(new CircleGeometry(o.to, 96).rotateX(-Math.PI / 2), mat);
  m.position.y = o.y ?? 0;
  m.receiveShadow = true;
  m.renderOrder = -1;
  return m;
}

/** Daylight through a tall window, as it falls on whatever is in the room: the sun's own direction, four panes wide, soft at the edges. */
export const WINDOW = /* glsl */ `
  uniform vec3 uFrom;
  float pane(vec3 q, vec2 shift) {
    vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), uFrom)), v = cross(uFrom, u); vec2 w = vec2(dot(q, u), dot(q, v)) - shift, s = vec2(3.1, 3.6), n = abs(fract(w / s) - 0.5) * s;
    float inside = smoothstep(0.0, 0.7, 6.2 - abs(w.x)) * smoothstep(0.0, 0.7, 5.4 - abs(w.y));
    return inside * smoothstep(0.02, 0.42, s.x * 0.5 - n.x) * smoothstep(0.02, 0.42, s.y * 0.5 - n.y);
  }`;

/** A plastered wall, seen only from the room. It goes over into the page's air at its ends. */
export function wall(ctx: EnvContext, o: { color: string; width: number; height: number; z: number; after?: string; head?: string; uniforms?: Record<string, IUniform> }): Mesh {
  const mat = matter(ctx, { color: o.color, rough: 0.94, opacity: 1, env: 0.8 }, {
    head: o.head, uniforms: o.uniforms,
    paint: "vec2 g = grainAt(at.xy * 0.05), f = grainAt(at.xy * vec2(0.5, 0.3)); diffuseColor.rgb *= 0.965 + 0.05 * g.r + 0.03 * f.g; push = vec3(f.g - 0.5, f.r - 0.5, 0.0) * 0.1;",
    after: `diffuseColor.a *= 1.0 - smoothstep(${(o.width * 0.34).toFixed(1)}, ${(o.width * 0.5).toFixed(1)}, abs(at.x)); ${o.after ?? ""}`,
  });
  const m = new Mesh(new PlaneGeometry(o.width, o.height), mat);
  m.position.set(0, o.height / 2, o.z);
  m.receiveShadow = true;
  m.renderOrder = -2;
  return m;
}
/** GLSL that lets the window's light fall round one place in the room. */
export function windowAt(from: Vector3, centre: [number, number, number], shade: number, lit: number): string {
  const u = new Vector3(0, 1, 0).cross(from).normalize(), v = from.clone().cross(u), c = new Vector3(...centre);
  return `outgoingLight *= mix(${shade.toFixed(2)}, ${lit.toFixed(2)}, pane(at, vec2(${c.dot(u).toFixed(2)}, ${c.dot(v).toFixed(2)})));`;
}

/** `dist` for a scene `half` wide and `tall` high from its middle, framed with `half` as its radius: as near as both allow beside the text of a wide stage. */
export function closeIn(ctx: EnvContext, half: number, tall: number): number {
  const w = ctx.resolution.value.x * 0.62, h = ctx.resolution.value.y * 0.94;
  return Math.max(1 / w, tall / half / h) * Math.min(w, h);
}
