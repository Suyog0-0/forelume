/**
 * The recorders on the flight deck in the Simple journey: glass profiles that rise from a slot in the side console for the hours
 * behind, and from the hood for the hours ahead. They are made as an aircraft's own light plates are: clear panels lit from their
 * edge, so what shines is the cut edge, and the edge is the value. Nothing stands behind them but the land.
 *
 * One rule holds all of it together: height is the value, on one printed scale per quantity that always includes
 * zero, with the scale's lines engraved in the glass itself. Readings are joined only when they are close enough to belong together;
 * a gap stays a gap, and the slot is seen to be empty there.
 */
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, Float32BufferAttribute, Group, LinearFilter, Mesh, PlaneGeometry, Points,
  RGBAFormat, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4,
} from "three";
import { CH, hourIndex, pairIndex, presence, ramp, scaleFor, stepOf, unrolled, within, type Pair, type Scale } from "../../../journey";
import { solarPosition } from "../../../solar";
import { DAY_MS, JOIN_MS, NPT_MS, valueAt, type Reading } from "../../../worldMath";
import { polyline, segments } from "../kit";
import { journey, type AheadMetric } from "../journeyStore";
import type { EnvContext } from "../stage";
import { clock } from "../words";
import type { JourneyData } from "../worldData";
import { AHEAD_FROM } from "./departure";

/** Width of one hour, in world units: while a day is read, and while the week is. */
export const HOUR_W = 0.62, WEEK_W = 0.122;
const TALL = 6.2; // world units for the full height of any scale
const BASE = 0.3;
const HOUR = 3_600_000;
const LANE = 1.25; // height of 100 % on the rain lane

const METRICS: Array<{ id: AheadMetric; unit: string; smallest: number; digits: number; name: string }> = [
  { id: "temperature_2m", unit: "°C", smallest: 5, digits: 1, name: "Temperature" },
  { id: "precipitation_probability", unit: "%", smallest: 100, digits: 0, name: "Rain chance" },
  { id: "precipitation", unit: "mm", smallest: 2, digits: 1, name: "Rainfall" },
  { id: "wind_speed_10m", unit: "km/h", smallest: 20, digits: 0, name: "Wind" },
];
/** The smallest top each "now" scale may have, so a calm day does not look dramatic. */
const SMALLEST = { temperature: 5, wind: 20, visibility: 10 } as const;

const ease = (from: number, to: number, rate: number, dt: number) => (dt === 0 ? to : to + (from - to) * Math.exp(-rate * dt));
const toY = (s: Scale) => (v: number) => BASE + ((v - s.min) / (s.max - s.min)) * TALL;
const degrees = (v: number) => `${Math.round(v)}°`;

/** What every part of the axis shares: where time falls, and how much of it is out. */
interface Axis { uW: { value: number }; uOut: { value: Vector2 }; uNight: { value: number } }

const AXIS = /* glsl */ `uniform float uW, uNight; uniform vec2 uOut;`;
const CUT = /* glsl */ `if (vH < uOut.x || vH > uOut.y) discard;`;

/** Values joined where they may be, as runs of hours from now and heights. */
function runsOf(points: Reading[], nowMs: number, y: (v: number) => number) {
  const runs: Array<Array<{ h: number; y: number }>> = [];
  points.forEach((q, i) => {
    const before = points[i - 1], at = { h: (q.ms - nowMs) / HOUR, y: y(q.v) };
    if (before && q.ms - before.ms <= JOIN_MS) runs[runs.length - 1].push(at); else runs.push([at]);
  });
  return runs.filter((r) => r.length > 1);
}

