/**
 * The aircraft of the Simple journey and the flight deck inside it: one model (scripts/models/aircraft.py), drawn after the
 * valley in metres about itself. The world is in kilometres, and a cabin cannot be drawn exactly beside a mountain range in one
 * depth buffer. Its camera is the valley's own, so the two always agree.
 * It carries no operator's marks: the dark tail and grey belly are a plain finish, not a livery. Its joints, control surfaces and paint
 * edges are worked out in the shader from where each point is on the airframe, so they stay sharp at any distance and need no textures. Its instruments show only what is true here: how this view is flying, where the airport is, and the airport's report.
 */
import {
  AdditiveBlending, BackSide, CanvasTexture, Color, DirectionalLight, DoubleSide, Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OrthographicCamera,
  PerspectiveCamera, PMREMGenerator, PointLight, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget, type BufferGeometry, type Object3D, type WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import modelUrl from "../../../assets/aircraft.glb?url";
import { ramp } from "../../../journey";
import type { Place } from "../../../flight";
import { SKY, type Light } from "./air";

const M = 0.001, RAD = Math.PI / 180;

let modelCache: Promise<Group> | null = null;
/** The model itself once it has come, so a scene rebuilt for new data or colours has its aircraft in the same frame. */
export let modelHere: Group | null = null;
/** Fetched once, after the opening view is up; a failure may be tried again. */
export function loadAircraft(): Promise<Group> {
  modelCache ??= new GLTFLoader().loadAsync(modelUrl).then((g) => (modelHere = g.scene)).catch((e: unknown) => { modelCache = null; throw e; });
  return modelCache;
}

/** What the screens may say. */
export interface DeckData { temp: string; wind: string; cloud: string; time: string }

type Finish = { color: string; rough: number; metal?: number; coat?: number; env?: number };
const FINISH: Record<string, Finish> = {
  paint: { color: "#dfe1e3", rough: 0.34, coat: 0.6 }, belly: { color: "#a7abb0", rough: 0.42, coat: 0.3 }, fin: { color: "#22344f", rough: 0.32, coat: 0.6 }, metal: { color: "#c3c6ca", rough: 0.26, metal: 0.9 },
  wing: { color: "#aeb3b8", rough: 0.44, metal: 0.15 }, dark: { color: "#15171a", rough: 0.62 }, tyre: { color: "#101012", rough: 0.9 }, port: { color: "#0b0f15", rough: 0.12 },
  liner: { color: "#8d8e8c", rough: 0.82, env: 0.6 }, trim: { color: "#5a5b5a", rough: 0.6, env: 0.8 }, panel: { color: "#4e5051", rough: 0.56, env: 0.8 }, shield: { color: "#232322", rough: 0.95, env: 0.4 },
  seat: { color: "#3b3936", rough: 0.9, env: 0.5 }, key: { color: "#c9c7c1", rough: 0.5 }, knob: { color: "#4c4d4d", rough: 0.4 }, lens: { color: "#0a1016", rough: 0.12 },
};
/** Where a point is on the airframe: `vAt` is x right, y up, z metres from the nose. Lines keep their width until they are finer than a pixel, then fade. */
const SKIN = /* glsl */ `
  varying vec3 vAt; uniform vec3 uTail;
  float seam(float d, float w) { float f = max(fwidth(d), 1e-5); return (1.0 - smoothstep(w, w + f, abs(d))) * min(1.0, w * 2.2 / f); }
  float past(float d) { return smoothstep(-0.5, 0.5, d / max(fwidth(d), 1e-5)); }`;
const PAINT = /* glsl */ `
  float side = abs(vAt.x), joint = 0.0;
  if (side < 2.3) {
    joint = max(seam(vAt.z - 1.12, 0.004), max(seam(vAt.z - 4.95, 0.004), max(seam(vAt.z - 8.5, 0.004), max(seam(vAt.z - 12.6, 0.004), seam(vAt.z - 16.9, 0.004)))));
    joint = max(joint, max(seam(vAt.z - 21.2, 0.004), max(seam(vAt.z - 25.0, 0.004), max(seam(vAt.z - 28.9, 0.004), seam(vAt.z - 33.2, 0.004)))));
    joint = max(joint, step(5.0, vAt.z) * max(seam(vAt.y - 5.28, 0.004), seam(vAt.y - 3.02, 0.004)));
    // The grey belly rises a little toward the tail; the dark of the fin comes down over the body in one sweep.
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.385, 0.41), past(2.62 + 0.0016 * pow(max(vAt.z - 20.0, 0.0), 2.4) - vAt.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, uTail, past(vAt.z - 27.1 - 0.42 * pow(max(5.9 - vAt.y, 0.0), 1.7)));
  } else joint = max(seam(vAt.z - 11.32, 0.005), max(seam(vAt.z - 12.72, 0.005), seam(vAt.y - 1.1, 0.004) * step(11.32, vAt.z)));
  diffuseColor.rgb *= 1.0 - 0.42 * joint;`;
const WING = /* glsl */ `
  float side = abs(vAt.x), lead, chord, cuts = 0.0;
  if (vAt.z < 27.0) {
    if (side < 6.3) { float k = (side - 1.9) / 4.4; lead = mix(11.9, 14.35, k); chord = mix(6.75, 3.95, k); } else if (side < 11.5) { float k = (side - 6.3) / 5.2; lead = mix(14.35, 17.1, k); chord = mix(3.95, 2.65, k); } else { float k = (side - 11.5) / 4.5; lead = mix(17.1, 19.45, k); chord = mix(2.65, 1.6, k); }
    float c = (vAt.z - lead) / chord, out_ = step(side, 16.1);
    cuts = max(seam((c - 0.15) * chord, 0.006), seam((c - 0.73) * chord, 0.007));
    cuts = max(cuts, step(0.73, c) * max(seam(side - 6.3, 0.008), max(seam(side - 11.6, 0.008), seam(side - 15.0, 0.008))));
    cuts = max(cuts, step(c, 0.15) * max(seam(side - 7.4, 0.006), max(seam(side - 10.3, 0.006), seam(side - 13.2, 0.006)))) * out_;
    cuts = max(cuts, step(0.5, c) * step(c, 0.73) * seam((c - 0.60) * chord, 0.004) * 0.6 * out_);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.755, 0.77), past(0.035 - c) * out_);
    diffuseColor.rgb = mix(diffuseColor.rgb, uTail, past(vAt.y - 4.5));
  } else cuts = seam(vAt.z - mix(34.6, 36.2, clamp((side - 0.3) / 5.9, 0.0, 1.0)), 0.006);
  diffuseColor.rgb *= 1.0 - 0.45 * cuts;`;
const CABIN = new Set(["liner", "trim", "panel", "shield", "seat", "key", "knob", "lens"]);

export function createAircraft(o: { light: Light; dark: boolean; small: boolean; deck: DeckData | null; runway: { heading: number; len: number } }) {
  const scene = new Scene(), craft = new Group(), model = new Group();
  scene.add(craft); craft.add(model);
  const camera = new PerspectiveCamera(30, 1, 0.03, 4000);
  const at = new Vector3(); // in the valley's kilometres
  const shared = { uSunAt: o.light.uSunAt, uExposure: o.light.uCabinDay, uGrade: o.light.uGrade, uHold: o.light.uCabinHold, uLift: { value: 0 }, uNight: o.light.uNight, uFill: { value: new Vector3() }, uYard: { value: new Vector3() }, uTail: { value: new Color(FINISH.fin.color) }, uFrame: { value: new Matrix4() } };

  const sun = new DirectionalLight(0xffffff, Math.PI);
  sun.castShadow = true; sun.shadow.mapSize.set(o.small ? 1024 : 2048, o.small ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5;
  // What the displays throw back on the console and the window frame.
  const glow = new PointLight("#8fb7e8", 0, 1.9, 2);
  craft.add(glow);
  scene.add(sun, sun.target);

  // ---- The sky it reflects ---------------------------------------------------------------------
  const skyMat = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { ...shared, uAmbient: o.light.uAmbient, uKeyColor: o.light.uKeyColor },
    vertexShader: "varying vec3 vD; void main() { vD = (modelMatrix * vec4(position, 0.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${SKY} uniform vec3 uAmbient, uKeyColor; varying vec3 vD; void main() { vec3 d = normalize(vD); vec3 ground = vec3(0.20, 0.185, 0.14) * (uKeyColor * 0.3 + uAmbient); gl_FragColor = vec4(mix(ground, min(skyAt(d), vec3(6.0)), smoothstep(-0.06, 0.02, d.y)), 1.0); }`,
  });
  const skyScene = new Scene(); skyScene.add(new Mesh(new SphereGeometry(10, 32, 24), skyMat));
  let pmrem: PMREMGenerator | null = null, sky: WebGLRenderTarget | null = null, skyFor = new Vector3(9, 9, 9), skyAge = 99;
  const reflect = (renderer: WebGLRenderer) => {
    skyAge += 1;
    if (sky && (skyAge < 12 || skyFor.distanceToSquared(o.light.uSunAt.value) < 4e-4)) return;
    skyAge = 0; skyFor.copy(o.light.uSunAt.value);
    pmrem ??= new PMREMGenerator(renderer);
    const next = pmrem.fromScene(skyScene, 0.02, 0.1, 100, { size: 64 });
    sky?.dispose(); sky = next; scene.environment = next.texture;
  };

  // ---- Surfaces --------------------------------------------------------------------------------
  /** The valley's own film, and light baked in Blender standing in for what the sky reaches: the open air outside, the windows inside. */
  const finish = <T extends MeshStandardMaterial>(m: T, cabin: boolean, name: string): T => {
    const marks = name === "paint" ? PAINT : name === "wing" ? WING : "";
    m.vertexColors = true;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      if (marks) s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt; uniform mat4 uFrame;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = (uFrame * modelMatrix * vec4(position, 1.0)).xyz; vAt.z += 17.7;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${SKY}\nuniform vec3 uFill, uYard;\n${marks ? SKIN : ""}`).replace("#include <color_fragment>", marks)
        .replace("#include <aomap_fragment>", cabin
          ? "float open_ = vColor.r; float sky_ = dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.5, 0.2)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2)), 1e-3); reflectedLight.indirectDiffuse = diffuseColor.rgb * mix(reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(1e-3)), vec3(sky_) * vec3(1.04, 1.0, 0.95), 0.82) * (0.25 + 4.2 * pow(open_, 0.75)); reflectedLight.indirectSpecular = vec3(dot(reflectedLight.indirectSpecular, vec3(0.3, 0.5, 0.2))) * open_ * 2.2; reflectedLight.indirectDiffuse += diffuseColor.rgb * uFill * (0.35 + 0.65 * open_);"
          : "float open_ = vColor.r; reflectedLight.indirectDiffuse *= open_; reflectedLight.indirectDiffuse += diffuseColor.rgb * uYard * open_; reflectedLight.indirectSpecular *= mix(0.4, 1.0, open_);")
        .replace("#include <tonemapping_fragment>", "gl_FragColor.rgb = film(gl_FragColor.rgb);");
    };
    m.customProgramCacheKey = () => (cabin ? "cabin" : `skin-${marks && name}`);
    return m;
  };
  const made: Array<{ dispose(): void }> = [], ports: MeshStandardMaterial[] = [];
  const keep = <T extends { dispose(): void }>(t: T) => { made.push(t); return t; };
  const surface = (name: string) => {
    const f = FINISH[name] ?? FINISH.dark, cabin = CABIN.has(name), color = new Color(f.color);
    // The light theme has a light cabin, the dark one a dark one, like two delivery options of the same aircraft.
    if (cabin) color.multiplyScalar(o.dark ? 0.72 : name === "liner" ? 1.45 : 1.2);
    const base = { color, roughness: f.rough, metalness: f.metal ?? 0, envMapIntensity: f.env ?? 1 };
    const m = f.coat ? new MeshPhysicalMaterial({ ...base, clearcoat: f.coat, clearcoatRoughness: 0.12 }) : new MeshStandardMaterial(base);
    m.shadowSide = DoubleSide;
    if (name === "port") { m.emissive.set("#ffd9a0"); m.emissiveIntensity = 0; ports.push(m); }
    if (name === "wing" || name === "metal" || name === "paint") m.side = DoubleSide;
    return keep(finish(m, cabin, name));
  };
  // Seen from outside the panes are dark and full of sky; from the seat there is only a breath of reflection on them.
  const pane = keep(new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: shared,
    vertexShader: "varying vec3 vN, vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `${SKY} varying vec3 vN, vP;
      void main() { vec3 n = normalize(vN), v = normalize(vP - cameraPosition); bool outside = dot(n, v) < 0.0; if (!outside) n = -n;
        float f = pow(1.0 - max(dot(n, -v), 0.0), 5.0); vec3 r = reflect(v, n);
        if (outside) gl_FragColor = vec4(film(skyAt(normalize(vec3(r.x, abs(r.y), r.z))) * (0.16 + 0.8 * f)), 0.62 + 0.38 * f);
        else gl_FragColor = vec4(film(skyAt(normalize(vec3(r.x, abs(r.y) + 0.1, r.z)))), 0.018 + 0.34 * f);
        #include <colorspace_fragment>
      }`,
  }));

  // ---- Screens ---------------------------------------------------------------------------------
  const CELL = 256, canvas = document.createElement("canvas"); canvas.width = CELL * 3; canvas.height = CELL * 2;
  const pen = canvas.getContext("2d")!, shown = keep(new CanvasTexture(canvas)); shown.colorSpace = SRGBColorSpace; shown.minFilter = LinearFilter; shown.generateMipmaps = false; shown.flipY = false;
  const screenMat = keep(new MeshBasicMaterial({ map: shown, toneMapped: false }));
  const paintScreens = (p: Place, airport: { right: number; km: number }) => {
    const font = (px: number, w = 500) => { pen.font = `${w} ${px}px "Plus Jakarta Sans", system-ui, sans-serif`; };
    pen.fillStyle = "#05080d"; pen.fillRect(0, 0, canvas.width, canvas.height);
    const cell = (i: number, draw: () => void) => { pen.save(); pen.beginPath(); pen.rect((i % 3) * CELL, Math.floor(i / 3) * CELL, CELL, CELL); pen.clip(); pen.translate((i % 3) * CELL + CELL / 2, Math.floor(i / 3) * CELL + CELL / 2); draw(); pen.restore(); };
    const attitude = () => {
      pen.save(); pen.rotate(-p.bank * RAD); pen.translate(0, p.pitch * 5);
      pen.fillStyle = "#2b6db5"; pen.fillRect(-300, -400, 600, 400); pen.fillStyle = "#6b4a2d"; pen.fillRect(-300, 0, 600, 400);
      pen.strokeStyle = "#fff"; pen.lineWidth = 2; pen.beginPath(); pen.moveTo(-300, 0); pen.lineTo(300, 0);
      for (const d of [-10, -5, 5, 10, 15]) { const w = d % 10 ? 18 : 34; pen.moveTo(-w, -d * 5); pen.lineTo(w, -d * 5); } pen.stroke(); pen.restore();
      pen.strokeStyle = "#fdba74"; pen.lineWidth = 5; pen.beginPath(); pen.moveTo(-64, 0); pen.lineTo(-30, 0); pen.lineTo(-30, 10); pen.moveTo(64, 0); pen.lineTo(30, 0); pen.lineTo(30, 10); pen.stroke();
    };
    const map = () => {
      const k = 84 / Math.max(2, airport.km); pen.strokeStyle = "#39485c"; pen.lineWidth = 1.5; for (const r of [42, 84]) { pen.beginPath(); pen.arc(0, 24, r, 0, 7); pen.stroke(); }
      pen.save(); pen.translate(0, 24); pen.rotate(airport.right * RAD); pen.translate(0, -airport.km * k); pen.rotate((o.runway.heading - p.heading - airport.right) * RAD); pen.strokeStyle = "#fdba74"; pen.lineWidth = 5; pen.beginPath(); pen.moveTo(0, (-o.runway.len / 2) * k); pen.lineTo(0, (o.runway.len / 2) * k); pen.stroke(); pen.restore();
      pen.fillStyle = "#e6ebf2"; pen.beginPath(); pen.moveTo(0, 12); pen.lineTo(8, 36); pen.lineTo(0, 30); pen.lineTo(-8, 36); pen.fill();
      pen.fillStyle = "#fdba74"; font(19, 600); pen.textAlign = "left"; pen.fillText("VNKT", -112, -98); pen.fillStyle = "#93a4b8"; font(15); pen.fillText(`${airport.km.toFixed(1)} km behind`, -112, -78);
    };
    const report = () => { pen.textAlign = "left"; pen.fillStyle = "#93a4b8"; font(16); pen.fillText(o.deck ? `VNKT report ${o.deck.time}` : "VNKT", -108, -84); pen.fillStyle = "#fdba74"; font(62, 500); pen.fillText(o.deck?.temp ?? "—", -110, -14); pen.fillStyle = "#e6ebf2"; font(18); if (o.deck) { pen.fillText(o.deck.wind, -108, 30); pen.fillText(o.deck.cloud, -108, 58); } };
    const mark = () => { pen.strokeStyle = "#fdba74"; pen.lineWidth = 6; pen.lineCap = "round"; pen.beginPath(); pen.arc(0, -6, 34, Math.PI * 1.04, Math.PI * 1.86); pen.stroke(); pen.strokeStyle = "#6ea8fe"; pen.beginPath(); pen.moveTo(-40, 14); pen.lineTo(40, 14); pen.stroke(); pen.fillStyle = "#e6ebf2"; font(20, 600); pen.textAlign = "center"; pen.fillText("Forelume", 0, 58); };
    // Panel order is left to right: attitude and map for each seat, the report and the mark between them.
    [attitude, map, report, mark, map, attitude].forEach((d, i) => cell(i, d));
    shown.needsUpdate = true;
  };

  // ---- Lamps -----------------------------------------------------------------------------------
  const dot = document.createElement("canvas"); dot.width = dot.height = 64;
  { const c = dot.getContext("2d")!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(0.16, "rgba(255,255,255,.85)"); g.addColorStop(0.4, "rgba(255,255,255,.16)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }
  const halo = keep(new CanvasTexture(dot)), lamps: Array<{ sprite: Sprite; blink: ((t: number) => number) | null; forward: boolean }> = [];
  const lamp = (x: number, y: number, z: number, color: string, size: number, blink: ((t: number) => number) | null = null, forward = false) => {
    const sprite = new Sprite(keep(new SpriteMaterial({ map: halo, color, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })));
    sprite.position.set(x, y, z); sprite.scale.setScalar(size); craft.add(sprite); lamps.push({ sprite, blink, forward });
  };
  const flash = (off: number) => (t: number) => Math.exp(-(((t + off) % 1.1) ** 2) * 300) + 0.02;

  // ---- The model, once it is here --------------------------------------------------------------
  const part: Record<string, Object3D | undefined> = {};
  let outer: Object3D[] = [], inner: Object3D[] = [], ready = false, gone = false;
  const silhouette = new Scene(), black = keep(new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide })), ghost = new Group();
  silhouette.add(ghost);
  /** Takes the fetched model in, and lets the browser compile it out of sight. */
  const fit = async (source: Group, renderer: WebGLRenderer, again = false) => {
    if (gone) return;
    const copy = source.clone(true), done = new Map<string, ReturnType<typeof surface>>();
    copy.traverse((n) => {
      if (n.name) part[n.name] ??= n;
      if (!(n instanceof Mesh)) return;
      const name = (n.material as MeshStandardMaterial).name;
      if (name === "glass") { n.material = pane; n.renderOrder = 5; return; }
      if (name === "screen" && n.name.startsWith("screens")) { n.material = screenMat; return; }
      const key = name === "screen" ? "lens" : name;
      if (!done.has(key)) done.set(key, surface(key));
      n.material = done.get(key)!; n.castShadow = n.receiveShadow = true;
    });
    outer = ["body", "gearN", "gearL", "gearR", "fanL", "fanR"].flatMap((k) => part[k] ?? []); inner = ["deck", "screens"].flatMap((k) => part[k] ?? []);
    const plain = copy.clone(true); plain.traverse((n) => { if (n instanceof Mesh) n.material = black; });
    for (const k of ["deck", "screens", "panes"]) plain.getObjectByName(k)?.removeFromParent();
    ghost.add(plain);
    for (const [k, color, size] of [["lampL", "#ff3b30", 0.9], ["lampR", "#35e07a", 0.9], ["lampT", "#ffffff", 0.8]] as const) { const p = part[k]?.position; if (p) lamp(p.x, p.y, p.z, color, size); }
    for (const [k, off] of [["beaconTop", 0], ["beaconLow", 0.55]] as const) { const p = part[k]?.position; if (p) lamp(p.x, p.y + (k === "beaconTop" ? 0.12 : -0.12), p.z, "#ff4a38", 2.6, flash(off)); }
    for (const x of [-2.1, 2.1]) lamp(x, 2.35, -6.2, "#fff3dc", 3.4, null, true);
    lamp(0, 1.36, -12.9, "#fff3dc", 1.8, null, true);
    model.add(copy);
    reflect(renderer);
    if (again) { ready = true; return; } // its programs are there already
    try { await renderer.compileAsync(scene, camera); } catch { /* drawn anyway: whatever is missing compiles then */ }
    ready = !gone;
  };

  // ---- Its shadow on the runway ----------------------------------------------------------------
  const shade = new WebGLRenderTarget(o.small ? 256 : 512, o.small ? 256 : 512, { depthBuffer: false }), from = new OrthographicCamera(-23, 23, 23, -23, 1, 200);
  const cast = { uPlane: { value: shade.texture }, uPlaneView: { value: new Matrix4() }, uPlaneOn: { value: 0 }, uPlaneSoft: { value: 0 } };
  const toMetres = new Matrix4(), was = new Matrix4(), key = new Vector3(), euler = craft.rotation; euler.order = "YXZ";
  let inside = 0, drawn = -1;

  return {
    scene, craft, at, cast, fit, glow,
    get ready() { return ready; },
    /** Stands the aircraft where the path has it. `up` is how far it is above the ground, in metres; `within` how far the eye is inside. */
    place(p: Place, up: number, t: number, within: number) {
      at.set(p.x, p.y, p.z); euler.set(p.pitch * RAD, -p.heading * RAD, -p.bank * RAD); inside = within;
      craft.updateMatrixWorld(); shared.uFrame.value.copy(craft.matrixWorld).invert();
      const tuck = ramp(45, 190, up), away = tuck > 0.995;
      const swing = (k: string, axis: "x" | "z", a: number) => { const q = part[k]; if (q) { q.rotation[axis] = a * tuck; q.visible = !away; } };
      swing("gearN", "x", -1.75); swing("gearL", "z", 1.5); swing("gearR", "z", -1.5);
      for (const k of ["fanL", "fanR"]) if (part[k]) part[k]!.rotation.z = t * 21;
      const night = o.light.uNight.value;
      for (const l of lamps) { const m = l.sprite.material; m.opacity = (l.blink ? l.blink(t) : 1) * (0.35 + 0.65 * night) * (1 - within) * (l.forward ? 0.5 + 0.5 * night : 1); l.sprite.visible = m.opacity > 0.01; }
      // After dark the cabin has its own dim warm light, and on the ground the apron's floodlights reach the skin.
      shared.uFill.value.set(0.95, 0.84, 0.68).multiplyScalar(0.03 + night * 0.97);
      shared.uYard.value.set(0.30, 0.25, 0.185).multiplyScalar(night * (0.35 + 0.65 * (1 - ramp(40, 320, up))));
      for (const m of ports) m.emissiveIntensity = night * 1.5;
      cast.uPlaneOn.value = ready && up < 420 && within < 0.5 ? 1 - ramp(150, 420, up) : 0; cast.uPlaneSoft.value = 0.002 + Math.min(0.06, up * 0.0004);
    },
    /** How strongly the displays light the cabin, 0 to 1. `behindText` turns them low, where words stand in front of them. */
    lit(v: number, behindText = false) { screenMat.color.setScalar((1 - 0.25 * v) * (behindText ? 1 - 0.7 * v : 1)); glow.intensity = v * (0.04 + 0.12 * o.light.uNight.value); },
    /** Draws everything once where nobody sees it, as the valley is painted over it in the same frame: otherwise the first sight of the aircraft costs half a second. */
    rehearse(renderer: WebGLRenderer) {
      for (const q of [...outer, ...inner]) q.visible = true;
      camera.position.set(-33, 4, -44); camera.lookAt(0, 3, -4); camera.fov = 50; camera.view = null; camera.near = 0.5; camera.far = 400; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      const turned = craft.rotation.clone(); craft.rotation.set(0, 0, 0);
      renderer.setRenderTarget(shade); renderer.render(silhouette, from); renderer.setRenderTarget(null); renderer.render(scene, camera);
      craft.rotation.copy(turned);
    },
    /** Before the valley is drawn: the shadow it will lie on the ground. */
    prepare(renderer: WebGLRenderer) {
      if (!cast.uPlaneOn.value) return;
      key.copy(o.light.uKey.value);
      from.position.copy(key).multiplyScalar(100); from.lookAt(0, 0, 0); from.updateMatrixWorld(); from.updateProjectionMatrix();
      ghost.rotation.copy(craft.rotation);
      toMetres.makeScale(1 / M, 1 / M, 1 / M).multiply(was.makeTranslation(-at.x, -at.y, -at.z));
      cast.uPlaneView.value.multiplyMatrices(from.projectionMatrix, from.matrixWorldInverse).multiply(toMetres);
      renderer.setRenderTarget(shade); renderer.clear(); renderer.render(silhouette, from); renderer.setRenderTarget(null);
    },
    /** After the valley: the aircraft in front of it. */
    render(renderer: WebGLRenderer, view: PerspectiveCamera, p: Place, airport: { right: number; km: number }, t: number) {
      camera.position.copy(view.position).sub(at).divideScalar(M);
      const far = camera.position.length();
      if (far > 9000) return;
      reflect(renderer);
      camera.quaternion.copy(view.quaternion); camera.fov = view.fov; camera.aspect = view.aspect; camera.view = view.view; camera.near = Math.max(0.03, (far - 30) * 0.5); camera.far = far + 400; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      for (const q of outer) if (inside > 0.98) q.visible = false; else if (!q.name.startsWith("gear")) q.visible = true;
      for (const q of inner) q.visible = far < 60;
      // The sun reaches the whole airframe from outside, and from the seat only what comes through the windows, drawn finely.
      const reach = inside > 0.4 ? 2.6 : 22, c = sun.shadow.camera;
      key.copy(o.light.uKey.value);
      if (reach > 10) sun.target.position.set(0, 3, 0); else craft.localToWorld(sun.target.position.set(0, 4.4, -14.9));
      sun.position.copy(sun.target.position).addScaledVector(key, 60);
      if (c.right !== reach) { Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, near: 20, far: 100 }); c.updateProjectionMatrix(); sun.shadow.normalBias = reach > 10 ? 0.09 : 0.012; sun.shadow.bias = reach > 10 ? -0.0012 : -0.0004; }
      const k = o.light.uKeyColor.value; sun.color.setRGB(k.x, k.y, k.z);
      if (inside > 0.02 && Math.abs(t - drawn) > 0.2) { drawn = t; paintScreens(p, airport); }
      renderer.clearDepth();
      renderer.render(scene, camera);
    },
    dispose() {
      gone = true;
      for (const m of made) m.dispose();
      scene.environment = null; sky?.dispose(); pmrem?.dispose(); shade.dispose(); skyMat.dispose(); sun.shadow.map?.dispose();
      skyScene.traverse((n) => { if (n instanceof Mesh) (n.geometry as BufferGeometry).dispose(); });
    },
  };
}
export type Aircraft = ReturnType<typeof createAircraft>;
