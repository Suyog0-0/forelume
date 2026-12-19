/**
 * The sky over VNKT: real valley terrain with the latest METAR's cloud layers, wind and
 * visibility at their reported heights and distances. Renders on demand only — there is no
 * idle animation loop; frames run during the one-time intro, a drag, a turn, or a scroll tick.
 */
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import type { CloudLayer, SkyReport } from "../../metarSky";
import { coverFraction, coverLabel } from "../../metarSky";

export interface Terrain {
  center: { lat: number; lon: number };
  halfLat: number;
  halfLon: number;
  size: number;
  heights: number[];
}

export interface SkyData {
  sky: SkyReport;
  windFromDeg: number | null;
  windKmh: number | null;
  windVariable: boolean;
  visibilityM: number | null;
  visibilityCapped: boolean;
  airportElevM: number;
  sun: { azimuthDeg: number; elevationDeg: number };
}

export interface SkyScene {
  update(data: SkyData): void;
  turn(deltaDeg: number): void;
  reset(): void;
  dispose(): void;
}

const KM_PER_DEG_LAT = 111.32;
const V_EXAGGERATION = 2.5; // stated in the caption
const FT_TO_KM = 0.0003048;
const DEFAULT_BEARING = 200;
const FRAME = 0.78; // frames the valley floor; the outskirts fade into the page // camera stands SSW of the airport, looking toward Shivapuri
const RAD = Math.PI / 180;

interface Palette {
  bg: Color; low: Color; high: Color; contour: Color; cloud: Color; cloudRim: Color; obs: Color; mast: Color;
}

function cssColor(el: Element, name: string, fallback: string): Color {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  const c = new Color();
  try { c.setStyle(raw || fallback); } catch { c.setStyle(fallback); }
  return c;
}

function readPalette(host: HTMLElement): Palette {
  const dark = document.documentElement.dataset.theme === "dark";
  const bgRaw = getComputedStyle(host).backgroundColor;
  const bg = new Color();
  try { bg.setStyle(bgRaw && bgRaw !== "rgba(0, 0, 0, 0)" ? bgRaw : dark ? "#0b0f17" : "#ffffff"); } catch { bg.setStyle("#ffffff"); }
  return {
    bg,
    // Valley floor to ridge: a neutral survey ramp so orange and blue stay free for airport and model.
    low: new Color(dark ? "#1e2733" : "#ece8df"),
    high: new Color(dark ? "#4a5767" : "#cdc3b2"),
    contour: new Color(dark ? "#66748a" : "#9a9086"),
    cloud: new Color(dark ? "#e8edf3" : "#ffffff"),
    cloudRim: new Color(dark ? "#94a3b8" : "#a39b8f"),
    obs: cssColor(document.documentElement, "--obs-color", "#c2410c"),
    mast: cssColor(document.documentElement, "--text-3", "#67605a"),
  };
}

/** Deterministic PRNG so a layer's dots never shuffle between renders. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CARDINAL = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const cardinal = (deg: number) => CARDINAL[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

const TERRAIN_VERT = /* glsl */ `
  attribute float aHeight;
  varying float vH;
  varying vec3 vN;
  varying vec2 vXZ;
  void main() {
    vH = aHeight;
    vN = normal;
    vXZ = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uBg; uniform vec3 uLow; uniform vec3 uHigh; uniform vec3 uContour;
  uniform vec3 uSun; uniform float uRadius; uniform float uReveal;
  varying float vH; varying vec3 vN; varying vec2 vXZ;
  void main() {
    float d = length(vXZ) / uRadius;
    if (d > 1.0 || d > uReveal) discard;
    float t = clamp((vH - 1250.0) / 1500.0, 0.0, 1.0);
    vec3 col = mix(uLow, uHigh, t);
    float diff = max(dot(normalize(vN), normalize(uSun)), 0.0);
    col *= 0.62 + 0.48 * diff;
    // Contours every 100 m, every fifth one heavier: the relief reads as a survey plate.
    float c = vH / 100.0;
    float w = fwidth(c);
    float line = 1.0 - smoothstep(0.0, w * 1.2, abs(fract(c - 0.5) - 0.5));
    float major = 1.0 - step(0.5, abs(mod(floor(c + 0.5), 5.0)));
    col = mix(col, uContour, line * (0.28 + 0.32 * major));
    float edge = smoothstep(1.0, 0.78, d) * smoothstep(uReveal, uReveal - 0.06, d);
    gl_FragColor = vec4(mix(uBg, col, edge), 1.0);
    #include <colorspace_fragment>
  }
`;

