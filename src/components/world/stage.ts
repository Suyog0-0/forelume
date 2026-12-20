/**
 * One renderer for the whole site. It owns the camera, the frame loop, labels and input;
 * each page supplies an environment. Changing page fills the view with mist, swaps the
 * environment inside it, and settles the camera as the mist clears.
 *
 * An environment is built, compiled and drawn once before anyone sees it: pending → building → installed. Whatever was
 * there before stays up until then, and the opening movement runs on its own clock, which only starts after that frame.
 *
 * Frames run only while the stage is on screen, the tab is visible, and motion is allowed.
 * With motion reduced or paused, it renders on demand.
 */
import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { PageId } from "../../pages";
import { disposeTree, NOISE, RAD, readPalette, type Palette } from "./kit";

export interface Pose {
  bearing: number; elev: number; dist: number; target: Vector3;
  /** Which side of a wide screen the scene keeps to: 1 right (default), -1 left, 0 centred. */
  side?: number;
  /** Free band in px on narrow screens, when the page knows it better than the stage can measure. */
  band?: { top: number; bottom: number };
  /** How closely the camera follows its pose, 1 by default. Flown paths are followed tightly, or it would cut their corners. */
  grip?: number;
  /** How much of the idle sway is left, 1 by default. A view from a few metres up cannot take all of it. */
  sway?: number;
  /** A camera carried by something that moves: exact, not followed. `hold` is how much of it there is, 0 to 1. */
  rig?: { eye: Vector3; turn: Quaternion; near: number; hold: number };
  /** Vertical field of view in degrees, when a place wants a longer lens than the usual one. */
  lens?: number;
}
/** Where the text stands, so the scene can gather haze behind it: how far in it is on each side of a wide screen, or the px it reaches down from the top and up from the bottom of a narrow one. */
export interface Haze { left?: number; right?: number; top?: number; bottom?: number }
/** Something a visitor can select. `body` is the same wording the page uses. */
export interface Inspect { id: string; title: string; body: string; zoom?: number; elev?: number; bearing?: number }
export interface LabelOpts { text: string; sub?: string; kind?: "obs" | "fc" | "mute" | "plain" | "ok" | "warn" | "danger"; at: Vector3 | (() => Vector3); inspect?: Inspect; minor?: boolean; /** The moving readout: outranks fixed labels, never one in use. */ lead?: boolean; /** Absent, for everyone, while this is false. */ when?: () => boolean }
export interface LabelHandle { set(text: string, sub?: string): void }

export interface EnvContext {
  palette: Palette;
  /** Pixels per world unit at depth 1; shared by every point-sprite material. */
  pointScale: { value: number };
  resolution: { value: Vector2 };
  label(o: LabelOpts): LabelHandle;
  /** Bearing the camera is at now, for labels that keep to the viewer's side. */
  bearing(): number;
  renderer: WebGLRenderer;
  /** The stage's two lights. An environment with its own time of day sets them; a page change puts them back. */
  sun: DirectionalLight;
  fill: HemisphereLight;
}

export interface Environment {
  group: Group;
  /** Radius of the sphere the camera should frame. */
  radius: number;
  /** Base camera for a scroll position 0 (top) to 1 (stage scrolled away). `dist` is in units of the framing distance, which is `unit` long. */
  pose(scroll: number, narrow: boolean, unit: number): Pose;
  /** t is seconds of motion (it stops when motion is paused); hold eases to 1 while something is being inspected. */
  frame(t: number, dt: number, hold: number): void;
  backdrop?: string;
  /** 0–1 position from the page's scrubber; null returns to automatic. */
  scrub?(value: number | null): void;
  /** The environment follows the whole page instead of one screen of it. */
  journey?: boolean;
  /** Ground height, so the camera never goes under it. */
  ground?(x: number, z: number): number;
  /** Draws the scene itself instead of the stage's plain pass. */
  draw?(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void;
  /** Compiles what `draw` uses. Without it the stage compiles the plain pass. */
  warm?(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Promise<unknown>;
  /** The colour haze takes here and now; the page's own when absent. */
  air?(out: Color): Color;
  /** What to list beside the view, in reading order; everything that can be inspected when absent. */
  index?: IndexItem[];
  dispose?(): void;
  /** The line of sight under the pointer, or null when it has left. */
  point?(eye: Vector3 | null, ray?: Vector3): void;
}
/** One row of the list beside the view: the same words its label carries in the scene. */
export interface IndexItem { id: string; text: string; sub: string; kind: string }
export type EnvFactory = (ctx: EnvContext) => Environment;

export interface Stage {
  show(id: PageId, factory: EnvFactory): void;
  /** Rebuild the environment in place, e.g. when its data changed. */
  refresh(id: PageId, factory: EnvFactory): void;
  /** Fill with mist and wait there: the next page has no data yet. */
  veil(): void;
  turn(deg: number): void;
  reset(): void;
  select(id: string | null): void;
  scrub(value: number | null): void;
  setMotion(on: boolean): void;
  /** Something the environment reads has changed. */
  nudge(): void;
  /** Lets the first view start its opening movement. It stands at the beginning of it until then. */
  open(): void;
  dispose(): void;
}

const FOV = 30;
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0), head = new Quaternion(), nod = new Quaternion();
const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);

