/**
 * The aircraft of the Simple journey and the flight deck inside it: one model (scripts/models/aircraft.py), drawn after the
 * valley in metres about itself. The world is in kilometres, and a cabin cannot be drawn exactly beside a mountain range in one
 * depth buffer. Its camera is the valley's own, so the two always agree.
 * It is modelled on the ATR 72-500, the main type Buddha Air flies, and painted in Buddha Air's colours as photographs of its ATRs show
 * them (Wikimedia Commons, 9N-AIM at Kathmandu): an illustration, not a surveyed copy of a particular aircraft, so it carries no
 * registration. Its joints, doors, cabin windows, de-icing boots and paint edges are worked out in the shader from where each point is on
 * the airframe, so they stay sharp at any distance; only the title and the airline's doves are drawn once into a small texture (`drawMarks`).
 * Its instruments show only what is true here: how this view is flying, where the airport is, and the airport's report.
 */
import {
  AdditiveBlending, BackSide, CanvasTexture, Color, DirectionalLight, DoubleSide, Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OrthographicCamera,
  PerspectiveCamera, PMREMGenerator, PointLight, Quaternion, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget, type BufferGeometry, type Object3D, type WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import modelUrl from "../../../assets/aircraft.glb?url";
import { ramp } from "../../../journey";
import type { Place } from "../../../flight";
import { SKY, type Light } from "./air";

const M = 0.001, RAD = Math.PI / 180;
/** Buddha Air's navy and gold, matched by eye to sunlit photographs. */
const NAVY = "#1b3888", GOLD = "#dba838";
/**
 * The two marks paint cannot be worked out from: the title (top half, white) and the logo (bottom left quarter: two doves flying left,
 * a gold one behind a pale one, after the airline's emblem). Each sits inside its cell with a margin, so smaller mipmaps do not run into the next.
 */
function drawMarks() {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = 'italic 700 150px "Helvetica Neue", Helvetica, Arial, sans-serif';
  const w = g.measureText("Buddha Air").width;
  g.save(); g.translate(512, 128); g.scale(Math.min(1, 940 / w), 1); g.fillText("Buddha Air", 0, 8); g.restore();
  // A dove flying left, in a box about 1.3 wide and 1 high: beak, head, the raised wing as a crescent, back to the tail, belly back to the chest.
  const dove = (x: number, y: number, k: number, fill: string) => {
    g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = fill; g.beginPath();
    g.moveTo(0, 0.52); g.quadraticCurveTo(0.07, 0.39, 0.17, 0.40); g.quadraticCurveTo(0.27, 0.41, 0.31, 0.49);
    g.quadraticCurveTo(0.30, 0.16, 0.56, 0); g.quadraticCurveTo(0.44, 0.30, 0.64, 0.55);
    g.quadraticCurveTo(0.95, 0.72, 1.28, 0.80); g.quadraticCurveTo(0.98, 1.0, 0.58, 0.95);
    g.quadraticCurveTo(0.22, 0.90, 0.12, 0.62); g.quadraticCurveTo(0.07, 0.56, 0, 0.52); g.fill(); g.restore();
  };
  dove(12, 338, 118, GOLD); dove(62, 322, 128, "#eceae4");
  return c;
}

let modelCache: Promise<Group> | null = null;
/** The model itself once it has come, so a scene rebuilt for new data or colours has its aircraft in the same frame. */
export let modelHere: Group | null = null;
/** Fetched once, after the opening view is up; a failure may be tried again. */
export function loadAircraft(): Promise<Group> {
  modelCache ??= new GLTFLoader().loadAsync(modelUrl).then((g) => (modelHere = g.scene)).catch((e: unknown) => { modelCache = null; throw e; });
  return modelCache;
}

/**
 * The flight deck was drawn in the metres of a larger jet's nose and is set into this one evenly scaled about the seat, so it looks the same
 * from there. A point (x, y, z) of the old cabin is at (k x, (y - y0) k + y1, (z + gearWas) k - gear). The model's INTO must say the same.
 */
export const CABIN_FIT = { k: 0.70, y0: 1.68, y1: 0.62, gearWas: 17.7, gear: 12.5 } as const;
const { k: FIT, gear: GEAR } = CABIN_FIT;

/** How the parts that move stand. Angles are the caller's, so that wheels and propellers turn by the way that is really covered. */
export interface Rig {
  /** 1 down, 0 up. */ gear: number; /** 0 to 1. */ flaps: number;
  /** Blade angle in radians, added up by the caller. */ prop: number; /** 0 stopped, 1 full speed: the blades give way to the blur they leave. */ spin: number;
  /** Wheel angle, radians. */ roll: number; /** 0 wheels hanging, 1 the weight on them, more at touchdown. */ load: number; noseLoad: number; /** Nose wheel, degrees right. */ steer: number;
  /** -1 to 1: rolling right, nose up, nose right. */ trim?: { aileron: number; elevator: number; rudder: number };
}

/** What the screens may say. */
export interface DeckData { temp: string; wind: string; cloud: string; time: string }

type Finish = { color: string; rough: number; metal?: number; env?: number };
const FINISH: Record<string, Finish> = {
  metal: { color: "#c3c6ca", rough: 0.26, metal: 0.9 }, dark: { color: "#15171a", rough: 0.62 },
  liner: { color: "#8d8e8c", rough: 0.82, env: 0.6 }, trim: { color: "#5a5b5a", rough: 0.6, env: 0.8 }, panel: { color: "#4e5051", rough: 0.56, env: 0.8 }, shield: { color: "#232322", rough: 0.95, env: 0.4 },
  seat: { color: "#3b3936", rough: 0.9, env: 0.5 }, key: { color: "#c9c7c1", rough: 0.5 }, knob: { color: "#4c4d4d", rough: 0.4 }, lens: { color: "#0a1016", rough: 0.12 },
};
/**
 * The finishes outside, in the order of TONES in aircraft.py: a face's vertex colour carries its ambient occlusion in red and sixteenths of its place here in green.
 * So the whole airframe is one material and one draw per moving part.
 */
const TONES: ReadonlyArray<readonly [name: string, color: string, rough: number, metal: number, coat: number]> = [
  ["body", "#d2d4d6", 0.40, 0, 0.85], ["nacelle", NAVY, 0.40, 0, 0.85], ["wing", "#b4b8bc", 0.46, 0, 0.5], ["stab", "#cdd0d3", 0.44, 0, 0.6], ["fin", NAVY, 0.4, 0, 0.85], ["grey", NAVY, 0.44, 0, 0.7], ["white", "#d2d4d6", 0.42, 0, 0.7],
  ["steel", "#b4b8bb", 0.42, 0.15, 0.2], ["chrome", "#d4d6d8", 0.14, 1, 0], ["dark", "#131417", 0.6, 0, 0], ["rubber", "#17171a", 0.88, 0, 0], ["blade", "#1e2022", 0.55, 0, 0.12], ["spinner", NAVY, 0.36, 0, 0.8], ["hot", "#8f8278", 0.5, 0.55, 0], ["boot", "#101114", 0.62, 0, 0.1], ["lamp", "#e8eef2", 0.06, 0.3, 1], ["beacon", "#a51410", 0.15, 0, 1],
];
const num = (v: number) => v.toFixed(4), rgb = (hex: string) => { const c = new Color(hex); return `${num(c.r)}, ${num(c.g)}, ${num(c.b)}`; };
/** Lines keep their width until they are finer than a pixel (`f`), then fade. Pixel sizes are taken once, before any branch. */
const LINES = /* glsl */ `
  varying vec3 vAt, vRay; uniform float uGear, uDoor, uNight;
  const vec4 TONE[${TONES.length}] = vec4[${TONES.length}](${TONES.map(([, c, r]) => `vec4(${rgb(c)}, ${num(r)})`).join(", ")});
  const vec2 GLOSS[${TONES.length}] = vec2[${TONES.length}](${TONES.map(([, , , m, c]) => `vec2(${num(m)}, ${num(c)})`).join(", ")});
  float seam(float d, float w, float f) { return (1.0 - smoothstep(w, w + f, abs(d))) * min(1.0, w * 2.2 / f); }
  float past(float d, float f) { return smoothstep(-0.5, 0.5, d / f); }
  float box(vec2 p, vec2 at, vec2 half_, float r) { vec2 q = abs(p - at) - half_ + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  float hash_(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
  uniform sampler2D uMarks; const vec3 GOLD = vec3(${rgb(GOLD)}); const vec4 TITLE = vec4(0.0, 0.5, 1.0, 0.5), BIRD = vec4(0.0, 0.0, 0.25, 0.5);
  // A cell of drawMarks() laid over the box of 'size' metres centred 'at' on the side (z, y); premultiplied. 'flip' runs it nose-wards.
  // Its gradients come from before any branch, as the tones are.
  vec4 decal(vec2 q, vec2 gx, vec2 gy, vec2 at, vec2 size, vec4 cell, bool flip) {
    vec2 uv = (q - at) / size + 0.5, s = cell.zw / size; if (flip) { uv.x = 1.0 - uv.x; s.x = -s.x; }
    vec2 in_ = step(0.0, uv) * step(uv, vec2(1.0));
    return textureGrad(uMarks, cell.xy + clamp(uv, 0.0, 1.0) * cell.zw, gx * s, gy * s) * in_.x * in_.y;
  }`;
const rings = (at: readonly number[]) => at.map((z) => `joint = max(joint, seam(p.z - ${num(z)}, 0.0034, px.z));`).join(" ");
/** p is x right, y up, z metres from the nose. */
const SKIN = /* glsl */ `
  int tone = int(vColor.g * 16.0 + 0.5); vec3 p = vAt, px = max(fwidth(vAt), vec3(1e-5)), ray = normalize(vRay);
  float rough_ = TONE[tone].w, metal_ = GLOSS[tone].x, coat_ = GLOSS[tone].y, side = abs(p.x), joint = 0.0, pq = max(px.y, px.z); vec3 tint = TONE[tone].rgb;
  vec3 dx_ = dFdx(vAt), dy_ = dFdy(vAt), face = normalize(cross(dx_, dy_)); vec4 mark = vec4(0.0); // face: which way this bit of skin looks
  vec2 gx = dx_.zy, gy = dy_.zy;
  if (tone == 0) {
    vec2 q = p.zy;
    // Panels are never all quite the same white.
    tint *= 1.0 - 0.022 * hash_(floor(p.z / 2.4) + 7.0 * step(3.02, p.y) + 17.0 * step(1.62, p.y));
    ${rings([1.0, 3.34, 7.72, 10.2, 14.4, 17.2, 19.55, 22.3, 24.5])}
    joint = max(joint, step(3.34, p.z) * max(seam(p.y - 3.02, 0.0025, px.y), seam(p.y - 1.62, 0.0025, px.y)));
    // Buddha Air: a white nose and roof; navy from the belly to below the windows, rising aft over the tail cone, edged in gold; behind the
    // flight deck a navy wave, its front a gold crescent under the curl; the title in white on the navy, aft of the wing, read from either side.
    float edge = 1.98 + 1.6 * pow(clamp((p.z - 14.5) / 10.5, 0.0, 1.0), 1.5);
    float bite = length(q - vec2(5.45, 1.62)) - 0.72, crest = edge + 0.95 * exp(-pow((p.z - 6.15) / 0.8, 2.0));
    float navy = max(max(past(edge - p.y, px.y) * past(p.z - 6.3, px.z), past(crest - p.y, px.y) * past(p.z - 4.9, px.z)), past(-bite, pq));
    float crescent = max(bite, -(length(q - vec2(5.68, 1.70)) - 0.60));
    float gold = max(past(crest + 0.085 - p.y, px.y) * past(p.y - crest, px.y) * past(p.z - 6.15, px.z), past(-crescent, pq));
    tint = mix(mix(tint, TONE[4].rgb, navy), GOLD, gold);
    mark = decal(q, gx, gy, vec2(17.0, 1.60), vec2(3.4, 0.85), TITLE, p.x > 0.0) * step(0.35, abs(face.x));
    // Doors: left, cargo behind the flight deck and passengers at the back; right, service; an exit on either side
    float door = box(q, vec2(6.60, 2.215), vec2(0.265, 0.46), 0.09), grip = box(q, vec2(6.60, 2.60), vec2(0.05, 0.012), 0.01);
    if (p.x < 0.0) { door = min(door, min(box(q, vec2(4.75, 1.97), vec2(0.64, 0.77), 0.10), box(q, vec2(20.36, 2.10), vec2(0.375, 0.86), 0.14))); grip = min(grip, min(box(q, vec2(5.22, 1.90), vec2(0.075, 0.022), 0.02), box(q, vec2(20.12, 2.02), vec2(0.022, 0.085), 0.02))); }
    else { door = min(door, box(q, vec2(20.30, 2.08), vec2(0.31, 0.62), 0.11)); grip = min(grip, box(q, vec2(20.10, 2.05), vec2(0.02, 0.07), 0.018)); }
    joint = max(joint, 1.6 * seam(door, 0.006, pq)); tint = mix(tint, vec3(0.03), past(-grip, pq));
    joint = max(joint, 0.6 * seam(box(q, vec2(9.15, 1.95), vec2(0.42, 0.84), 0.06), 0.0025, pq)); // where ice from the propeller strikes
    joint = max(joint, 0.8 * seam(box(q, vec2(3.75, 1.45), vec2(0.16, 0.11), 0.02), 0.0025, pq));
    tint = mix(tint, vec3(0.42), 0.7 * past(-box(q, vec2(3.02, 1.86), vec2(0.055, 0.055), 0.05), pq)); // static port
    // Cabin windows, a pane set back into the wall so that its edge shows by where it is seen from; some have the blind part down
    float n = clamp(floor((p.z - 6.60) / 0.533 + 0.5), 0.0, 24.0); vec2 c = vec2(6.60 + n * 0.533, 2.36), h = vec2(0.112, 0.168); float r = 0.095;
    if (p.x < 0.0 && p.z > 19.8) { c = vec2(20.36, 2.50); h = vec2(0.075, 0.10); r = 0.07; n = 40.0; }
    float hole = box(q, c, h, r); vec2 in_ = q + ray.zy / max(abs(ray.x), 0.22) * 0.028; float pane = box(in_, c, h - 0.012, r - 0.012);
    joint = max(joint, 0.7 * seam(hole - 0.026, 0.0028, pq));
    float open_ = past(-hole, pq), glass = open_ * past(-pane, pq), blind = step(0.62, hash_(n * 3.7 + step(0.0, p.x) * 9.0)) * step(c.y + h.y - 0.30 * hash_(n * 1.9 + 5.0 * step(0.0, p.x)), in_.y);
    tint = mix(tint, vec3(0.20, 0.205, 0.21) * (0.55 + 0.45 * step(in_.y, c.y)), open_); tint = mix(tint, mix(vec3(0.012, 0.015, 0.02), vec3(0.36, 0.35, 0.33), blind), glass);
    rough_ = mix(rough_, 0.06, glass); coat_ = mix(coat_, 0.0, open_ - glass); joint *= 1.0 - open_;
    totalEmissiveRadiance += vec3(1.0, 0.70, 0.40) * uNight * glass * (0.55 + 0.75 * hash_(n * 5.3)) * mix(1.0, 0.45, blind) * (0.75 + 0.5 * clamp((in_.y - c.y) / h.y, -1.0, 1.0));
    // The nose wheels' well, while its doors are open
    tint *= 1.0 - 0.96 * step(p.y, 1.3) * past(0.185 - side, px.x) * past(p.z - 0.73, px.z) * past(1.98 - p.z, px.z) * mix(uDoor, uGear, past(p.z - 1.60, px.z));
    joint = max(joint, step(p.y, 1.3) * step(0.72, p.z) * step(p.z, 1.99) * max(seam(side - 0.195, 0.004, px.x), seam(side, 0.004, px.x)));
  } else if (tone == 1) {
    float out_ = p.x > 0.0 ? p.x - 4.05 : -p.x - 4.05; vec2 q = p.zy;
    ${rings([9.72, 10.22, 11.62, 12.95, 13.9])}
    joint = max(joint, step(9.72, p.z) * step(p.z, 12.95) * max(seam(p.y - 3.18, 0.0028, px.y), 0.8 * seam(abs(out_) - 0.12, 0.0025, px.x) * step(p.y, 2.7)));
    float slots = past(-box(vec2(abs(mod(p.z, 0.075) - 0.0375), p.y), vec2(0.0, 2.86), vec2(0.016, 0.085), 0.014), pq) * step(abs(p.z - 11.1), 0.30);
    tint *= 1.0 - 0.85 * slots;
    // Soot behind the jet pipe
    tint *= 1.0 - 0.45 * smoothstep(0.02, 0.2, out_) * smoothstep(12.5, 13.0, p.z) * (1.0 - smoothstep(13.2, 14.9, p.z)) * exp(-pow((p.y - 3.0) / 0.17, 2.0));
    // The doves on either side of each engine, flying forwards
    mark = decal(q, gx, gy, vec2(10.35, 3.12), vec2(0.55, 0.55), BIRD, false) * step(0.6, abs(face.x));
  } else if (tone == 2) {
    float k = max(side - 4.65, 0.0) / 8.875, chord = 2.57 - 0.96 * k, c = (p.z - 10.98 - 0.60 * k) / chord, up = step(3.47 + max(side - 4.65, 0.0) * 0.0437 - c * 0.085, p.y);
    joint = max(0.8 * seam((c - 0.155) * chord, 0.0028, px.z), step(0.155, c) * step(c, 0.60) * max(seam(mod(side + 0.6, 1.9) - 0.95, 0.0025, px.x), 0.7 * seam((c - 0.60) * chord, 0.0025, px.z)));
    joint = max(joint, up * max(seam(box(vec2(side, c * chord), vec2(8.6, 0.672 * chord), vec2(0.85, 0.062 * chord), 0.01), 0.0035, max(px.x, px.z)), 0.0)); // spoiler
    joint = max(joint, (1.0 - up) * 0.9 * seam(box(vec2(abs(mod(side, 0.9) - 0.45), c), vec2(0.0, 0.36), vec2(0.17, 0.045), 0.04) * 1.5, 0.004, max(px.x, px.z))); // tank covers
    float boot = past((mix(0.055, 0.075, up) - c) * chord, px.z) * step(1.2, side) * past(13.28 - side, px.x);
    tint = mix(tint, TONE[14].rgb, boot); rough_ = mix(rough_, TONE[14].w, boot); coat_ = mix(coat_, 0.1, boot);
    joint = mix(joint, 0.0, boot); tint *= 1.0 + 1.6 * boot * seam(mod(side - 4.65, 2.16) - 1.08, 0.006, px.x); // where one length of boot meets the next
  } else if (tone == 3) {
    float k = side / 3.655, chord = 1.95 - 0.72 * k, c = (p.z - 25.20 - 0.72 * k) / chord;
    joint = max(0.8 * seam((c - 0.16) * chord, 0.0028, px.z), step(0.16, c) * step(c, 0.66) * seam(mod(side, 1.15) - 0.6, 0.0025, px.x));
    joint = max(joint, seam(box(vec2(side, c), vec2(0.95, 0.90), vec2(0.42, 0.055), 0.01) * chord, 0.003, max(px.x, px.z))); // trim tab
    float boot = past((0.075 - c) * chord, px.z) * step(0.2, side) * past(3.50 - side, px.x);
    tint = mix(tint, TONE[14].rgb, boot); rough_ = mix(rough_, TONE[14].w, boot); coat_ = mix(coat_, 0.1, boot); joint *= 1.0 - boot;
  } else if (tone == 4) {
    float k = (p.y - 3.2) / 4.15, chord = 4.05 - 2.02 * k, c = (p.z - 21.9 - 3.0 * k) / chord;
    joint = max(0.8 * seam((c - 0.13) * chord, 0.003, px.z) * step(4.9, p.y), step(0.13, c) * step(c, 0.68) * max(seam(p.y - 4.75, 0.003, px.y), seam(p.y - 6.0, 0.003, px.y)));
    joint = max(joint, seam(box(vec2(p.y, c), vec2(4.35, 0.93), vec2(0.62, 0.05), 0.01) * chord, 0.003, pq));
    mark = decal(p.zy, gx, gy, vec2(24.75, 5.05), vec2(1.8, 1.8), BIRD, false) * step(0.5, abs(face.x)); // the doves, large, on the fin
    float boot = past((0.048 - c) * chord, px.z) * past(p.y - 5.12, px.y);
    tint = mix(tint, TONE[14].rgb, boot); rough_ = mix(rough_, TONE[14].w, boot); coat_ = mix(coat_, 0.1, boot); joint *= 1.0 - boot;
  } else if (tone == 5) {
    ${rings([10.75, 11.75, 13.35, 14.6])}
    joint = max(joint, step(0.0, p.x) * step(0.4, p.y) * seam(box(p.zy, vec2(11.25, 0.98), vec2(0.22, 0.16), 0.03), 0.003, pq));
    // The main wheels' well: below, and where the leg comes out
    float well = min(box(vec2(side, p.z), vec2(0.86, 12.5), vec2(0.62, 0.50), 0.1), 9.0); well = p.y < 0.86 ? well : box(p.zy, vec2(12.34, 1.0), vec2(0.24, 0.19), 0.08);
    tint *= 1.0 - 0.95 * uGear * past(-well, pq) * step(0.35, side);
  }
  tint = tint * (1.0 - mark.a) + mark.rgb;
  diffuseColor.rgb = tint * (1.0 - 0.5 * min(joint, 1.6));`;
/**
 * A propeller at speed: what a short exposure sees of six blades. The share of each point they cover follows from their width and the radius;
 * looked along, they cover more. Light falls on it as on the blades themselves, so one side of the disc catches the sun. The node's X is the shaft.
 */
const BLUR = /* glsl */ `
  uniform vec3 uKey, uKeyColor, uAmbient, uYard; uniform float uTurn, uDrift, uSpin; varying vec3 vL, vP, vX, vY, vZ;
  void main() {
    float r = length(vL.yz), a = atan(vL.z, vL.y); vec3 v = normalize(vP - cameraPosition);
    float chord = 0.10 + 0.19 * smoothstep(0.25, 1.0, r) - 0.15 * smoothstep(1.5, 1.97, r), twist = radians(mix(64.0, 28.0, smoothstep(0.2, 1.75, r)));
    float gap = 1.0472, wide = 0.5 * chord * cos(twist) / r, spread = mix(0.03, 0.9, uSpin * uSpin);
    float off = abs(mod(a - uTurn + gap * 0.5, gap) - gap * 0.5), even = 2.0 * wide / gap;
    float cover = mix((1.0 - smoothstep(wide, wide + spread, off)) * wide / (wide + spread * 0.5), even * (0.5 + 1.2 * pow(0.5 + 0.5 * cos(6.0 * (a - uDrift) + 1.5 * r), 2.0)), smoothstep(0.35, 0.85, uSpin));
    float along = abs(dot(v, vX)); cover = 1.0 - pow(1.0 - min(cover, 0.9), min(1.0 / max(along, 0.05), 1.0 + 3.2 * sin(twist)));
    vec3 n = normalize(vX * cos(twist) - (vZ * cos(a) - vY * sin(a)) * sin(twist)); if (dot(n, v) > 0.0) n = -n;
    float tip = smoothstep(1.76, 1.81, r) * (1.0 - smoothstep(1.87, 1.92, r)); vec3 tint = mix(vec3(0.02, 0.022, 0.024), vec3(0.7), tip); cover *= 1.0 + 0.9 * tip;
    vec3 h = normalize(uKey - v), lit = tint * (uKeyColor * max(dot(n, uKey), 0.0) + uAmbient + uYard) + uKeyColor * 0.5 * pow(max(dot(n, h), 0.0), 34.0) + min(skyAt(reflect(v, n)), vec3(2.0)) * 0.05;
    gl_FragColor = vec4(film(lit), cover * smoothstep(0.12, 0.35, uSpin) * (1.0 - smoothstep(1.86, 1.97, r)) * smoothstep(0.24, 0.30, r));
    #include <colorspace_fragment>
  }`;
const CABIN = new Set(["liner", "trim", "panel", "shield", "seat", "key", "knob", "lens"]);

export function createAircraft(o: { light: Light; dark: boolean; small: boolean; deck: DeckData | null; runway: { heading: number; len: number } }) {
  const scene = new Scene(), craft = new Group(), model = new Group();
  scene.add(craft); craft.add(model);
  const camera = new PerspectiveCamera(30, 1, 0.02, 4000);
  const at = new Vector3(); // in the valley's kilometres
  const shared = { uSunAt: o.light.uSunAt, uExposure: o.light.uCabinDay, uGrade: o.light.uGrade, uHold: o.light.uCabinHold, uLift: { value: 0 }, uNight: o.light.uNight, uFill: { value: new Vector3() }, uYard: { value: new Vector3() }, uGear: { value: 1 }, uDoor: { value: 0 }, uFrame: { value: new Matrix4() } };
  const turned = { uKey: o.light.uKey, uKeyColor: o.light.uKeyColor, uAmbient: o.light.uAmbient, uTurn: { value: 0 }, uDrift: { value: 0 }, uSpin: { value: 0 } };

  const sun = new DirectionalLight(0xffffff, Math.PI);
  sun.castShadow = true; sun.shadow.mapSize.set(o.small ? 1024 : 2048, o.small ? 1024 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 2.5;
  // What the displays throw back on the console and the window frame.
  const glow = new PointLight("#8fb7e8", 0, 1.9 * FIT, 2);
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
    const marks = name === "skin" ? SKIN : "";
    m.vertexColors = true;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      if (marks) s.uniforms.uMarks = { value: livery };
      if (marks) s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt, vRay; uniform mat4 uFrame;").replace("#include <begin_vertex>", `#include <begin_vertex>\nvAt = (uFrame * modelMatrix * vec4(position, 1.0)).xyz; vRay = vAt - (uFrame * vec4(cameraPosition, 1.0)).xyz; vAt.z += ${GEAR.toFixed(1)};`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${SKY}\nuniform vec3 uFill, uYard;\n${marks ? LINES : ""}`).replace("#include <color_fragment>", marks)
        .replace("#include <aomap_fragment>", cabin
          ? "float open_ = vColor.r; float sky_ = dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.5, 0.2)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2)), 1e-3); reflectedLight.indirectDiffuse = diffuseColor.rgb * mix(reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(1e-3)), vec3(sky_) * vec3(1.04, 1.0, 0.95), 0.82) * (0.25 + 4.2 * pow(open_, 0.75)); reflectedLight.indirectSpecular = vec3(dot(reflectedLight.indirectSpecular, vec3(0.3, 0.5, 0.2))) * open_ * 2.2; reflectedLight.indirectDiffuse += diffuseColor.rgb * uFill * (0.35 + 0.65 * open_);"
          : "float open_ = vColor.r; reflectedLight.indirectDiffuse *= open_; reflectedLight.indirectDiffuse += diffuseColor.rgb * uYard * open_; reflectedLight.indirectSpecular *= mix(0.4, 1.0, open_);")
        .replace("#include <roughnessmap_fragment>", marks ? "float roughnessFactor = rough_;" : "#include <roughnessmap_fragment>")
        .replace("#include <metalnessmap_fragment>", marks ? "float metalnessFactor = metal_;" : "#include <metalnessmap_fragment>")
        .replace("#include <lights_physical_fragment>", marks ? "#include <lights_physical_fragment>\nmaterial.clearcoat *= coat_;" : "#include <lights_physical_fragment>")
        .replace("#include <tonemapping_fragment>", "gl_FragColor.rgb = film(gl_FragColor.rgb);");
    };
    m.customProgramCacheKey = () => (cabin ? "cabin" : marks ? "airframe" : "plain");
    return m;
  };
  const made: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(t: T) => { made.push(t); return t; };
  const livery = keep(new CanvasTexture(drawMarks())); livery.colorSpace = SRGBColorSpace; livery.premultiplyAlpha = true; livery.anisotropy = 4;
  const surface = (name: string) => {
    const f = FINISH[name] ?? FINISH.dark, cabin = CABIN.has(name), color = new Color(f.color);
    // The light theme has a light cabin, the dark one a dark one, like two delivery options of the same aircraft.
    if (cabin) color.multiplyScalar(o.dark ? 0.72 : name === "liner" ? 1.45 : 1.2);
    // The airframe is one material: which finish a face has is in its vertex colour (TONES).
    const m = name === "skin" ? new MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.07 }) : new MeshStandardMaterial({ color, roughness: f.rough, metalness: f.metal ?? 0, envMapIntensity: f.env ?? 1 });
    m.shadowSide = DoubleSide; if (name === "metal") m.side = DoubleSide;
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

  const blur = keep(new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...shared, ...turned },
    vertexShader: "varying vec3 vL, vP, vX, vY, vZ; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vL = position; vP = w.xyz; vX = normalize(mat3(modelMatrix)[0]); vY = normalize(mat3(modelMatrix)[1]); vZ = normalize(mat3(modelMatrix)[2]); gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `${SKY} ${BLUR}`,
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
      pen.fillStyle = "#fdba74"; font(19, 600); pen.textAlign = "left"; pen.fillText("VNKT", -112, -98); pen.fillStyle = "#93a4b8"; font(15); pen.fillText(`${airport.km.toFixed(1)} km`, -112, -78);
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
  const halo = keep(new CanvasTexture(dot)), lamps: Array<{ sprite: Sprite; blink: ((t: number) => number) | null; forward: boolean; leg: boolean }> = [];
  const lamp = (x: number, y: number, z: number, color: string, size: number, blink: ((t: number) => number) | null = null, forward = false, leg = false) => {
    const sprite = new Sprite(keep(new SpriteMaterial({ map: halo, color, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })));
    sprite.position.set(x, y, z); sprite.scale.setScalar(size); craft.add(sprite); lamps.push({ sprite, blink, forward, leg });
  };
  const flash = (off: number) => (t: number) => Math.exp(-(((t + off) % 1.1) ** 2) * 300) + 0.02;

  // ---- The model, once it is here --------------------------------------------------------------
  const part: Record<string, Object3D | undefined> = {}, INSIDE = ["deck", "screens"], AXIS = new Vector3(1, 0, 0), spinning = new Quaternion();
  /** A part that moves, with its twin in the shadow on the ground. Each turns about its own X axis from where the model has it. */
  const joints: Record<string, Array<{ o: Object3D; q: Quaternion; p: Vector3 }> | undefined> = {};
  const turn = (name: string, a: number) => { for (const j of joints[name] ?? []) j.o.quaternion.copy(j.q).multiply(spinning.setFromAxisAngle(AXIS, a)); };
  const show = (name: string, on: boolean) => { for (const j of joints[name] ?? []) j.o.visible = on; };
  const outside = new Group(); let inner: Object3D[] = [], ready = false, gone = false;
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
      if (name === "blur") { n.material = blur; n.renderOrder = 6; return; }
      if (name === "screen" && n.name.startsWith("screens")) { n.material = screenMat; return; }
      const key = name === "screen" ? "lens" : name;
      if (!done.has(key)) done.set(key, surface(key));
      n.material = done.get(key)!; n.castShadow = n.receiveShadow = true;
    });
    inner = INSIDE.flatMap((k) => part[k] ?? []);
    const plain = copy.clone(true); plain.traverse((n) => { if (n instanceof Mesh) n.material = black; });
    for (const k of [...INSIDE, "panes", "discL", "discR"]) plain.getObjectByName(k)?.removeFromParent();
    for (const whole of [copy, plain]) whole.traverse((n) => { if (n.name && !INSIDE.includes(n.name)) (joints[n.name] ??= []).push({ o: n, q: n.quaternion.clone(), p: n.position.clone() }); });
    ghost.add(plain);
    for (const [k, color, size] of [["lampL", "#ff3b30", 0.6], ["lampR", "#35e07a", 0.6], ["lampT", "#ffffff", 0.55]] as const) { const p = part[k]?.position; if (p) lamp(p.x, p.y, p.z, color, size); }
    for (const [k, off] of [["beaconTop", 0], ["beaconLow", 0.55]] as const) { const p = part[k]?.position; if (p) lamp(p.x, p.y, p.z, "#ff4a38", 1.9, flash(off)); }
    for (const x of [-0.92, 0.92]) lamp(x, 0.88, -2.47, "#fff3dc", 2.3, null, true);
    for (const x of [-0.12, 0.12]) lamp(x, 0.80, -10.88, "#fff3dc", 0.9, null, true, true);
    // All of the outside goes together, so that it can be left out from the seat.
    for (const n of [...copy.children]) if (!INSIDE.includes(n.name) && n.name !== "panes") outside.add(n);
    copy.add(outside);
    model.add(copy);
    reflect(renderer);
    if (again) { ready = true; return; } // its programs are there already
    try { await renderer.compileAsync(scene, camera); } catch { /* drawn anyway: whatever is missing compiles then */ }
    ready = !gone;
  };

  // ---- Its shadow on the runway ----------------------------------------------------------------
  const shade = new WebGLRenderTarget(o.small ? 256 : 512, o.small ? 256 : 512, { depthBuffer: false }), from = new OrthographicCamera(-17, 17, 17, -17, 1, 200);
  const cast = { uPlane: { value: shade.texture }, uPlaneView: { value: new Matrix4() }, uPlaneOn: { value: 0 }, uPlaneSoft: { value: 0 } };
  const toMetres = new Matrix4(), was = new Matrix4(), key = new Vector3(), euler = craft.rotation; euler.order = "YXZ";
  let inside = 0, drawn = -1;
  const LEGS = ["gearN", "gearL", "gearR"], FLAPS = ["flapLi", "flapLo", "flapRi", "flapRo"], LEVEL = { aileron: 0, elevator: 0, rudder: 0 }, drop = new Vector3();

  return {
    scene, craft, at, cast, fit, glow,
    get ready() { return ready; },
    /** Stands the aircraft where the path has it, its parts as `rig` says. The body stays on the path: wheels without weight on them hang lower. `up` is how far it is above the ground, in metres; `within` how far the eye is inside. */
    place(p: Place, up: number, t: number, within: number, rig: Rig) {
      at.set(p.x, p.y, p.z); euler.set(p.pitch * RAD, -p.heading * RAD, -p.bank * RAD); inside = within;
      craft.updateMatrixWorld(); shared.uFrame.value.copy(craft.matrixWorld).invert();
      // Legs: the nose doors open for the leg to pass and close behind it. The main ones fold inwards into the belly fairing, the nose one forwards.
      const tuck = 1 - ramp(0.12, 0.88, rig.gear), out = rig.gear > 0.01, side = tuck * 112 * RAD, door = ramp(0, 0.14, rig.gear) * (1 - ramp(0.86, 1, rig.gear));
      turn("gearR", side); turn("gearL", -side); turn("gearN", tuck * 97 * RAD); turn("doorNR", door * 95 * RAD); turn("doorNL", -door * 95 * RAD);
      for (const k of LEGS) show(k, out);
      show("doorNL", door > 0.001); show("doorNR", door > 0.001); shared.uDoor.value = door;
      shared.uGear.value = ramp(0, 0.14, rig.gear);
      // Without weight the trailing arm swings down and the nose strut slides out.
      const arm = Math.asin(Math.min(0.95, Math.max(0.05, (0.19 + 0.2 * (1 - rig.load)) / 0.516))) - 0.3771;
      turn("armL", arm); turn("armR", arm); turn("strutN", -rig.steer * RAD);
      for (const j of joints.strutN ?? []) j.o.position.copy(j.p).addScaledVector(drop.copy(AXIS).applyQuaternion(j.q), -0.16 * (1 - rig.noseLoad));
      turn("wheelL", -rig.roll); turn("wheelR", -rig.roll); turn("wheelN", -rig.roll * (0.43 / 0.225));
      for (const k of FLAPS) turn(k, (k[4] === "R" ? 33 : -33) * RAD * rig.flaps);
      const trim = rig.trim ?? LEVEL;
      turn("aileronL", -20 * RAD * trim.aileron); turn("aileronR", -20 * RAD * trim.aileron); turn("elevator", -24 * RAD * trim.elevator); turn("rudder", 25 * RAD * trim.rudder);
      turn("propL", rig.prop); turn("propR", rig.prop); turned.uTurn.value = rig.prop % (Math.PI * 2); turned.uDrift.value = (rig.prop * 0.13) % (Math.PI * 2); turned.uSpin.value = rig.spin;
      show("propL", rig.spin < 0.35); show("propR", rig.spin < 0.35); show("discL", rig.spin > 0.12); show("discR", rig.spin > 0.12);
      const night = o.light.uNight.value;
      for (const l of lamps) { const m = l.sprite.material; m.opacity = (l.blink ? l.blink(t) : 1) * (0.35 + 0.65 * night) * (1 - within) * (l.forward ? 0.5 + 0.5 * night : 1) * (l.leg ? ramp(0.85, 1, rig.gear) : 1); l.sprite.visible = m.opacity > 0.01; }
      // After dark the cabin has its own dim warm light, and on the ground the apron's floodlights reach the skin.
      shared.uFill.value.set(0.95, 0.84, 0.68).multiplyScalar(0.03 + night * 0.97);
      shared.uYard.value.set(0.30, 0.25, 0.185).multiplyScalar(night * (0.35 + 0.65 * (1 - ramp(40, 320, up))));
      cast.uPlaneOn.value = ready && up < 420 && within < 0.5 ? 1 - ramp(150, 420, up) : 0; cast.uPlaneSoft.value = 0.0025 + Math.min(0.06, up * 0.0005);
    },
    /** How strongly the displays light the cabin, 0 to 1. `behindText` turns them low, where words stand in front of them. */
    lit(v: number, behindText = false) { screenMat.color.setScalar((1 - 0.25 * v) * (behindText ? 1 - 0.7 * v : 1)); glow.intensity = v * (0.04 + 0.12 * o.light.uNight.value) * FIT * FIT; },
    /** Draws everything once where nobody sees it, as the valley is painted over it in the same frame: otherwise the first sight of the aircraft costs half a second. */
    rehearse(renderer: WebGLRenderer) {
      outside.visible = true; for (const q of inner) q.visible = true; show("discL", true); show("discR", true);
      camera.position.set(-24, 4, -30); camera.lookAt(0, 3, 0); camera.fov = 50; camera.view = null; camera.near = 0.5; camera.far = 400; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      const was_ = craft.rotation.clone(); craft.rotation.set(0, 0, 0);
      renderer.setRenderTarget(shade); renderer.render(silhouette, from); renderer.setRenderTarget(null); renderer.render(scene, camera);
      craft.rotation.copy(was_);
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
      camera.quaternion.copy(view.quaternion); camera.fov = view.fov; camera.aspect = view.aspect; camera.view = view.view; camera.near = Math.max(0.02, (far - 22) * 0.5); camera.far = far + 400; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      // From the seat the windows show nothing of it: the last of them ends about 125 degrees right of the nose, and the wing tip only begins there.
      outside.visible = inside <= 0.98;
      for (const q of inner) q.visible = far < 45;
      // The sun reaches the whole airframe from outside, and from the seat only what comes through the windows, drawn finely.
      const seated = inside > 0.4, reach = seated ? 2.6 * FIT : 15.5, c = sun.shadow.camera;
      key.copy(o.light.uKey.value);
      if (seated) craft.localToWorld(sun.target.position.set(0, (4.4 - CABIN_FIT.y0) * FIT + CABIN_FIT.y1, (-14.9 + CABIN_FIT.gearWas) * FIT - GEAR)); else craft.localToWorld(sun.target.position.set(0, 3, 1));
      sun.position.copy(sun.target.position).addScaledVector(key, 60);
      if (c.right !== reach) { Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, near: 20, far: 100 }); c.updateProjectionMatrix(); sun.shadow.normalBias = seated ? 0.0084 : 0.035; sun.shadow.bias = seated ? -0.00028 : -0.0005; }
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