const DOT_VERT = /* glsl */ `
  attribute float aSize;
  uniform float uSize; uniform float uScale;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uSize * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const DOT_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform vec3 uRim; uniform float uOpacity;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(0.35, 1.0, r);
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(uColor, uRim, smoothstep(0.2, 0.9, r)), a * uOpacity);
    #include <colorspace_fragment>
  }
`;

export function createSkyScene(opts: {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  labels: HTMLElement;
  terrain: Terrain;
  data: SkyData;
  reducedMotion: boolean;
  playIntro: boolean;
  onContextLost: () => void;
}): SkyScene {
  const { canvas, host, labels, terrain, reducedMotion } = opts;
  let data = opts.data;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "low-power" });
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.5, 600);
  let palette = readPalette(host);

  // ---- Terrain -------------------------------------------------------------------------
  const { size, heights, center, halfLat, halfLon } = terrain;
  const cosLat = Math.cos(center.lat * RAD);
  const halfNorthKm = halfLat * KM_PER_DEG_LAT;
  const halfEastKm = halfLon * KM_PER_DEG_LAT * cosLat;
  const radius = Math.min(halfNorthKm, halfEastKm);
  const yOf = (h: number) => ((h - data.airportElevM) / 1000) * V_EXAGGERATION;

  const sampleHeight = (x: number, z: number) => {
    const col = ((x + halfEastKm) / (2 * halfEastKm)) * (size - 1);
    const row = ((z + halfNorthKm) / (2 * halfNorthKm)) * (size - 1);
    const c0 = Math.max(0, Math.min(size - 2, Math.floor(col)));
    const r0 = Math.max(0, Math.min(size - 2, Math.floor(row)));
    const fc = Math.min(1, Math.max(0, col - c0));
    const fr = Math.min(1, Math.max(0, row - r0));
    const h = (r: number, c: number) => heights[r * size + c];
    return (h(r0, c0) * (1 - fc) + h(r0, c0 + 1) * fc) * (1 - fr) + (h(r0 + 1, c0) * (1 - fc) + h(r0 + 1, c0 + 1) * fc) * fr;
  };

  const positions: number[] = [];
  const heightAttr: number[] = [];
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const x = -halfEastKm + (2 * halfEastKm * col) / (size - 1);
      const z = -halfNorthKm + (2 * halfNorthKm * row) / (size - 1); // row 0 is north (−z)
      const h = heights[row * size + col];
      positions.push(x, yOf(h), z);
      heightAttr.push(h);
    }
  }
  const index: number[] = [];
  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      const a = row * size + col;
      index.push(a, a + size, a + 1, a + 1, a + size, a + size + 1);
    }
  }
  const terrainGeo = new BufferGeometry();
  terrainGeo.setAttribute("position", new Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute("aHeight", new Float32BufferAttribute(heightAttr, 1));
  terrainGeo.setIndex(index);
  terrainGeo.computeVertexNormals();
  const terrainMat = new ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: {
      uBg: { value: palette.bg }, uLow: { value: palette.low }, uHigh: { value: palette.high },
      uContour: { value: palette.contour }, uSun: { value: new Vector3() }, uRadius: { value: radius },
      uReveal: { value: 1.2 },
    },
  });
  scene.add(new Mesh(terrainGeo, terrainMat));

  // ---- Report layer (rebuilt on update) --------------------------------------------------
  const dotScale = { value: 600 };
  const report = new Group();
  scene.add(report);
  // A ring label sits on its ring at the viewer's left, so it stays clear of the mast as the view turns.
  type Ring = { r: number; y: number; offsetDeg: number; drape?: boolean };
  type Label = { el: HTMLElement; pos: Vector3; ring?: Ring };
  let labelList: Label[] = [];
  let columnTop = 3;
  const disposables: Array<{ dispose(): void }> = [];

  const addLabel = (text: string, pos: Vector3, kind: "obs" | "obs is-detail" | "cloud" | "mute" | "compass", sub?: string, ring?: Ring) => {
    const el = document.createElement("span");
    el.className = `sky-label is-${kind}`;
    el.textContent = text;
    if (sub) {
      const s = document.createElement("small");
      s.textContent = sub;
      el.append(s);
    }
    labels.append(el);
    labelList.push({ el, pos, ring });
  };

  const line = (pts: Vector3[], color: Color, dashed = false, opacity = 1) => {
    const geo = new BufferGeometry().setFromPoints(pts);
    const mat = dashed
      ? new LineDashedMaterial({ color, dashSize: 0.5, gapSize: 0.35, transparent: opacity < 1, opacity })
      : new LineBasicMaterial({ color, transparent: opacity < 1, opacity });
    const l = new Line(geo, mat);
    if (dashed) l.computeLineDistances();
    disposables.push(geo, mat);
    report.add(l);
    return l;
  };

  const cloudLayer = (layer: CloudLayer, i: number, layerRadius: number) => {
    const y = layer.baseFt * FT_TO_KM * V_EXAGGERATION;
    const rand = mulberry32(layer.baseFt * 7 + i);
    // Puffs in loose clusters; how many scales with the reported cover (oktas), nothing else.
    const clusters = Math.max(3, Math.round(220 * coverFraction(layer.cover)));
    const pts: number[] = [];
    const sizes: number[] = [];
    for (let c = 0; c < clusters; c += 1) {
      const r = layerRadius * Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const members = 4 + Math.floor(rand() * 5);
      for (let k = 0; k < members; k += 1) {
        const g = Math.sqrt(-2 * Math.log(Math.max(1e-6, rand()))) * 0.45;
        const t = rand() * Math.PI * 2;
        pts.push(cx + Math.cos(t) * g, y + rand() * 0.22, cz + Math.sin(t) * g);
        sizes.push(0.55 + rand() * 0.7);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pts, 3));
    geo.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));
    const mat = new ShaderMaterial({
      vertexShader: DOT_VERT,
      fragmentShader: DOT_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: palette.cloud }, uRim: { value: palette.cloudRim }, uOpacity: { value: 0.82 }, uSize: { value: 1.25 }, uScale: dotScale },
    });
    disposables.push(geo, mat);
    report.add(new Points(geo, mat));
    // Outline at the base so the layer's height reads against the mast.
    const ring: Vector3[] = [];
    for (let k = 0; k <= 96; k += 1) ring.push(new Vector3(Math.cos((k / 96) * Math.PI * 2) * layerRadius, y, Math.sin((k / 96) * Math.PI * 2) * layerRadius));
    line(ring, palette.cloudRim, true, 0.7);
    const kind = layer.convective === "CB" ? " · cumulonimbus" : layer.convective === "TCU" ? " · towering cumulus" : "";
    addLabel(`${coverLabel(layer.cover)} ${layer.baseFt.toLocaleString("en-GB")} ft`, new Vector3(), "cloud", kind ? kind.slice(3) : undefined, { r: layerRadius, y, offsetDeg: -115 });
    return y;
  };

  const build = () => {
    for (const d of disposables.splice(0)) d.dispose();
    report.clear();
    labels.replaceChildren();
    labelList = [];

    let top = 2.4;
    const sky = data.sky;
    if (sky.kind === "layers") {
      sky.layers.forEach((layer, i) => { top = Math.max(top, cloudLayer(layer, i, radius * 0.62) + 0.8); });
    } else if (sky.kind === "vertical-visibility") {
      const y = (sky.ft ?? 100) * FT_TO_KM * V_EXAGGERATION;
      cloudLayer({ cover: "OVC", baseFt: sky.ft ?? 100, convective: null }, 0, radius * 0.62);
      labelList.at(-1)!.el.firstChild!.textContent = sky.ft === null ? "Sky obscured" : `Sky obscured · vertical visibility ${sky.ft.toLocaleString("en-GB")} ft`;
      top = Math.max(top, y + 0.8);
    } else {
      addLabel(sky.kind === "clear" ? (sky.code === "CAVOK" ? "CAVOK · no significant cloud" : "No significant cloud reported") : "Cloud not reported", new Vector3(0, 2.6, 0), "mute");
    }
    columnTop = top;

    // Mast through the column, from the airport up to the highest drawn layer.
    line([new Vector3(0, 0, 0), new Vector3(0, top, 0)], palette.mast, false, 0.7);
    const foot: Vector3[] = [];
    for (let k = 0; k <= 32; k += 1) foot.push(new Vector3(Math.cos((k / 32) * Math.PI * 2) * 0.45, 0.06, Math.sin((k / 32) * Math.PI * 2) * 0.45));
    line(foot, palette.obs);
    const calmOrVariable = data.windKmh === 0 ? " · wind calm" : data.windKmh !== null && (data.windVariable || data.windFromDeg === null) ? " · wind variable" : "";
    addLabel("VNKT", new Vector3(0, 0, 0), "obs", `${Math.round(data.airportElevM).toLocaleString("en-GB")} m${calmOrVariable}`);

    // Visibility: a ring draped over the ground at the reported distance.
    if (data.visibilityM !== null && data.visibilityM > 0) {
      const r = Math.min(data.visibilityM / 1000, radius * 0.96);
      const ring: Vector3[] = [];
      for (let k = 0; k <= 160; k += 1) {
        const a = (k / 160) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        ring.push(new Vector3(x, yOf(sampleHeight(x, z)) + 0.07, z));
      }
      line(ring, palette.obs, true, 0.9);
      const km = data.visibilityM / 1000;
      const text = data.visibilityCapped ? `Visibility ${km.toFixed(0)} km or more` : `Visibility ${km < 5 ? km.toFixed(1) : km.toFixed(0)} km`;
      addLabel(text, new Vector3(), "obs is-detail", undefined, { r, y: 0.25, offsetDeg: 55, drape: true });
    }

    // Wind: blows toward bearing + 180°. Length is fixed; the label carries the speed.
    if (data.windKmh !== null && data.windKmh > 0 && !data.windVariable && data.windFromDeg !== null) {
      const b = (data.windFromDeg + 180) * RAD;
      const dir = new Vector3(Math.sin(b), 0, -Math.cos(b));
      const side = new Vector3(-dir.z, 0, dir.x);
      const h = 0.9;
      const tail = dir.clone().multiplyScalar(-4.5).setY(h);
      const tip = dir.clone().multiplyScalar(4.5).setY(h);
      line([tail, tip], palette.obs);
      line([tip.clone().addScaledVector(dir, -0.9).addScaledVector(side, 0.55), tip, tip.clone().addScaledVector(dir, -0.9).addScaledVector(side, -0.55)], palette.obs);
      addLabel(`Wind ${Math.round(data.windKmh)} km/h`, tip.clone().setY(h + 0.2), "obs is-detail", `from the ${cardinal(data.windFromDeg)}`);
    }

    addLabel("N", new Vector3(0, yOf(sampleHeight(0, -radius * 0.9)) + 0.4, -radius * 0.9), "compass");

    // Sun direction for shading. Below the horizon, fall back to the cartographic NW light.
    const sunUp = data.sun.elevationDeg > 0;
    const az = (sunUp ? data.sun.azimuthDeg : 315) * RAD;
    const el = Math.max(sunUp ? data.sun.elevationDeg : 35, 12) * RAD;
    (terrainMat.uniforms.uSun.value as Vector3).set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  };

  // ---- Camera ----------------------------------------------------------------------------
  const view = { bearing: DEFAULT_BEARING, elev: 27, dist: FRAME, scrollElev: 27 };
  let width = 1;
  let height = 1;
  const fitDistance = () => {
    const aspect = width / height;
    const vfov = camera.fov * RAD;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    return Math.max((radius * 1.02) / Math.tan(hfov / 2), (radius * 0.9) / Math.tan(vfov / 2));
  };
  const placeCamera = () => {
    const target = new Vector3(0, Math.min(columnTop * 0.32, 3.5), 0);
    // Wide stages show the whole valley; narrow ones crop to its floor.
    const d = fitDistance() * view.dist * (width / height >= 1.6 ? 1 : 0.8);
    const b = view.bearing * RAD;
    const e = view.elev * RAD;
    camera.position.set(target.x + d * Math.cos(e) * Math.sin(b), target.y + d * Math.sin(e), target.z - d * Math.cos(e) * Math.cos(b));
    camera.lookAt(target);
  };

  // ---- Rendering -------------------------------------------------------------------------
  let visible = true;
  let frame = 0;
  let dirty = true;
  const projected = new Vector3();
  const render = () => {
    frame = 0;
    if (!visible) { dirty = true; return; }
    dirty = false;
    placeCamera();
    renderer.render(scene, camera);
    for (const { el, pos, ring } of labelList) {
      if (ring) {
        const a = (view.bearing + ring.offsetDeg) * RAD;
        const x = Math.sin(a) * ring.r;
        const z = -Math.cos(a) * ring.r;
        pos.set(x, (ring.drape ? yOf(sampleHeight(x, z)) : 0) + ring.y + 0.15, z);
      }
      projected.copy(pos).project(camera);
      const hidden = projected.z > 1 || Math.abs(projected.x) > 1.05 || Math.abs(projected.y) > 1.05;
      el.style.visibility = hidden ? "hidden" : "visible";
      el.style.transform = `translate3d(${((projected.x + 1) / 2) * width}px, ${((1 - projected.y) / 2) * height}px, 0)`;
    }
  };
  const requestRender = () => { if (!frame) frame = requestAnimationFrame(render); };

  // Tweens (intro, button turns) and drag inertia drive frames only while they run.
  let tween: { from: typeof view; to: Partial<typeof view>; start: number; dur: number } | null = null;
  let velocity = 0;
  let loop = 0;
  const tick = (now: number) => {
    loop = 0;
    let active = false;
    if (tween) {
      const t = Math.min(1, (now - tween.start) / tween.dur);
      const k = easeOut(t);
      for (const key of Object.keys(tween.to) as Array<keyof typeof view>) {
        view[key] = tween.from[key] + ((tween.to[key] ?? tween.from[key]) - tween.from[key]) * k;
      }
      terrainMat.uniforms.uReveal.value = Math.max(terrainMat.uniforms.uReveal.value as number, tween.dur > 1000 ? 0.15 + 1.1 * k : 1.2);
      if (t >= 1) tween = null; else active = true;
    }
    if (Math.abs(velocity) > 0.01) {
      view.bearing += velocity;
      velocity *= 0.92;
      active = true;
    }
    render();
    if (active) loop = requestAnimationFrame(tick);
  };
  const startLoop = () => { if (!loop) loop = requestAnimationFrame(tick); };
  const animateTo = (to: Partial<typeof view>, dur: number) => {
    if (reducedMotion) { Object.assign(view, to); requestRender(); return; }
    tween = { from: { ...view }, to, start: performance.now(), dur };
    startLoop();
  };

  // ---- Inputs ----------------------------------------------------------------------------
  let drag: { x: number; t: number } | null = null;
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, t: performance.now() };
    velocity = 0;
    tween = null;
    canvas.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const now = performance.now();
    view.bearing -= dx * 0.35;
    velocity = reducedMotion ? 0 : (-dx * 0.35) / Math.max(1, (now - drag.t) / 16.7);
    drag = { x: e.clientX, t: now };
    requestRender();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag) return;
    drag = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (!reducedMotion) startLoop();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);

  // Scroll tilts the camera from a high oblique to a lower one as the section passes.
  let scrollQueued = false;
  const onScroll = () => {
    if (reducedMotion || scrollQueued || !visible) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      const r = host.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight - r.top) / (window.innerHeight + r.height)));
      const next = 36 - 16 * p;
      if (!tween) view.elev = next;
      view.scrollElev = next;
      requestRender();
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && dirty) requestRender();
  });
  io.observe(host);

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    renderer.setSize(width, height, false);
    // Dots are sized in kilometres: pixels per unit at depth 1.
    dotScale.value = (height * renderer.getPixelRatio()) / 2 / Math.tan((camera.fov * RAD) / 2);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  const applyTheme = () => {
    palette = readPalette(host);
    renderer.setClearColor(palette.bg);
    const u = terrainMat.uniforms;
    (u.uBg.value as Color).copy(palette.bg);
    (u.uLow.value as Color).copy(palette.low);
    (u.uHigh.value as Color).copy(palette.high);
    (u.uContour.value as Color).copy(palette.contour);
    build();
    requestRender();
  };
  const mo = new MutationObserver(() => requestAnimationFrame(applyTheme));
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  const onLost = (e: Event) => { e.preventDefault(); opts.onContextLost(); };
  canvas.addEventListener("webglcontextlost", onLost);

  // ---- Start ---------------------------------------------------------------------------
  renderer.setClearColor(palette.bg);
  build();
  resize();
  onScroll();
  view.elev = view.scrollElev;
  if (opts.playIntro && !reducedMotion) {
    // First view per visit: the valley surveys outward from the airport while the camera settles.
    terrainMat.uniforms.uReveal.value = 0.15;
    labels.dataset.reveal = "";
    view.dist = FRAME * 1.3;
    view.bearing = DEFAULT_BEARING - 28;
    const elev = view.elev;
    view.elev = elev + 14;
    tween = { from: { ...view }, to: { dist: FRAME, bearing: DEFAULT_BEARING, elev }, start: performance.now(), dur: 1600 };
    startLoop();
    window.setTimeout(() => { delete labels.dataset.reveal; }, 1900);
  } else {
    requestRender();
  }

  return {
    update(next) { data = next; build(); requestRender(); },
    turn(delta) { animateTo({ bearing: view.bearing + delta }, 320); },
    reset() { animateTo({ bearing: DEFAULT_BEARING + 360 * Math.round((view.bearing - DEFAULT_BEARING) / 360), dist: FRAME, elev: view.scrollElev }, 420); },
    dispose() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(loop);
      window.removeEventListener("scroll", onScroll);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("webglcontextlost", onLost);
      io.disconnect();
      ro.disconnect();
      mo.disconnect();
      for (const d of disposables.splice(0)) d.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      renderer.dispose();
      labels.replaceChildren();
    },
  };
}