/** A solid line through the values. Its middle is the value; its thickness does not change when time is drawn closer. */
function wire(points: Reading[], color: Color, nightColor: Color, y: (v: number) => number, nowMs: number, axis: Axis, z: number, radius: number) {
  const SIDES = 10, h: number[] = [], yy: number[] = [], slope: number[] = [], turn: number[] = [], index: number[] = [];
  for (const run of runsOf(points, nowMs, y)) run.forEach((q, i) => {
    const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], ring = h.length;
    for (let k = 0; k < SIDES; k += 1) {
      h.push(q.h); yy.push(q.y); slope.push((b.y - a.y) / (b.h - a.h)); turn.push((k / SIDES) * Math.PI * 2);
      if (i < run.length - 1) { const c = ring + k, d = ring + ((k + 1) % SIDES); index.push(c, c + SIDES, d, d, c + SIDES, d + SIDES); }
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(h.flatMap((v, i) => [v, yy[i], 0]), 3));
  geo.setAttribute("aSlope", new Float32BufferAttribute(slope, 1)); geo.setAttribute("aTurn", new Float32BufferAttribute(turn, 1));
  geo.setIndex(index);
  const uniforms = { ...axis, uColor: { value: color }, uDark: { value: nightColor }, uAlpha: { value: 1 }, uR: { value: radius }, uZ: { value: z } };
  const mesh = new Mesh(geo, new ShaderMaterial({
    transparent: true, side: DoubleSide, uniforms,
    vertexShader: `${AXIS} uniform float uR, uZ; attribute float aSlope, aTurn; varying vec3 vN; varying float vH;
      void main() { vec2 t = normalize(vec2(uW, aSlope)); vec3 n = vec3(vec2(-t.y, t.x) * cos(aTurn), sin(aTurn)); vN = n; vH = position.x;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(position.x * uW, position.y, uZ) + n * uR, 1.0); }`,
    fragmentShader: `${AXIS} uniform vec3 uColor, uDark; uniform float uAlpha; varying vec3 vN; varying float vH;
      void main() { ${CUT} vec3 n = normalize(vN); float up = 0.5 + 0.5 * dot(n, normalize(vec3(-0.3, 0.8, 0.5)));
        float core = pow(max(n.z, 0.0), 2.0); gl_FragColor = vec4(mix(uColor, uDark, uNight) * (0.8 + 0.3 * up) + 0.14 * core, uAlpha * (0.55 + 0.45 * core));\n#include <colorspace_fragment>\n }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 5;
  return { mesh, uniforms, set(alpha: number) { mesh.visible = alpha > 0.01 && index.length > 0; uniforms.uAlpha.value = alpha; mesh.material.depthWrite = alpha > 0.6; } };
}

/** A body made of light: thin face on, bright toward its edges. */
function light(color: Color, o: { body?: number; alpha?: number } = {}) {
  const uniforms = { uColor: { value: color.clone() }, uAlpha: { value: o.alpha ?? 1 }, uBody: { value: o.body ?? 0.5 } };
  return Object.assign(new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: "varying vec3 vN, vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform vec3 uColor; uniform float uAlpha, uBody; varying vec3 vN, vV; void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColor * (0.82 + 0.5 * f * f), uAlpha * (uBody + (1.0 - uBody) * pow(f, 1.6)));\n#include <colorspace_fragment>\n }",
  }), { fade: (a: number) => { uniforms.uAlpha.value = a; } });
}

/** A standing plate lit from its edge, its size given in world units. Below `uLow` it is only the glass that carries the part above. */
function plateOf(color: Color) {
  const uniforms = { uColor: { value: color.clone() }, uAlpha: { value: 0 }, uOn: { value: 0 }, uLow: { value: 0 }, uSize: { value: new Vector3(1, 1, 1) } };
  return new ShaderMaterial({
    transparent: true, uniforms, depthWrite: false,
    vertexShader: "uniform vec3 uSize; varying vec3 vN, vP; void main() { vN = normal; vP = position * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uColor, uSize; uniform float uAlpha, uOn, uLow; varying vec3 vN, vP;
      void main() { float x = uSize.x * 0.5 - abs(vP.x), top = uSize.y - vP.y, w = fwidth(x), v = fwidth(top), held = smoothstep(uLow - v, uLow + v, vP.y);
        float edge = max(1.0 - smoothstep(w, w * 2.2, x), max(1.0 - smoothstep(v, v * 2.2, top), uLow > 0.01 ? 1.0 - smoothstep(v, v * 2.2, abs(vP.y - uLow)) : 0.0)) * held;
        float glow = held * (0.16 + 0.5 * exp(-top * 1.5) + 0.12 * exp(-x * 5.0)) * (0.8 + 0.6 * uOn), cut_ = step(0.5, vN.y);
        vec3 c = mix(vec3(0.016, 0.026, 0.046), uColor, clamp(max(max(edge * (0.7 + 0.3 * uOn), cut_), glow), 0.0, 1.0));
        gl_FragColor = vec4(c, uAlpha * max(max(edge * 0.95, cut_ * 0.9), mix(0.34, 0.74, held)));\n#include <colorspace_fragment>\n }`,
  });
}

/** A sheet between two heights along the axis: under a line, or between two of them. */
function sheet(strips: Array<Array<{ h: number; a: number; b: number }>>, axis: Axis, z: number, body: string, extra: Record<string, { value: unknown }>) {
  const pos: number[] = [], side: number[] = [], index: number[] = [];
  for (const s of strips) s.forEach((q, i) => {
    const n = side.length;
    pos.push(q.h, q.a, 0, q.h, q.b, 0); side.push(q.a - q.b, q.b - q.a);
    if (i < s.length - 1) index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  });
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3)); geo.setAttribute("aSide", new Float32BufferAttribute(side, 1)); geo.setIndex(index);
  const uniforms = { ...axis, ...extra, uAlpha: { value: 1 }, uZ: { value: z } };
  const mesh = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms,
    vertexShader: `${AXIS} uniform float uZ; attribute float aSide; varying float vH, vY, vSide; void main() { vH = position.x; vY = position.y; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * uW, position.y, uZ, 1.0); }`,
    fragmentShader: `${AXIS} uniform float uAlpha; varying float vH, vY, vSide; ${body}`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  return { mesh, set(alpha: number) { mesh.visible = alpha > 0.01 && index.length > 0; uniforms.uAlpha.value = alpha; } };
}