const MIST_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uMist, uTime, uAspect; varying vec2 vUv;
  ${NOISE}
  void main() {
    float n = fbm(vec2(vUv.x * uAspect, vUv.y) * 2.6 + vec2(uTime * 0.25, uTime * 0.06));
    float a = smoothstep(n - 0.22, n + 0.22, uMist * 1.5 - 0.25);
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const HAZE_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform vec2 uSide, uReach; uniform float uPanel, uTime, uAspect, uHeight; varying vec2 vUv;
  ${NOISE}
  void main() {
    // Across a wide screen: full behind the words, then thinning over half as much again. Most of the view has none, and costs nothing.
    vec2 x = vec2(vUv.x, 1.0 - vUv.x) / uPanel + (1.0 - uSide) * 1.7, yy = vec2(1.0 - vUv.y, vUv.y) * uHeight - uReach;
    if ((x.x > 1.82 || uSide.x < 0.001) && (x.y > 1.82 || uSide.y < 0.001) && (yy.x > 64.0 || uReach.x < 1.0) && (yy.y > 64.0 || uReach.y < 1.0)) discard;
    float n = fbm(vec2(vUv.x * uAspect, vUv.y) * 2.1 + vec2(uTime * 0.02, uTime * 0.008)) - 0.5;
    vec2 a = (1.0 - smoothstep(0.8, 1.6, x + n * 0.42)) * step(0.001, uSide);
    // On a narrow one: down from the top, or up from the bottom.
    vec2 b = (1.0 - smoothstep(-34.0, 44.0, yy + n * 40.0)) * step(1.0, uReach);
    gl_FragColor = vec4(uColor, max(max(a.x, a.y) * 0.93, max(b.x, b.y) * 0.96));
    #include <colorspace_fragment>
  }
`;

export function createStage(o: {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  labels: HTMLElement;
  motion: boolean;
  onSelect: (item: Inspect | null) => void;
  onBackdrop: (name: string) => void;
  onLost: () => void;
  onFrame: (wide: boolean) => Haze | null;
  /** The first view has been drawn, complete, and is waiting at the start of its opening. */
  onDrawn: () => void;
  onIndex: (items: IndexItem[]) => void;
}): Stage {
  const { canvas, host, labels } = o;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "default" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.autoClear = false;
  const maxRatio = Math.min(window.devicePixelRatio || 1, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 1.75);
  let ratio = maxRatio;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 900);
  const hemi = new HemisphereLight(0xffffff, 0x999999, 1);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.position.set(-9, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 50 });
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0015;
  scene.add(hemi, sun);

  const mistMat = new ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: MIST_FRAG, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uColor: { value: null }, uMist: { value: 1 }, uTime: { value: 0 }, uAspect: { value: 1 } },
  });
  const mistScene = new Scene();
  mistScene.add(new Mesh(new PlaneGeometry(2, 2), mistMat));
  const mistCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Haze gathered where the text stands. It is the scene's own air, with no edge to it, rather than a box laid on top.
  const hazeMat = new ShaderMaterial({
    vertexShader: mistMat.vertexShader, fragmentShader: HAZE_FRAG, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uColor: { value: new Color() }, uSide: { value: new Vector2() }, uReach: { value: new Vector2() }, uPanel: { value: 0.36 }, uTime: { value: 0 }, uAspect: { value: 1 }, uHeight: { value: 1 } },
  });
  const hazeScene = new Scene();
  hazeScene.add(new Mesh(new PlaneGeometry(2, 2), hazeMat));
  let haze: Haze | null = null;

  let palette = readPalette();
  const applyPalette = () => {
    palette = readPalette();
    mistMat.uniforms.uColor.value = palette.bg;
    hemi.intensity = palette.dark ? 1.1 : 1.75;
    hemi.groundColor.set(palette.dark ? "#1a2230" : "#cfc6b5");
    hemi.color.set(palette.dark ? "#aebdd2" : "#ffffff");
    sun.intensity = palette.dark ? 2.1 : 2.2;
    sun.color.set(palette.dark ? "#dbe6f5" : "#fff6e6");
    sun.position.set(-9, 16, 10);
  };
  applyPalette();

  // ---- Labels ----------------------------------------------------------------------------
  interface Label { el: HTMLElement; at: Vector3 | (() => Vector3); inspect?: Inspect; minor: boolean; lead: boolean; when?: () => boolean; gone: boolean; w: number; h: number; shown: boolean }
  let items: Label[] = [];
  let set_: HTMLElement = document.createElement("div");
  const measure = (l: Label) => { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; };
  const addLabel = (l: LabelOpts): LabelHandle => {
    const el = document.createElement(l.inspect ? "button" : "span");
    el.className = `world-label is-${l.kind ?? "plain"}`;
    const text = document.createElement("b");
    const sub = document.createElement("small");
    el.append(text, sub);
    const item: Label = { el, at: l.at, inspect: l.inspect, minor: Boolean(l.minor), lead: Boolean(l.lead), when: l.when, gone: false, w: 0, h: 0, shown: true };
    const set = (t: string, s = "") => {
      if (text.textContent === t && sub.textContent === s) return;
      text.textContent = t;
      sub.textContent = s;
      item.w = 0;
    };
    if (el instanceof HTMLButtonElement && l.inspect) {
      const target = l.inspect;
      el.type = "button";
      el.setAttribute("aria-pressed", "false");
      el.addEventListener("click", () => select(selected === target.id ? null : target.id));
    } else {
      el.setAttribute("aria-hidden", "true");
    }
    set(l.text, l.sub);
    building.set.append(el);
    building.items.push(item);
    return { set };
  };
  /** Labels of the environment being built now. They join the page when it does. */
  let building: { items: Label[]; set: HTMLElement } = { items, set: set_ };

  // ---- Environment -------------------------------------------------------------------------
  let env: Environment | null = null;
  let envId: PageId | null = null;
  let pending: { id: PageId; factory: EnvFactory } | null = null;
  let factoryNow: EnvFactory | null = null;
  /** Counts builds, so one that was overtaken while compiling can tell. */
  let build = 0;
  /** What is being built at this moment. `fresh` is a new view, not the same one with newer data. */
  let coming: { id: PageId; factory: EnvFactory; fresh: boolean } | null = null;
  const giveUp = () => { build += 1; coming = null; };
  const pointScale = { value: 600 };
  const resolution = { value: new Vector2(1, 1) };
  const ctx: EnvContext = { get palette() { return palette; }, pointScale, resolution, label: addLabel, bearing: () => cam.bearing, renderer, sun, fill: hemi };

  interface Built { env: Environment; items: Label[]; set: HTMLElement; id: PageId; factory: EnvFactory }
  const make = (id: PageId, factory: EnvFactory): Built => {
    applyPalette();
    building = { items: [], set: document.createElement("div") };
    building.set.className = "world-label-set";
    return { env: factory(ctx), items: building.items, set: building.set, id, factory };
  };
  const discard = (e: Environment) => { disposeTree(e.group); e.dispose?.(); };

  /** Puts a finished environment in place of the last one. `fresh` is a new view, not the same one with newer data or colours. */
  const install = (next: Built, fresh: boolean) => {
    const keep = fresh ? null : selected;
    const focused = document.activeElement instanceof HTMLElement && labels.contains(document.activeElement) ? document.activeElement.textContent : null;
    const old = env;
    env = next.env; envId = next.id; factoryNow = next.factory; items = next.items; set_ = next.set;
    labels.replaceChildren(set_);
    scene.add(env.group);
    if (scrubbed !== null) env.scrub?.(scrubbed);
    if (fresh) { yaw = 0; spin = 0; opening = motion ? 0 : 1; }
    onScroll();
    o.onBackdrop(env.backdrop ?? "");
    o.onIndex(env.journey ? [] : env.index ?? items.flatMap((l) => (l.inspect ? [{ id: l.inspect.id, text: l.el.children[0].textContent ?? "", sub: l.el.children[1].textContent ?? "", kind: l.el.className.replace(/.*is-/, "") }] : [])));
    // A data refresh must not drop what someone was reading or had focused.
    select(keep && items.some((i) => i.inspect?.id === keep) ? keep : null);
    if (focused) items.find((i) => i.el.textContent === focused)?.el.focus({ preventScroll: true });
    // The old one's programs are let go only now: the new one shares most of them, and would otherwise compile them all again.
    if (old) { discard(old); }
    if (fresh) { measureClear(); moveCamera(1, t, true); moveCamera(1, t, true); }
  };

  /** Builds out of sight, compiles without blocking where the browser can, then installs and draws. */
  const prepare = async (next: { id: PageId; factory: EnvFactory }, fresh: boolean) => {
    const mine = (build += 1);
    coming = { ...next, fresh };
    let built: Built | null = null;
    try {
      built = make(next.id, next.factory);
      const { env: e } = built, stand = new Scene();
      // Compiled against the stage's own lights, as they decide which program a material needs.
      stand.add(e.group, hemi.clone(), sun.clone());
      await (e.warm ? e.warm(renderer, stand, camera) : renderer.compileAsync(stand, camera));
    } catch (error) {
      if (!built) { coming = null; throw error; }
      // Compiling ahead is only a head start; drawing will compile what is missing.
    }
    if (mine !== build || raf === -1) { discard(built.env); return; }
    coming = null;
    install(built, fresh);
    if (!drawn && !opened) mist = 0; // the page's own cover is still up: one veil is enough
    draw(0);
    if (!drawn) { drawn = true; o.onDrawn(); }
    wake();
  };

  // ---- Camera ------------------------------------------------------------------------------
  const cam = { bearing: 200, elev: 20, dist: 1, target: new Vector3(), shiftX: 0, shiftY: 0 };
  let bank = 0;
  /** Where the pointer is over the stage, -1 to 1, and where the view has leaned to. */
  const lean = { x: 0, y: 0, atX: 0, atY: 0 };
  let touchedAt = 0;
  let yaw = 0;
  let spin = 0;
  /** The opening movement, 0 to 1: each new view starts a little further back and higher, and comes down to its place. */
  let opening = 1;
  /** The very first one waits for the page to lift its own cover. */
  let opened = false;
  let drawn = false;
  let selected: string | null = null;
  let scrubbed: number | null = null;
  let scroll = 0;
  let width = 1;
  let height = 1;

  const select = (id: string | null) => {
    if (selected === id && id !== null) return;
    selected = id;
    const item = items.find((i) => i.inspect?.id === id)?.inspect ?? null;
    for (const i of items) if (i.inspect) i.el.setAttribute("aria-pressed", String(i.inspect.id === id));
    o.onSelect(item);
    wake();
  };

  const placeOf = (l: Label) => (typeof l.at === "function" ? l.at() : l.at);
  // A phone on its side has room beside the text, not above it.
  const wide = () => width >= 1000 || (width >= 640 && window.innerHeight <= 520);
  // On narrow screens the scene sits between the page text above it and the controls below.
  const clear = { top: 0, bottom: 1 };
  /** Share of a wide screen the text panel covers; the scene is framed in what is left. */
  let panel = 0.36;
  const measureClear = () => {
    const top = host.getBoundingClientRect().top;
    const text = [...document.querySelectorAll(".stage-copy [data-world-avoid]")].map((el) => el.getBoundingClientRect().bottom + window.scrollY - host.offsetTop);
    const foot = host.querySelector(".world-foot"), covered = (host.querySelector<HTMLElement>(".world-scrim")?.offsetWidth ?? 0) / width;
    panel = covered > 0.1 && covered < 0.7 ? covered : 0.36;
    clear.bottom = foot ? foot.getBoundingClientRect().top - top : height;
    clear.top = Math.min(clear.bottom - 160, Math.max(0, ...text));
  };
  let band: { top: number; bottom: number } | null = null;
  const framing = (radius: number) => {
    const w = wide() ? width * (0.98 - panel) : width * 0.98;
    const h = wide() ? height * 0.94 : band ? band.bottom - band.top : Math.max(height * 0.42, clear.bottom - clear.top);
    const perPx = Math.tan((FOV * RAD) / 2) / (height / 2);
    return radius / Math.min((w / 2) * perPx, (h / 2) * perPx);
  };

  /** Moves the camera toward where it should be. Returns true while it still has somewhere to go. */
  const moveCamera = (dt: number, t: number, snap: boolean): boolean => {
    if (!env) return false;
    const pose = env.pose(scroll, !wide(), framing(env.radius));
    band = pose.band ?? null;
    if (Math.abs(spin) > 0.005) { yaw += spin * dt * 60; spin *= Math.exp(-4.5 * dt); } else spin = 0;
    // A slow breath, two unrelated periods so it never reads as a loop.
    const sway = pose.sway ?? 1;
    let bearing = pose.bearing + yaw + (Math.sin(t * 0.11) * 3.2 + Math.sin(t * 0.043) * 2.2) * sway;
    let elev = pose.elev + Math.sin(t * 0.083) * 0.9 * sway;
    let dist = pose.dist * framing(env.radius);
    let target = pose.target;
    const focus = items.find((i) => i.inspect && i.inspect.id === selected);
    if (focus?.inspect) {
      target = placeOf(focus).clone().lerp(pose.target, 0.35);
      dist *= focus.inspect.zoom ?? 0.6;
      elev = focus.inspect.elev ?? elev;
      if (focus.inspect.bearing !== undefined) bearing = focus.inspect.bearing + yaw;
    }
    haze = o.onFrame(wide());
    if (env.journey) {
      // A dragged view drifts back to the composed one by itself, so there is nothing to reset.
      if (!dragging && !selected && performance.now() - touchedAt > 2200) yaw *= Math.exp(-0.9 * dt);
      const still = !motion || selected !== null;
      lean.atX = damp(lean.atX, still ? 0 : lean.x, 2.2, dt); lean.atY = damp(lean.atY, still ? 0 : lean.y, 2.2, dt);
      bearing += lean.atX * 3 * sway; elev += lean.atY * 1.3 * sway;
    }
    const free = band ?? clear;
    const shiftX = wide() ? -width * (panel / 2) * (pose.side ?? 1) : 0;
    const shiftY = (wide() ? -height * 0.02 : height / 2 - (free.top + free.bottom) / 2) + scroll * height * 0.2;
    // Each part of the camera has its own weight: it turns first, then closes in, and settles last.
    const k = snap ? 1e6 : (env.journey && selected === null ? 0.95 : 1) * (pose.grip ?? 1);
    const before = cam.bearing + cam.elev + cam.dist + cam.shiftX + cam.shiftY + cam.target.x + cam.target.y + cam.target.z;
    const was = cam.bearing;
    cam.bearing = damp(cam.bearing, bearing, 4.2 * k, dt);
    // It leans into a turn, a degree or so, like anything that flies.
    bank = env.journey && motion && !snap && dt > 0 ? damp(bank, Math.max(-1.6, Math.min(1.6, ((cam.bearing - was) / dt) * 0.035)), 2.5, dt) : 0;
    cam.elev = damp(cam.elev, elev, 4.2 * k, dt);
    cam.dist = damp(cam.dist, dist, 3.2 * k, dt);
    cam.shiftX = damp(cam.shiftX, shiftX, 4.2 * k, dt);
    cam.shiftY = damp(cam.shiftY, shiftY, 7 * k, dt);
    cam.target.set(damp(cam.target.x, target.x, 4.2 * k, dt), damp(cam.target.y, target.y, 4.2 * k, dt), damp(cam.target.z, target.z, 4.2 * k, dt));
    // What is left of the opening is added to the pose, never mixed into it, so it cannot leave a trace or be cut short.
    const still = 1 - opening, left = still * still * (3 - 2 * still);
    const b = (cam.bearing - 16 * left) * RAD;
    const e = (cam.elev + 8 * left) * RAD;
    const away = cam.dist * (1 + 0.3 * left);
    camera.position.set(cam.target.x + away * Math.cos(e) * Math.sin(b), cam.target.y + away * Math.sin(e), cam.target.z - away * Math.cos(e) * Math.cos(b));
    if (env.ground && !pose.rig) camera.position.y = Math.max(camera.position.y, env.ground(camera.position.x, camera.position.z));
    // Close to the ground the near plane comes closer too; from afar it stays out, which keeps depth exact at the horizon.
    const near = pose.rig?.near ?? Math.min(0.5, Math.max(0.0025, away * 0.03)), lens = pose.lens ?? FOV;
    if (Math.abs(near - camera.near) > camera.near * 0.04 || Math.abs(lens - camera.fov) > 0.005) { camera.near = near; camera.fov = lens; pointScale.value = (height * ratio) / 2 / Math.tan((lens * RAD) / 2); }
    camera.lookAt(cam.target);
    if (bank) camera.rotateZ(bank * RAD);
    if (pose.rig) {
      // Looking round from a carried camera turns the head, not the path.
      const { eye, turn, hold: held } = pose.rig;
      head.setFromAxisAngle(UP, -(yaw + (Math.sin(t * 0.11) * 3.2 + lean.atX * 14) * sway) * RAD).premultiply(turn).multiply(nod.setFromAxisAngle(RIGHT, -(Math.sin(t * 0.083) * 1.6 + lean.atY * 9) * sway * RAD));
      camera.position.lerp(eye, held); camera.quaternion.slerp(head, held);
    }
    camera.setViewOffset(width, height, cam.shiftX, cam.shiftY, width, height);
    const after = cam.bearing + cam.elev + cam.dist + cam.shiftX + cam.shiftY + cam.target.x + cam.target.y + cam.target.z;
    return Math.abs(after - before) > 0.0008 || spin !== 0;
  };

  // ---- Label layout ------------------------------------------------------------------------
  const projected = new Vector3();
  let avoid: DOMRect[] = [];
  let avoidAge = 99;
  const layoutLabels = () => {
    if ((avoidAge += 1) > (env?.journey ? 2 : 8)) {
      avoidAge = 0;
      measureClear();
      avoid = [...document.querySelectorAll("[data-world-avoid]")].filter((el) => !el.closest(".ch:not([data-active])")).map((el) => el.getBoundingClientRect());
    }
    const top = canvas.getBoundingClientRect().top;
    const placed: Array<[number, number, number, number]> = avoid.map((r) => [r.left - 6, r.top - top - 6, r.right + 6, r.bottom - top + 6]);
    const active = document.activeElement;
    const order = [...items].sort((a, b) => rank(b, active) - rank(a, active));
    for (const l of order) {
      const gone = l.when ? !l.when() : false;
      if (gone !== l.gone) { l.gone = gone; l.el.toggleAttribute("data-gone", gone); }
      if (gone) continue;
      if (!l.w) measure(l);
      projected.copy(placeOf(l)).project(camera);
      const x = ((projected.x + 1) / 2) * width;
      const y = ((1 - projected.y) / 2) * height;
      const box: [number, number, number, number] = [x - l.w / 2, y - l.h - 8, x + l.w / 2, y - 8];
      const off = projected.z > 1 || box[0] < 4 || box[2] > width - 4 || box[1] < 4 || box[3] > height - 4;
      const clash = placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1]);
      const show = !off && !clash && !(l.minor && width < 700) && mist < 0.35;
      if (show) placed.push([box[0] - 3, box[1] - 2, box[2] + 3, box[3] + 2]);
      if (show !== l.shown) { l.shown = show; l.el.toggleAttribute("data-off", !show); }
      l.el.style.transform = `translate3d(${box[0].toFixed(1)}px, ${box[1].toFixed(1)}px, 0)`;
    }
  };
  const rank = (l: Label, active: Element | null) => (l.el === active || l.inspect?.id === selected ? 4 : 0) + (l.lead ? 3 : 0) + (l.inspect ? 2 : 0) + (l.minor ? -1 : 0);

  // ---- Loop --------------------------------------------------------------------------------
  let motion = o.motion;
  let onScreen = true;
  let raf = 0;
  let last = 0;
  let t = 0;
  let hold = 0;
  let mist = 1;
  let veiled = true;
  let slow = 0;
  let frames = 0;
  let pointerOver = false;
  let dragging: { x: number; at: number } | null = null;

  const tick = (now: number) => {
    raf = 0;
    if (!onScreen || document.hidden) { last = 0; return; }
    const raw = last ? (now - last) / 1000 : 1 / 60;
    const dt = Math.min(0.15, raw);
    last = now;
    const animate = motion;
    if (animate) t += dt;

    // Mist: thickens until the old environment is out of sight, and clears only once the new one has been drawn.
    if (pending && !coming && (!env || mist >= 1 || !animate)) {
      const next = pending;
      pending = null;
      void prepare(next, true).catch(o.onLost);
    }
    const covered = pending !== null || veiled || coming?.fresh === true;
    if (!opened) mist = veiled || !env ? 1 : 0; // the page's own cover is still up: one veil is enough
    else if (animate) mist = covered ? Math.min(1, mist + dt / 0.34) : Math.max(0, mist - dt / 0.95);
    else mist = covered ? 1 : 0;
    // Counted in frames shown, so a stall holds the opening rather than skipping it.
    if (opened && !covered && opening < 1) opening = animate ? Math.min(1, opening + Math.min(dt, 1 / 24) / 2.4) : 1;

    const reading = pointerOver || selected !== null || (document.activeElement !== null && labels.contains(document.activeElement));
    hold = animate ? damp(hold, reading ? 1 : 0, 5, dt) : 0;
    const moving = draw(dt);

    // Step resolution down if this device cannot keep up. It never steps back up, so it can't oscillate.
    if (animate && opened && raw < 0.25 && (frames += 1) > 40) {
      // A slow frame counts for more than a quick one: one dropped in nine already reads as lag.
      slow = raw > 1 / 42 ? slow + 8 : Math.max(0, slow - 1);
      if (slow > 60 && ratio > 0.8) { ratio = Math.max(0.8, ratio * 0.85); slow = 0; resize(); }
    }
    if (animate || moving || pending || mist > 0 || opening < 1) wake();
    else last = 0;
  };
  /** One frame, now. Returns true while the camera still has somewhere to go. */
  const draw = (dt: number): boolean => {
    env?.frame(t, motion ? dt : 0, hold);
    const moving = moveCamera(dt, t, dt > 0 && !motion && !dragging);
    if (env?.draw) env.draw(renderer, scene, camera);
    else { renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera); }
    if (haze && env) {
      const u = hazeMat.uniforms;
      (u.uSide.value as Vector2).set(haze.left ?? 0, haze.right ?? 0); (u.uReach.value as Vector2).set(haze.top ?? 0, haze.bottom ?? 0);
      u.uPanel.value = panel; u.uTime.value = t;
      const c = u.uColor.value as Color;
      if (env.air) env.air(c); else c.copy(palette.bg);
      renderer.render(hazeScene, mistCamera);
    }
    if (mist > 0) {
      mistMat.uniforms.uMist.value = mist;
      mistMat.uniforms.uTime.value = t;
      renderer.render(mistScene, mistCamera);
    }
    layoutLabels();
    return moving;
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

  // ---- Input -------------------------------------------------------------------------------
  const ray = new Vector3();
  const pointAt = (e: PointerEvent) => {
    if (!env?.point) return;
    const r = canvas.getBoundingClientRect();
    ray.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(camera).sub(camera.position);
    env.point(camera.position, ray);
    wake();
  };
  const onLeave = (e: PointerEvent) => { if (e.pointerType === "mouse") { env?.point?.(null); lean.x = lean.y = 0; } };
  const onDown = (e: PointerEvent) => {
    pointAt(e); dragging = { x: e.clientX, at: performance.now() }; spin = 0; canvas.setPointerCapture(e.pointerId); };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") { const b = canvas.getBoundingClientRect(); lean.x = ((e.clientX - b.left) / b.width) * 2 - 1; lean.y = ((e.clientY - b.top) / b.height) * 2 - 1; }
    if (!dragging) { pointAt(e); return; }
    const now = performance.now();
    const dx = (e.clientX - dragging.x) * -0.28;
    yaw += dx;
    spin = motion ? Math.max(-4, Math.min(4, dx / Math.max(1, (now - dragging.at) / 16.7))) : 0;
    dragging = { x: e.clientX, at: now };
    wake();
  };
  const onUp = (e: PointerEvent) => {
    if (dragging && performance.now() - dragging.at > 90) spin = 0;
    dragging = null;
    touchedAt = performance.now();
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    wake();
  };
  const onOver = (e: Event) => { pointerOver = e.type === "pointerover" && (e.target as Element).closest("button") !== null; };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && selected) select(null); };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointercancel", onUp);
  labels.addEventListener("pointerover", onOver);
  labels.addEventListener("pointerout", onOver);
  labels.addEventListener("focusin", wake);
  window.addEventListener("keydown", onKey);

  let lastY = window.scrollY;
  let selectedAt = 0;
  const onScroll = () => {
    if (env?.journey) {
      const moved = Math.abs(window.scrollY - lastY);
      lastY = window.scrollY;
      scroll = 0;
      // Scrolling on takes the camera back to its path, whatever was dragged or opened.
      yaw *= Math.exp(-moved / 450);
      if (selected === null) selectedAt = window.scrollY;
      else if (Math.abs(window.scrollY - selectedAt) > 80) select(null);
      const sheet = document.querySelector(".simple-page .sheet"); // not the next page's, while this scene is still leaving
      onScreen = !sheet || sheet.getBoundingClientRect().top > host.getBoundingClientRect().top + 1;
      if (onScreen) wake();
      return;
    }
    scroll = Math.min(1, Math.max(0, window.scrollY / Math.max(1, height)));
    const visible = scroll < 1;
    if (visible) wake();
    onScreen = visible;
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  const onVisibility = () => { if (!document.hidden) wake(); };
  document.addEventListener("visibilitychange", onVisibility);

  const resize = () => {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    pointScale.value = (height * ratio) / 2 / Math.tan((FOV * RAD) / 2);
    resolution.value.set(width, height);
    mistMat.uniforms.uAspect.value = hazeMat.uniforms.uAspect.value = width / height;
    hazeMat.uniforms.uHeight.value = height;
    for (const l of items) l.w = 0;
    wake();
  };
  // Resizing empties the canvas, so it is filled again before the browser can show it.
  const ro = new ResizeObserver(() => { if (host.clientWidth === width && host.clientHeight === height) return; resize(); onScroll(); avoidAge = 99; if (env && onScreen) { measureClear(); draw(0); } });
  ro.observe(host);

  const mo = new MutationObserver(() => {
    if (coming) { const again = coming; giveUp(); void prepare(again, again.fresh).catch(o.onLost); }
    // Built and drawn in one go, so the page and the scene change in the same frame. The programs are already there.
    if (envId && factoryNow && !pending && !coming) { install(make(envId, factoryNow), false); draw(0); }
    else applyPalette();
    wake();
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const onLost = (e: Event) => { e.preventDefault(); onScreen = false; o.onLost(); };
  canvas.addEventListener("webglcontextlost", onLost);

  resize();
  onScroll();

  return {
    veil() { onScreen = true; veiled = true; pending = null; if (coming) giveUp(); select(null); wake(); },
    show(id, factory) {
      onScreen = true;
      veiled = false;
      wake();
      if (pending?.id === id || coming?.id === id) return;
      scrubbed = null;
      if (coming) giveUp();
      // Coming straight back before the swap: just let the mist clear.
      pending = envId === id ? null : { id, factory };
    },
    refresh(id, factory) {
      if (pending?.id === id) pending = { id, factory };
      // Still being built: start over with the newer data, as nobody has seen the other.
      else if (coming?.id === id) { const { fresh } = coming; giveUp(); void prepare({ id, factory }, fresh).catch(o.onLost); }
      else if (envId === id && !pending && !coming) void prepare({ id, factory }, false).catch(o.onLost);
    },
    open() { opened = true; last = 0; wake(); },
    turn(deg) { spin = 0; yaw += deg; wake(); },
    reset() { spin = 0; yaw = 0; select(null); wake(); },
    select,
    scrub(value) { scrubbed = value; env?.scrub?.(value); wake(); },
    nudge() { if (onScreen) wake(); },
    setMotion(on) { motion = on; last = 0; wake(); },
    dispose() {
      cancelAnimationFrame(raf);
      raf = -1; // blocks any late wake()
      giveUp();
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("webglcontextlost", onLost);
      labels.removeEventListener("pointerover", onOver);
      labels.removeEventListener("pointerout", onOver);
      labels.removeEventListener("focusin", wake);
      if (env) { disposeTree(env.group); env.dispose?.(); }
      disposeTree(mistScene);
      sun.shadow.map?.dispose();
      renderer.dispose();
      labels.replaceChildren();
    },
  };
}