export function createTimeline(ctx: EnvContext, data: JourneyData) {
  const p = ctx.palette;
  const group = new Group();
  const { nowMs, pairs, hours, days, measures, week } = data;
  const hourOf = (ms: number) => (ms - nowMs) / HOUR;
  /** Light can only be read against something darker, so it keeps the dark theme's colours in both. */
  const ink = { value: 1 };
  const axis: Axis = { uW: { value: HOUR_W }, uOut: { value: new Vector2(0, 0) }, uNight: ink };
  const xOf = (ms: number) => hourOf(ms) * axis.uW.value;
  const g = () => journey.get().g;
  const inAhead = () => g() > 11.5 && g() < 13.5;
  const behindOn = () => presence(g(), CH.behind) > 0.5, aheadOn = () => presence(g(), CH.ahead) > 0.5, weekOn = () => presence(g(), CH.week) > 0.6;
  const obsNight = new Color("#fdba74"), fcNight = new Color("#6ea8fe"), inkNight = new Color("#e6ebf2");
  const obsInk = obsNight, fcInk = fcNight, warmInk = obsNight;

  const temps = [...data.observed, ...data.modelled].map((q) => q.v).concat(week.map((q) => q.v), days.flatMap((d) => [d.low, d.high]).filter((v): v is number => v !== null));
  const tempScale = scaleFor(temps.length ? temps : [0], SMALLEST.temperature);
  const tempY = toY(tempScale);
  const past = <T extends Reading>(list: T[]) => list.filter((q) => q.ms <= nowMs && q.ms >= nowMs - 24 * HOUR);
  const observed = past(data.observed);
  const modelNow = valueAt(data.modelled, nowMs) ?? valueAt([...data.modelled, ...week].sort((a, b) => a.ms - b.ms), nowMs);
  const modelPast = modelNow === null ? past(data.modelled) : [...past(data.modelled).filter((q) => q.ms < nowMs), { ms: nowMs, v: modelNow }];
  const modelNext = (modelNow === null ? [] : [{ ms: nowMs, v: modelNow }]).concat(week.filter((q) => q.ms > nowMs));

  // ---- Scales, and what the slot itself carries ----------------------------------------------
  const scales = METRICS.map((m) => ({ ...m, scale: m.id === "temperature_2m" ? tempScale : scaleFor(hours.map((h) => h[m.id]).filter((v): v is number => v !== null), m.smallest) }));
  // Differences have a scale of their own, zero in the middle, so a temperature is never read off them.
  const far = scaleFor(pairs.map((q) => Math.abs(q.fc - q.obs)), 2).max, diffScale: Scale = { min: -far, max: far, ticks: [-far, -far / 2, 0, far / 2, far] };
  const diffOn = () => journey.get().shown === "diff" && behindOn();
  const shownMetric = () => (inAhead() ? scales.find((s) => s.id === journey.get().metric)! : diffOn() ? { ...scales[0], scale: diffScale } : scales[0]);
  const endH = Math.max(24, days.length ? (days[days.length - 1].startMs + DAY_MS - nowMs) / HOUR : 24);
  const startH = days.length ? Math.min(0, hourOf(days[0].startMs)) : 0;

  // Where no report arrived, and how dark each hour is: read by the slot's own strip from a map 24 h back to the week's end.
  const gaps: Array<[number, number]> = [];
  [{ ms: nowMs - 24 * HOUR }, ...observed, { ms: nowMs }].forEach((q, i, all) => { if (i && q.ms - all[i - 1].ms > JOIN_MS) gaps.push([hourOf(all[i - 1].ms), hourOf(q.ms)]); });
  const STEPS = 1024, spanH = endH + 24;
  const strip = new Uint8Array(STEPS * 4);
  for (let i = 0; i < STEPS; i += 1) {
    const h = -24 + ((i + 0.5) / STEPS) * spanH, sun = solarPosition(new Date(nowMs + h * HOUR), data.lat, data.lon).elevationDeg;
    strip.set([(1 - ramp(-7, 1, sun)) * 255, gaps.some(([a, b]) => h > a && h < b) ? 255 : 0, 0, 255], i * 4);
  }
  const hoursMap = new DataTexture(strip, STEPS, 1, RGBAFormat);
  Object.assign(hoursMap, { magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
  const localNow = (((nowMs + NPT_MS) % DAY_MS) + DAY_MS) % DAY_MS / HOUR;
  const board = {
    ...axis, uHours: { value: hoursMap }, uSpan: { value: new Vector2(-24, spanH) }, uLocal: { value: localNow }, uEvery: { value: 3 }, uAlpha: { value: 0 },
    uTicks: { value: new Float32Array(8) }, uCount: { value: 0 }, uTop: { value: BASE + TALL }, uBase: { value: BASE }, uWeek: { value: 0 }, uFit: { value: new Vector4(0, 0, 1, 1) },
  };
  /** The front of the slot: pale where the sun is up, dark where it is not, notched at the hours, and struck through where no report came. */
  const band = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: board,
    vertexShader: `${AXIS} uniform vec4 uFit; varying vec2 vAt; varying float vH; void main() { vAt = position.xy * uFit.zw + uFit.xy; vH = vAt.x / uW; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${AXIS} uniform sampler2D uHours; uniform vec2 uSpan; uniform float uLocal, uEvery, uAlpha; varying vec2 vAt; varying float vH;
      float rule(float d, float w) { float f = fwidth(d); return 1.0 - smoothstep(w * f, (w + 1.0) * f, abs(d)); }
      void main() { ${CUT}
        vec4 k = texture2D(uHours, vec2((vH - uSpan.x) / uSpan.y, 0.5));
        vec3 c = mix(vec3(0.46, 0.43, 0.36), vec3(0.014, 0.024, 0.056), k.r), notch = mix(vec3(0.03), vec3(0.45, 0.52, 0.62), k.r);
        c = mix(c, vec3(0.02), k.g * 0.85); c = mix(c, vec3(0.34, 0.36, 0.39), k.g * step(fract((vAt.x - vAt.y) * 4.0), 0.28));
        c = mix(c, notch, rule(abs(fract((vH + uLocal) / uEvery + 0.5) - 0.5) * uEvery * uW, 0.4));
        c = mix(c, vec3(0.9, 0.93, 0.97), rule(abs(fract((vH + uLocal) / 24.0 + 0.5) - 0.5) * 24.0 * uW, 0.9));
        gl_FragColor = vec4(c, uAlpha);\n#include <colorspace_fragment>\n }`,
  }));
  band.renderOrder = 6; band.frustumCulled = false; band.position.set(0, 0.13, 0.3);
  /** The scale stands at the left end, a plate of its own with a mark at every number beside it. */
  const ruler = new Mesh(new PlaneGeometry(0.2, 1).translate(0, 0.5, 0), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: board,
    vertexShader: `uniform float uTop; varying vec2 vAt; void main() { vAt = vec2(position.x, position.y * uTop); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, vAt.y, position.z, 1.0); }`,
    fragmentShader: `uniform float uTicks[8], uTop, uAlpha; uniform int uCount; varying vec2 vAt;
      void main() { float f = fwidth(vAt.y), mark = 0.0, w = fwidth(vAt.x);
        for (int i = 0; i < 8; i++) if (i < uCount) { mark = max(mark, 1.0 - smoothstep(0.8 * f, 1.8 * f, abs(vAt.y - uTicks[i]))); if (i + 1 < uCount) mark = max(mark, step(vAt.x, -0.02) * 0.6 * (1.0 - smoothstep(0.4 * f, 1.4 * f, abs(vAt.y - 0.5 * (uTicks[i] + uTicks[i + 1]))))); }
        float edge = 1.0 - smoothstep(w, 2.0 * w, 0.1 - abs(vAt.x));
        gl_FragColor = vec4(mix(vec3(0.016, 0.026, 0.046), vec3(0.72, 0.80, 0.92), max(mark, edge * 0.45)), uAlpha * max(0.72, mark));\n#include <colorspace_fragment>\n }`,
  }));
  ruler.renderOrder = 6; ruler.frustumCulled = false;
  // The line of light at the foot of the glass, and the line a difference is measured from.
  const footMat = light(new Color("#9cc0f2")), foot = new Mesh(new BoxGeometry(1, 0.03, 0.03), footMat), zeroMat = light(new Color("#e6ebf2"), { body: 0.9 }), zero = new Mesh(new BoxGeometry(1, 0.04, 0.04), zeroMat);
  foot.renderOrder = 3; zero.renderOrder = 6; group.add(band, ruler, foot, zero);
  /** Glass under a line: smoked so that it can be read against daylight, brightest just under the cut edge, with the scale engraved in it. */
  const GLASS = `uniform vec3 uTint; uniform float uTicks[8], uBase; uniform int uCount;
    void main() { ${CUT} float deep = max(0.0, vY - uBase - vSide), lit = 0.05 + 0.50 * exp(-deep * 3.2) + 0.09 * exp(-deep * 0.6), mark = 0.0, f = fwidth(vY);
      for (int i = 0; i < 8; i++) if (i < uCount) mark = max(mark, 1.0 - smoothstep(0.35 * f, 1.35 * f, abs(vY - uTicks[i])));
      vec3 c = mix(vec3(0.014, 0.024, 0.044), uTint, lit); c = mix(c, vec3(0.74, 0.82, 0.94), mark * 0.42);
      gl_FragColor = vec4(c, uAlpha * (0.76 + 0.10 * exp(-deep * 2.0)));\n#include <colorspace_fragment>\n }`;
  const glassUnder = (list: Reading[], y: (v: number) => number, tint: Color, z: number) => sheet(runsOf(list, nowMs, y).map((run) => run.map((q) => ({ h: q.h, a: BASE, b: q.y }))), axis, z, GLASS, { uTint: { value: tint }, uTicks: board.uTicks, uCount: board.uCount, uBase: board.uBase });

  // ---- Printed scale and hours ---------------------------------------------------------------
  const leftEdge = () => axis.uOut.value.x * axis.uW.value;
  for (let i = 0; i < 8; i += 1) {
    const label = ctx.label({ text: "", kind: "mute", at: () => {
      const s = shownMetric().scale, v = s.ticks[i] ?? s.max;
      label.set(s.ticks[i] === undefined ? "" : `${s === diffScale && v > 0 ? "+" : ""}${v < 0 ? "−" : ""}${Math.abs(v)} ${shownMetric().unit}`);
      return new Vector3(leftEdge() - 0.85 * (axis.uW.value < 0.3 ? 1.3 : 1), toY(s)(v) - 0.2, 0);
    }, when: () => (behindOn() || aheadOn() || weekOn()) && i < shownMetric().scale.ticks.length });
  }
  /** Where the cut edge is at a moment, so that what names it can stand on it. */
  const edgeAt = (ms: number) => { const m = shownMetric(), list = m.id === "temperature_2m" || !inAhead() ? (ms <= nowMs ? modelPast : modelNext) : hours.map((h) => ({ ms: h.ms, v: h[m.id] ?? 0 })); return diffOn() ? BASE + TALL * 0.8 : toY(m.scale)(valueAt(list, ms) ?? 0); };
  const first = Math.ceil((localNow - 24) / 3) * 3 - localNow;
  for (let h = first; h <= 24; h += 3) {
    const ms = nowMs + h * HOUR;
    if (Math.abs(h) < 0.9) continue;
    ctx.label({ text: clock(ms), kind: "mute", minor: (Math.round((h - first) / 3) % 2) === 1, at: () => new Vector3(xOf(ms), -0.95, 0.4), when: () => (h < 0 ? behindOn() && h > axis.uOut.value.x : aheadOn()) });
  }
  ctx.label({ text: "Now", sub: clock(nowMs), kind: "plain", at: () => new Vector3(0, edgeAt(nowMs) + 0.3, 0), when: () => behindOn() || aheadOn() });

  // ---- Now: two plates, one scale ------------------------------------------------------------
  const posts = new Group();
  group.add(posts);
  const tangent = new Vector3(-1, 0, 0);
  const nowAt = new Vector3(0, 0, 0);
  const postBase = BASE;
  const postY = (s: Scale) => (v: number) => postBase + ((v - s.min) / (s.max - s.min)) * TALL;
  const nowScales = Object.fromEntries(measures.map((m) => [m.id, m.id === "temperature" ? tempScale : scaleFor([m.obs, m.fc].filter((v): v is number => v !== null), SMALLEST[m.id])])) as Record<string, Scale>;
  const measure = () => measures.find((m) => m.id === journey.get().measure) ?? measures[0];
  const block = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const post = (color: Color, side: 1 | -1) => {
    const mat = plateOf(color), body = new Mesh(block, mat); body.renderOrder = 4;
    const reach = new Mesh(new CylinderGeometry(0.014, 0.014, 1, 8), light(color, { body: 0.9 }));
    reach.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tangent);
    const stand = new Group();
    stand.add(body);
    posts.add(stand, reach);
    const set = (h: number, width: number, alpha: number) => { body.scale.copy(mat.uniforms.uSize.value.set(1.15 * width, postBase + h, 0.12)); mat.uniforms.uAlpha.value = alpha; body.visible = alpha > 0.01; };
    return { set, stand, reach, side, height: 0, at: new Vector3() };
  };
  const obsPost = post(obsNight, 1), fcPost = post(fcNight, -1);
  const ladder = segments(Array.from({ length: 7 }, (_, i) => [0, i, 0, 0.42, i, 0]).flat(), inkNight, { width: 1.4, opacity: 0.75 });
  const spine = polyline([new Vector3(), new Vector3(0, TALL, 0)], inkNight, { width: 1.4, opacity: 0.75 });
  const ladderGroup = new Group();
  ladderGroup.add(ladder, spine);
  ladderGroup.position.copy(nowAt).addScaledVector(tangent, 2.15).setY(postBase);
  ladderGroup.rotation.y = Math.PI;
  posts.add(ladderGroup);
  const readingsOn = () => presence(g(), CH.readings) > 0.5;
  const rungs = Array.from({ length: 7 }, (_, i) => ctx.label({
    text: "", kind: "mute",
    at: () => { const s = nowScales[measure().id]; return ladderGroup.position.clone().addScaledVector(tangent, 0.75).setY(postY(s)(s.ticks[i] ?? s.max) - 0.06); },
    when: () => readingsOn() && i < nowScales[measure().id].ticks.length,
  }));
  const postLabel = (which: "obs" | "fc") => ctx.label({
    text: which === "obs" ? "Airport" : "Open-Meteo", kind: which, at: () => (which === "obs" ? obsPost : fcPost).at, when: () => readingsOn() && measure()[which] !== null,
    inspect: which === "obs"
      ? { id: "post-obs", title: "Measured at the airport", body: "The height of the orange plate is the value in the latest airport report, read against the marked scale.", zoom: 0.8 }
      : { id: "post-fc", title: "Estimated by Open-Meteo", body: "The height of the blue plate is the model's value for the same time, on the same scale. It is a calculation, not a measurement.", zoom: 0.8 },
  });
  const obsLabel = postLabel("obs"), fcLabel = postLabel("fc");

  // ---- Last 24 hours -------------------------------------------------------------------------
  const obsWire = wire(observed, p.obs, obsNight, tempY, nowMs, axis, 0.05, 0.062);
  const fcWire = wire(modelPast, p.fc, fcNight, tempY, nowMs, axis, -0.05, 0.05);
  // The space between them, in the colour of whichever is warmer; only between matched hours that follow on from each other.
  const joined: Pair[][] = [];
  pairs.forEach((q, i) => { const b = pairs[i - 1]; if (b && q.ms - b.ms <= JOIN_MS) joined[joined.length - 1].push(q); else joined.push([q]); });
  const between = sheet(joined.filter((r) => r.length > 1).map((r) => r.map((q) => ({ h: hourOf(q.ms), a: tempY(q.obs), b: tempY(q.fc) }))), axis, -0.02,
    `uniform vec3 uObs, uFc; void main() { ${CUT} gl_FragColor = vec4(vSide > 0.0 ? uObs : uFc, uAlpha * 0.30);\n#include <colorspace_fragment>\n }`, { uObs: { value: obsInk }, uFc: { value: fcInk } });
  /** Differences stood on a line of their own, when that is what is asked for. */
  const diffY = toY(diffScale), zeroY = diffY(0);
  const diffWire = wire(pairs.map((q) => ({ ms: q.ms, v: q.fc - q.obs })), p.ink, inkNight, diffY, nowMs, axis, 0.05, 0.055);
  const diffFill = sheet(joined.filter((r) => r.length > 1).map((r) => r.map((q) => ({ h: hourOf(q.ms), a: diffY(q.fc - q.obs), b: zeroY }))), axis, 0,
    `uniform vec3 uObs, uFc; uniform float uZero; void main() { ${CUT} gl_FragColor = vec4(vY > uZero ? uObs : uFc, uAlpha * 0.35);\n#include <colorspace_fragment>\n }`, { uObs: { value: warmInk }, uFc: { value: fcInk }, uZero: { value: zeroY } });
  const obsGlass = glassUnder(observed, tempY, obsNight, 0.04), fcGlass = glassUnder(modelPast, tempY, fcNight, -0.06);
  // Every report the airport sent, as its own bead.
  const beads = new BufferGeometry();
  beads.setAttribute("position", new Float32BufferAttribute(observed.flatMap((q) => [hourOf(q.ms), tempY(q.v), 0.13]), 3));
  const beadMat = new ShaderMaterial({
    transparent: true, uniforms: { ...axis, uColor: { value: p.obs }, uDark: { value: obsNight }, uScale: ctx.pointScale, uAlpha: { value: 0 } },
    vertexShader: `${AXIS} uniform float uScale; varying float vH; void main() { vH = position.x; vec4 mv = modelViewMatrix * vec4(position.x * uW, position.yz, 1.0); gl_PointSize = max(5.0, 0.2 * length(modelMatrix[0].xyz) * uScale / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${AXIS} uniform vec3 uColor, uDark; uniform float uAlpha; varying float vH; void main() { ${CUT} float r = length(gl_PointCoord - 0.5) * 2.0, w = fwidth(r); float a = 1.0 - smoothstep(1.0 - 2.0 * w, 1.0, r); if (a < 0.02) discard; gl_FragColor = vec4(mix(mix(vec3(1.0), vec3(0.02, 0.03, 0.05), uNight), mix(uColor, uDark, uNight), smoothstep(0.5, 0.5 + w, r)), a * uAlpha);\n#include <colorspace_fragment>\n }`,
  });
  const reports = new Points(beads, beadMat);
  reports.frustumCulled = false; reports.renderOrder = 6;
  group.add(fcGlass.mesh, obsGlass.mesh, fcWire.mesh, obsWire.mesh, between.mesh, diffWire.mesh, diffFill.mesh, reports);

  const peak = (list: Reading[], sign: 1 | -1) => list.reduce<Reading | null>((best, q) => (best === null || (q.v - best.v) * sign > 0 ? q : best), null);
  for (const [sign, word] of [[1, "High"], [-1, "Low"]] as const) {
    const o = peak(observed, sign), f = peak(hours.flatMap((h) => (h.temperature_2m === null ? [] : [{ ms: h.ms, v: h.temperature_2m }])), sign);
    if (o) ctx.label({ text: `${word} ${o.v.toFixed(0)} °C`, sub: clock(o.ms), kind: "obs", at: () => new Vector3(xOf(o.ms), tempY(o.v) + (sign > 0 ? 0.18 : -0.95), 0.1), when: () => behindOn() && !diffOn() && journey.get().shown !== "fc" });
    if (f) ctx.label({ text: `${word} ${f.v.toFixed(0)} °C`, sub: clock(f.ms), kind: "fc", at: () => new Vector3(xOf(f.ms), tempY(f.v) + (sign > 0 ? 0.18 : -0.95), 0.1), when: () => aheadOn() && journey.get().metric === "temperature_2m" });
  }
  for (const [a, b] of gaps) if (b - a > 2) ctx.label({ text: "No reports", sub: `${clock(nowMs + a * HOUR)} to ${clock(nowMs + b * HOUR)}`, kind: "plain", at: new Vector3(((a + b) / 2) * HOUR_W, BASE + TALL * 0.2, 0), when: behindOn });
  ctx.label({ text: "Model warmer", sub: "above the line", at: () => new Vector3(leftEdge() + 1.6, zeroY + 1.1, 0), when: diffOn });
  ctx.label({ text: "Model cooler", sub: "below the line", at: () => new Vector3(leftEdge() + 1.6, zeroY - 0.9, 0), when: diffOn });

  // ---- Next 24 hours -------------------------------------------------------------------------
  const ahead = scales.map((s) => {
    const list = s.id === "temperature_2m" ? modelNext : hours.filter((h) => h[s.id] !== null).map((h) => ({ ms: h.ms, v: h[s.id]! }));
    const line = wire(list, p.fc, fcNight, toY(s.scale), nowMs, axis, 0, 0.06), area = glassUnder(list, toY(s.scale), fcNight, -0.06);
    group.add(area.mesh, line.mesh);
    return { id: s.id, y: toY(s.scale), line, area, alpha: 0 };
  });
  // Sky conditions, named where they change and not once an hour.
  const turns = hours.filter((h, i) => i === 0 || h.condition !== hours[i - 1].condition);
  turns.forEach((h, i) => {
    const until = turns[i + 1]?.ms ?? (hours.at(-1)?.ms ?? h.ms) + HOUR;
    ctx.label({ text: h.condition, sub: `from ${clock(h.ms)}`, kind: "plain", minor: until - h.ms < 2 * HOUR, at: () => new Vector3(xOf((h.ms + until) / 2), edgeAt((h.ms + until) / 2) + 0.35, 0), when: () => aheadOn() });
  });

  // Rain chance stands in front of the slot, so it is there whatever the glass shows.
  const lane = new Group();
  lane.position.z = 0.62;
  const rainMat = light(fcNight, { body: 0.6 });
  const rainHours = hours.map((h) => { const m = new Mesh(block, rainMat); lane.add(m); return { m, at: h.ms + HOUR / 2, v: h.precipitation_probability ?? 0, w: 0.72 }; });
  const rainDays = days.map((d) => { const m = new Mesh(block, rainMat); lane.add(m); return { m, at: d.startMs + DAY_MS / 2, v: d.rain ?? 0, w: 11 }; });
  group.add(lane);
  const wettest = (list: Array<{ at: number; v: number }>) => list.reduce<{ at: number; v: number } | null>((b, q) => (b === null || q.v > b.v ? q : b), null);
  const wetHour = wettest(rainHours), wetDay = wettest(rainDays);
  const laneText = (top: { v: number } | null, dry: string) => (top === null ? "Rain chance not given" : top.v <= 0 ? dry : `Rain chance up to ${Math.round(top.v)}%`);
  ctx.label({ text: laneText(wetHour, "No rain expected: 0% every hour"), kind: wetHour && wetHour.v > 0 ? "fc" : "mute", at: () => (wetHour && wetHour.v > 0 ? new Vector3(xOf(wetHour.at), 0.14 + (wetHour.v / 100) * LANE, 0.62) : new Vector3(12 * axis.uW.value, -1.95, 0.4)), when: aheadOn });
  ctx.label({ text: laneText(wetDay, "No rain expected: 0% every day"), kind: wetDay && wetDay.v > 0 ? "fc" : "mute", at: () => (wetDay && wetDay.v > 0 ? new Vector3(xOf(wetDay.at), 0.14 + (wetDay.v / 100) * LANE, 0.62) : new Vector3((endH / 2) * axis.uW.value, -3.7, 0.4)), when: weekOn });

  // ---- The hand ------------------------------------------------------------------------------
  const hand = new Group();
  const staffMat = light(inkNight, { body: 0.8 });
  const staff = new Mesh(new CylinderGeometry(0.018, 0.018, 1, 10).translate(0, 0.5, 0), staffMat);
  staff.position.set(0, BASE, 0.22);
  const bead = (color: Color) => new Mesh(new SphereGeometry(0.17, 32, 22), light(color, { body: 0.85 }));
  const obsBead = bead(obsNight), fcBead = bead(fcNight), diffBead = bead(inkNight);
  for (const b of [obsBead, fcBead, diffBead]) { b.position.z = 0.22; hand.add(b); }
  hand.add(staff);
  group.add(hand);
  let handX = 0, handTop = BASE + TALL;
  const handLabel = ctx.label({ text: "", lead: true, at: () => new Vector3(handX, handTop + 0.1, 0.22), when: () => (behindOn() && pairs.length > 0) || (aheadOn() && hours.length > 0) });

  // ---- The week: each day a plate lit from its low to its high, the hourly curve running through them ----
  const blocks = days.map((d, i) => {
    if (d.low === null || d.high === null) return null;
    const mat = plateOf(fcNight), { uniforms } = mat, m = new Mesh(block, mat);
    m.renderOrder = 4;
    group.add(m);
    const [weekday, ...date] = d.label.split(" ");
    ctx.label({
      text: weekday, sub: date.join(" "), kind: "mute", at: () => new Vector3(xOf(d.startMs + DAY_MS / 2), -2.2, 0.4), when: weekOn,
    });
    ctx.label({
      text: degrees(d.high), sub: degrees(d.low), kind: "plain", at: () => new Vector3(xOf(d.startMs + DAY_MS / 2), tempY(d.high!) + 0.1, 0.2), when: weekOn,
      inspect: { id: `day-${i}`, title: d.label, body: `${d.condition}. Forecast low ${Math.round(d.low)} °C, high ${Math.round(d.high)} °C${d.rain === null ? "" : `, rain chance ${Math.round(d.rain)}%`}. The plate is lit from the low to the high; the line through it is the forecast hour by hour.`, zoom: 0.8 },
    });
    return { m, uniforms, low: tempY(d.low), high: tempY(d.high), mid: hourOf(d.startMs) + 12, grow: 0 };
  });

  // ---- Every frame ---------------------------------------------------------------------------
  let obsA = 0, fcA = 0, diff = 0;

  /** The hour the hand stands at, and the forecast hour it names. */
  const handHour = (at: number) => {
    if (!hours.length) return { ms: nowMs, index: -1 };
    const { probeMs } = journey.get();
    const k = within(at, CH.ahead) * (hours.length - 1), i = Math.floor(k);
    // Linger at each whole hour, the only moments the forecast states.
    const index = hourIndex(at, hours, probeMs);
    return { ms: probeMs === null ? hours[0].ms + (i + ramp(0.2, 0.8, k - i)) * HOUR : hours[index].ms, index };
  };

  function frame(at: number, dt: number) {
    const { shown, metric } = journey.get();
    const real = g();
    group.visible = presence(at, CH.readings, CH.week) > 0.001;
    if (!group.visible) return;
    // The plates rise out of the console, then close up into the first edge of the two lines.
    const rise = presence(at, CH.readings), closing = ramp(9, 9.7, at);
    posts.visible = rise > 0.01;
    const m = measure(), y = postY(nowScales[m.id]);
    for (const [q, v] of [[obsPost, m.obs], [fcPost, m.fc]] as const) {
      q.height = ease(q.height, v === null ? 0 : y(v) - postBase, 5, dt);
      // The second source follows the first.
      const late = q.side === 1 ? 0 : 0.12;
      const fills = at < 8.4 ? ramp(7.66 + late, 8.28 + late, at) : 1;
      const h = Math.max(0.002, q.height * fills), off = q.side * 0.8 * (1 - closing);
      q.reach.visible = v !== null;
      q.stand.position.copy(nowAt).addScaledVector(tangent, off).setY(0);
      q.set(h, at < 9 ? 1 : Math.max(0.12, 1 - closing), v === null ? 0 : fills * (1 - ramp(9.5, 9.75, at)));
      q.at.copy(q.stand.position).setX(q.stand.position.x - q.side * (1.5 + 0.2 * closing)).setY(postBase + h - 0.2);
      q.reach.position.copy(nowAt).setY(postBase + h);
      q.reach.scale.y = 2.4 * (1 - closing) * fills;
      q.reach.material.fade(ramp(0.6, 1, fills) * (1 - closing));
    }
    const scale = nowScales[m.id];
    ladder.geometry.instanceCount = scale.ticks.length;
    ladder.scale.y = TALL / Math.max(1, scale.ticks.length - 1);
    ladder.material.opacity = spine.material.opacity = 0.75 * rise;
    rungs.forEach((r, i) => r.set(scale.ticks[i] === undefined ? "" : `${scale.ticks[i]} ${m.unit}`));
    if (m.obs !== null) obsLabel.set(`${m.atLeast ? "at least " : ""}${m.obs.toFixed(m.digits)} ${m.unit}`, "Airport, measured");
    if (m.fc !== null) fcLabel.set(`${m.fc.toFixed(m.digits)} ${m.unit}`, "Open-Meteo, modelled");

    // The axis: back from now, then on past it, then the same hours drawn closer until the week fits.
    const weekK = ramp(13.12, 13.95, at), onward = at < AHEAD_FROM ? 0 : 1, out = ramp(AHEAD_FROM + 0.12, 11.97, at);
    const w = (axis.uW.value = HOUR_W * (WEEK_W / HOUR_W) ** weekK);
    const left = -unrolled(at) * (1 - onward) - 2.2 * onward * (1 - weekK) + startH * weekK;
    const right = 0.45 * ramp(9.2, 9.5, at) * (1 - onward) + (0.1 + 24.1 * out) * onward * (1 - weekK) + (onward > 0 ? endH : 0) * weekK;
    axis.uOut.value.set(left, right);
    const alpha = ramp(9.2, 9.5, at) * (1 - ramp(15, 15.6, at)), wide = Math.max(0.001, (right - left) * w), mid = ((left + right) / 2) * w;
    board.uAlpha.value = alpha; board.uWeek.value = weekK; board.uEvery.value = w > 0.35 ? 3 : 24;
    const s = shownMetric();
    s.scale.ticks.forEach((v, i) => { if (i < 8) board.uTicks.value[i] = toY(s.scale)(v); });
    board.uCount.value = Math.min(8, s.scale.ticks.length);
    band.visible = ruler.visible = alpha > 0.01; foot.visible = Math.max(rise, alpha) > 0.01; zero.visible = diff > 0.01;
    band.position.x = mid; band.scale.set(wide, 0.2, 1); board.uFit.value.set(mid, 0.13, wide, 0.2);
    board.uTop.value = BASE + TALL + 0.1; ruler.position.x = left * w - 0.24;
    foot.position.set(mid * alpha, BASE - 0.02, 0.05); foot.scale.x = Math.max(3.4 * rise * (1 - alpha), wide * alpha); footMat.fade(0.6 * Math.max(rise, alpha));
    zero.position.set(mid, zeroY, 0.06); zero.scale.x = wide; zeroMat.fade(diff * alpha);

    // What is measured and what is modelled, before now.
    const fadePast = 1 - ramp(13.1, 13.5, at), tempShown = metric === "temperature_2m" || !inAhead() ? 1 : 0;
    const want = (which: "obs" | "fc") => (shown === "both" || shown === which || real > 11.5 ? 1 : 0) * tempShown;
    obsA = ease(obsA, want("obs"), 8, dt); fcA = ease(fcA, want("fc"), 8, dt);
    diff = ease(diff, shown === "diff" && real <= 11.5 ? 1 : 0, 7, dt);
    const pastA = ramp(9.3, 9.45, at) * fadePast;
    obsWire.set(obsA * pastA);
    // The model's own morning stays, so the first day of the week is whole.
    fcWire.set(fcA * Math.max(pastA, weekK * (1 - ramp(15, 15.5, at))));
    fcWire.uniforms.uR.value = 0.05 - 0.008 * weekK; fcWire.uniforms.uZ.value = -0.05 + 0.6 * weekK;
    obsGlass.set(obsA * pastA); fcGlass.set(fcA * Math.max(pastA, weekK * (1 - ramp(15, 15.5, at))) * (obsA > 0.5 ? 0.55 : 1) * (1 - weekK)); between.set(Math.min(obsA, fcA) * pastA); diffWire.set(diff * pastA); diffFill.set(diff * pastA);
    beadMat.uniforms.uAlpha.value = obsA * pastA; reports.visible = obsA * pastA > 0.01;

    // And after it.
    const nextA = ramp(AHEAD_FROM, 11.55, at) * (1 - ramp(15, 15.5, at));
    for (const a of ahead) {
      a.alpha = ease(a.alpha, (inAhead() ? a.id === metric : a.id === "temperature_2m") ? 1 : 0, 8, dt);
      a.line.set(a.alpha * nextA); a.area.set(a.alpha * nextA * (1 - weekK));
      a.line.uniforms.uR.value = 0.06 - 0.018 * weekK;
      a.line.uniforms.uZ.value = 0.55 * weekK;
    }
    const laneA = ramp(11.75, 11.98, at) * (1 - ramp(15, 15.4, at));
    lane.visible = laneA > 0.01;
    for (const [list, k] of [[rainHours, 1 - ramp(13.15, 13.45, at)], [rainDays, ramp(13.6, 13.95, at)]] as const) for (const q of list) {
      const tall = (q.v / 100) * LANE * laneA * k;
      q.m.visible = tall > 0.004 && hourOf(q.at) < right;
      q.m.position.set(xOf(q.at), 0.02, 0); q.m.scale.set(q.w * w, Math.max(0.001, tall), 0.1);
    }

    // The hand names one hour: measured and modelled behind us, modelled only ahead.
    const handA = ramp(10, 10.35, at) * (1 - ramp(13.02, 13.2, at)), ahead24 = inAhead();
    hand.visible = handA > 0.05 && (ahead24 ? hours.length > 0 : pairs.length > 0);
    staffMat.fade(handA);
    if (hand.visible) {
      if (ahead24) {
        const now = handHour(at), h = hours[now.index], v = h[metric], spec = METRICS.find((x) => x.id === metric)!;
        handX = ease(handX, xOf(now.ms), journey.get().probeMs === null ? 14 : 10, dt);
        obsBead.visible = diffBead.visible = false; fcBead.visible = v !== null;
        if (v !== null) fcBead.position.y = ease(fcBead.position.y, ahead.find((a) => a.id === metric)!.y(v), 12, dt);
        handLabel.set(clock(h.ms), v === null ? "No value" : `${v.toFixed(spec.digits)} ${spec.unit}, forecast`);
      } else {
        const { probeMs } = journey.get(), q = pairs[pairIndex(real, pairs, nowMs, probeMs)], isDiff = shown === "diff", d = Number((q.fc - q.obs).toFixed(1));
        handX = ease(handX, xOf(q.ms), 10, dt);
        obsBead.visible = !isDiff && shown !== "fc"; fcBead.visible = !isDiff && shown !== "obs"; diffBead.visible = isDiff;
        obsBead.position.y = ease(obsBead.position.y, tempY(q.obs), 12, dt); fcBead.position.y = ease(fcBead.position.y, tempY(q.fc), 12, dt);
        diffBead.position.y = ease(diffBead.position.y, diffY(d), 12, dt);
        handLabel.set(clock(q.ms), isDiff ? `${d > 0 ? "+" : ""}${d.toFixed(1)} °C` : `${q.obs.toFixed(0)} °C measured, ${q.fc.toFixed(1)} °C modelled`);
      }
      hand.position.x = handX;
      // Just tall enough to clear what it points at.
      handTop = ease(handTop, Math.max(...[obsBead, fcBead, diffBead].filter((b) => b.visible).map((b) => b.position.y), BASE) + 1.5, 10, dt); staff.scale.y = handTop - BASE;
    }

    const today = days.length ? stepOf(real, CH.week, days.length) : -1;
    blocks.forEach((b, i) => {
      if (!b) return;
      const up = at < 14.5 ? ramp(13.45 + i * 0.05, 13.8 + i * 0.05, at) : 1 - ramp(15, 15.5, at);
      b.m.visible = up > 0.01;
      b.grow = ease(b.grow, i === today ? 1 : 0, 6, dt);
      b.m.scale.copy(b.uniforms.uSize.value.set(24 * w * 0.88, Math.max(0.01, b.high * up), 0.12 + 0.1 * b.grow)); b.uniforms.uLow.value = b.low * up;
      b.m.position.set(b.mid * w, 0, -0.1);
      b.uniforms.uAlpha.value = up; b.uniforms.uOn.value = b.grow;
    });
  }

  return {
    group, frame, handHour,
    weekMid: ((startH + endH) / 2) * WEEK_W, weekHalf: ((endH - startH) / 2) * WEEK_W,
    /** Pointing at the glass picks the nearest hour on it. */
    hourAt(x: number, y: number): number | null {
      const at = g();
      if (y < -0.6 || y > BASE + TALL + 0.8) return null;
      const list: Array<{ ms: number }> = at >= 10 && at <= 11.5 ? pairs : at > 11.5 && at <= 13.1 ? hours : [];
      let best: number | null = null, gap = 1.2;
      for (const q of list) { const d = Math.abs(hourOf(q.ms) - x / axis.uW.value); if (d < gap) { gap = d; best = q.ms; } }
      return best;
    },
    dispose() { hoursMap.dispose(); },
  };
}
