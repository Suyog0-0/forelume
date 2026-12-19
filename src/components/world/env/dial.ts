/**
 * The comparison instrument that stands on the flattened valley in the Simple journey:
 * two posts for now, two ribbons for the last 24 hours, the forecast for the next 24, and the week.
 *
 * One rule holds all of it together: height is the value, on one printed scale per quantity that always
 * includes zero. Both sources stand on the same circle, so the space between their edges is the difference.
 * Around the circle is the time of day, midnight north and noon south.
 */
import {
  BoxGeometry, BufferGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh,
  Quaternion, ShaderMaterial, ShadowMaterial, SphereGeometry, Vector3, type Texture,
} from "three";
import { CH, clamp01, hourBearing, hourIndex, nearestTurn, pairIndex, presence, ramp, scaleFor, stepOf, unrolled, widestPair, within, type Scale } from "../../../journey";
import { JOIN_MS, valueAt, type Reading } from "../../../worldMath";
import { circle, columnOf, glass, lacquer, polyline, RAD, rimOf, segments, solid, studio } from "../kit";
import { journey, type AheadMetric } from "../journeyStore";
import type { EnvContext } from "../stage";
import { clock } from "../words";
import type { JourneyData } from "../worldData";

export const DIAL_R = 8;
const TALL = 5; // world units for the full height of any scale
const BASE = 0.14;
const HOUR = 3_600_000;

const METRICS: Array<{ id: AheadMetric; unit: string; smallest: number; digits: number }> = [
  { id: "temperature_2m", unit: "°C", smallest: 5, digits: 1 },
  { id: "precipitation_probability", unit: "%", smallest: 100, digits: 0 },
  { id: "precipitation", unit: "mm", smallest: 2, digits: 1 },
  { id: "wind_speed_10m", unit: "km/h", smallest: 20, digits: 0 },
];
/** The smallest top each "now" scale may have, so a calm day does not look dramatic. */
const SMALLEST = { temperature: 5, wind: 20, visibility: 10 } as const;

export const onCircle = (bearing: number, r: number, y: number) => new Vector3(Math.sin(bearing * RAD) * r, y, -Math.cos(bearing * RAD) * r);
const ease = (from: number, to: number, rate: number, dt: number) => (dt === 0 ? to : to + (from - to) * Math.exp(-rate * dt));
const toY = (s: Scale) => (v: number) => BASE + ((v - s.min) / (s.max - s.min)) * TALL;

interface Ribbon { group: Group; show(hours: number, alpha: number): void }

/**
 * A curtain along the circle under a solid rail, unrolled hour by hour away from now.
 * The top of the rail is the value. The unrolling is cut in the shader, so its edge travels smoothly.
 */
function ribbon(points: Reading[], color: Color, y: (v: number) => number, nowMs: number, dir: 1 | -1, r: number, env: Texture): Ribbon {
  const group = new Group();
  const runs: Reading[][] = [];
  points.forEach((q, i) => {
    const before = points[i - 1];
    if (!before || q.ms - before.ms > JOIN_MS) { runs.push([q]); return; }
    const steps = Math.max(1, Math.ceil((q.ms - before.ms) / (7.5 * 60_000)));
    for (let k = 1; k <= steps; k += 1) runs[runs.length - 1].push({ ms: before.ms + ((q.ms - before.ms) * k) / steps, v: before.v + ((q.v - before.v) * k) / steps });
  });
  const R = 0.075, SIDES = 10;
  const wall = { pos: [] as number[], up: [] as number[], key: [] as number[], index: [] as number[] };
  const rail = { pos: [] as number[], normal: [] as number[], key: [] as number[], index: [] as number[] };
  for (const run of runs) {
    if (run.length < 2) continue;
    const spot = run.map((q) => onCircle(hourBearing(q.ms), r, y(q.v) - R));
    run.forEach((q, i) => {
      const key = (dir * (q.ms - nowMs)) / HOUR, at = spot[i];
      const n = wall.key.length;
      wall.pos.push(at.x, BASE, at.z, at.x, at.y, at.z); wall.up.push(0, 1); wall.key.push(key, key);
      const along = spot[Math.min(run.length - 1, i + 1)].clone().sub(spot[Math.max(0, i - 1)]).normalize();
      const out = new Vector3(at.x, 0, at.z).normalize(), up = new Vector3().crossVectors(along, out).normalize();
      if (up.y < 0) up.negate();
      const ring = rail.key.length;
      for (let k = 0; k < SIDES; k += 1) {
        const a = (k / SIDES) * Math.PI * 2, nx = out.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        rail.pos.push(at.x + nx.x * R, at.y + nx.y * R, at.z + nx.z * R); rail.normal.push(nx.x, nx.y, nx.z); rail.key.push(key);
      }
      if (i === run.length - 1) return;
      wall.index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      for (let k = 0; k < SIDES; k += 1) { const c = ring + k, d = ring + ((k + 1) % SIDES); rail.index.push(c, d, c + SIDES, d, d + SIDES, c + SIDES); }
    });
  }
  if (!wall.index.length) return { group, show: () => {} };
  const uHours = { value: 0 }, uAlpha = { value: 1 };
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(wall.pos, 3));
  geo.setAttribute("aUp", new Float32BufferAttribute(wall.up, 1));
  geo.setAttribute("aKey", new Float32BufferAttribute(wall.key, 1));
  geo.setIndex(wall.index);
  const curtain = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uColor: { value: color }, uAlpha, uHours },
    vertexShader: "attribute float aUp, aKey; varying float vUp, vKey; void main() { vUp = aUp; vKey = aKey; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // Denser toward the value, with a fine pleat at each whole hour and a bright leading edge while it unrolls.
    fragmentShader: "uniform vec3 uColor; uniform float uAlpha, uHours; varying float vUp, vKey; void main() { if (vKey > uHours) discard; float w = fwidth(vKey); float pleat = 1.0 - smoothstep(w, w * 2.2, abs(fract(vKey + 0.5) - 0.5)); float lead = exp(-(uHours - vKey) * 7.0) * step(uHours, 23.9); gl_FragColor = vec4(uColor, uAlpha * (mix(0.10, 0.46, vUp * vUp) + 0.16 * pleat + 0.3 * lead));\n#include <colorspace_fragment>\n}",
  }));
  curtain.renderOrder = 2;
  const tube = new BufferGeometry();
  tube.setAttribute("position", new Float32BufferAttribute(rail.pos, 3));
  tube.setAttribute("normal", new Float32BufferAttribute(rail.normal, 3));
  tube.setAttribute("aKey", new Float32BufferAttribute(rail.key, 1));
  tube.setIndex(rail.index);
  const material = lacquer(color, env, { rough: 0.35 });
  material.side = DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHours = uHours;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float aKey; varying float vKey;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKey = aKey;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uHours; varying float vKey;").replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (vKey > uHours) discard;");
  };
  const edge = new Mesh(tube, material);
  edge.renderOrder = 3;
  edge.frustumCulled = curtain.frustumCulled = false;
  group.add(curtain, edge);
  return {
    group,
    show(hours, alpha) {
      group.visible = hours > 0.001 && alpha > 0.01;
      uHours.value = hours; uAlpha.value = alpha; material.opacity = alpha;
    },
  };
}

export function createDial(ctx: EnvContext, data: JourneyData) {
  const p = ctx.palette;
  const group = new Group();
  const env = studio(ctx.renderer);
  const { nowMs, pairs, hours, days, measures } = data;
  const nowB = hourBearing(nowMs);
  const weekB = nowB + 35 + 360;
  const widest = widestPair(pairs);

  const temps = [...data.observed, ...data.modelled].map((q) => q.v).concat(days.flatMap((d) => [d.low, d.high]).filter((v): v is number => v !== null));
  const tempScale = scaleFor(temps.length ? temps : [0], SMALLEST.temperature);
  const tempY = toY(tempScale);
  const g = () => journey.get().g;
  const inAhead = () => g() > 7.5;
  const fmt = (v: number, digits: number) => v.toFixed(digits);

  // ---- The face of the dial ------------------------------------------------------------------
  const face = new Group();
  const marks: number[] = [];
  for (let h = 0; h < 24; h += 1) {
    const long = h % 6 === 0;
    marks.push(...onCircle(h * 15, DIAL_R + (long ? 0.12 : 0.22), BASE + 0.008).toArray(), ...onCircle(h * 15, DIAL_R + 0.38, BASE + 0.008).toArray());
  }
  const ceramic = lacquer(p.body.clone().multiplyScalar(p.dark ? 1 : 0.62), env, { rough: 0.5, env: 0.5 }), steel = lacquer(p.metal, env, { rough: 0.3, metal: 0.85, env: 1.1 });
  const rim = rimOf(DIAL_R - 0.42, DIAL_R + 0.42, BASE, ceramic), lip = rimOf(DIAL_R + 0.42, DIAL_R + 0.5, BASE + 0.02, steel);
  const ticks = segments(marks, p.ink, { width: 1.4, opacity: 0.75 });
  face.add(rim, lip, ticks);
  group.add(face);
  // The instrument's shadow on the land, from the same light.
  const under = new Mesh(new CircleGeometry(12.5, 64), new ShadowMaterial({ opacity: 0.3 }));
  under.rotation.x = -Math.PI / 2; under.position.y = 0.075; under.receiveShadow = true;
  group.add(under);
  const faceOn = () => presence(g(), CH.behind, CH.ahead) > 0.5;
  for (const h of [0, 6, 12, 18]) ctx.label({ text: `${String(h).padStart(2, "0")}:00`, kind: "mute", at: onCircle(h * 15, DIAL_R + 1.25, 0.1), when: faceOn });

  /** Rings at round values, named on the viewer's side. */
  const rings = METRICS.map((m) => {
    const scale = m.id === "temperature_2m" ? tempScale : scaleFor(hours.map((h) => h[m.id]).filter((v): v is number => v !== null), m.smallest);
    const y = toY(scale);
    const set = new Group();
    const lines = scale.ticks.slice(1).map((v) => polyline(circle(DIAL_R, y(v), 128), p.contour, { width: 1, opacity: 0.45 }));
    if (lines.length) set.add(...lines);
    group.add(set);
    const on = () => {
      const at = g();
      if (presence(at, CH.behind, CH.week) < 0.5) return false;
      if (at < 9.5 && at > 7.5) return journey.get().metric === m.id;
      return m.id === "temperature_2m" && !(journey.get().shown === "diff" && at <= 7.5);
    };
    for (const v of scale.ticks) ctx.label({ text: `${v} ${m.unit}`, kind: "mute", minor: true, at: () => onCircle(ctx.bearing() + (inAhead() && g() < 9.5 ? 76 : -76), DIAL_R + 0.4, y(v) + 0.1), when: on });
    return { id: m.id, set, lines, y, on, alpha: 0 };
  });

  // ---- Now: two posts, one scale -------------------------------------------------------------
  const posts = new Group();
  group.add(posts);
  const tangent = new Vector3(Math.cos(nowB * RAD), 0, Math.sin(nowB * RAD));
  const nowAt = onCircle(nowB, DIAL_R, 0);
  const scales = Object.fromEntries(measures.map((m) => {
    if (m.id === "temperature") return [m.id, tempScale];
    return [m.id, scaleFor([m.obs, m.fc].filter((v): v is number => v !== null), SMALLEST[m.id])];
  })) as Record<string, Scale>;
  const measure = () => measures.find((m) => m.id === journey.get().measure) ?? measures[0];
  const full = new CylinderGeometry(0.47, 0.47, TALL, 56, 1, true);
  const post = (color: Color, side: 1 | -1) => {
    const body = columnOf(color, env, 0.36);
    // A clear tube to the top of the scale: what is empty is as readable as what is filled.
    const tube = new Mesh(full, glass(p.dark ? p.ink : new Color("#ffffff")));
    tube.position.y = BASE + TALL / 2; tube.renderOrder = 4;
    const seat = rimOf(0.02, 0.74, BASE, ceramic, 56), collar = rimOf(0.47, 0.56, BASE + 0.07, steel, 56);
    seat.castShadow = true;
    const reach = new Mesh(new CylinderGeometry(0.016, 0.016, 1, 8), solid(color, { glow: 0.5, opacity: 0.999 }));
    reach.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tangent);
    const stand = new Group();
    stand.add(body.group, tube, seat, collar);
    posts.add(stand, reach);
    return { body, tube, seat, collar, stand, reach, side, height: 0, at: new Vector3() };
  };
  const obsPost = post(p.obs, 1);
  const fcPost = post(p.fc, -1);
  const ladder = segments(Array.from({ length: 7 }, (_, i) => [0, i, 0, 0.42, i, 0]).flat(), p.ink, { width: 1.4, opacity: 0.75 });
  const spine = polyline([new Vector3(), new Vector3(0, TALL, 0)], p.ink, { width: 1.4, opacity: 0.75 });
  const ladderGroup = new Group();
  ladderGroup.add(ladder, spine);
  ladderGroup.position.copy(nowAt).addScaledVector(tangent, 2.15).setY(BASE);
  ladderGroup.rotation.y = -nowB * RAD;
  posts.add(ladderGroup);
  const readingsOn = () => presence(g(), CH.readings) > 0.5;
  const rungs = Array.from({ length: 7 }, (_, i) => ctx.label({
    text: "", kind: "mute",
    at: () => { const s = scales[measure().id]; return ladderGroup.position.clone().addScaledVector(tangent, 0.75).setY(toY(s)(s.ticks[i] ?? s.max) - 0.06); },
    when: () => readingsOn() && i < scales[measure().id].ticks.length,
  }));
  const postLabel = (which: "obs" | "fc") => ctx.label({
    text: which === "obs" ? "Airport" : "Open-Meteo", kind: which, at: () => (which === "obs" ? obsPost : fcPost).at, when: () => readingsOn() && measure()[which] !== null,
    inspect: which === "obs"
      ? { id: "post-obs", title: "Measured at the airport", body: "The height of the orange post is the value in the latest airport report, read against the marked scale.", zoom: 0.8 }
      : { id: "post-fc", title: "Estimated by Open-Meteo", body: "The height of the blue post is the model's value for the same time, on the same scale. It is a calculation, not a measurement.", zoom: 0.8 },
  });
  const obsLabel = postLabel("obs");
  const fcLabel = postLabel("fc");

  // ---- Last 24 hours -------------------------------------------------------------------------
  const past = <T extends Reading>(list: T[]) => list.filter((q) => q.ms <= nowMs && q.ms >= nowMs - 24 * HOUR);
  const modelNow = valueAt(data.modelled, nowMs);
  const obsRibbon = ribbon(past(data.observed), p.obs, tempY, nowMs, -1, DIAL_R + 0.09, env);
  const fcRibbon = ribbon(modelNow === null ? past(data.modelled) : [...past(data.modelled).filter((q) => q.ms < nowMs), { ms: nowMs, v: modelNow }], p.fc, tempY, nowMs, -1, DIAL_R - 0.09, env);
  group.add(obsRibbon.group, fcRibbon.group);

  const zeroY = BASE + TALL * 0.45;
  const perDegree = TALL / (tempScale.max - tempScale.min);
  const finMat = lacquer(p.ink, env, { rough: 0.4, opacity: 0.8 });
  const fins = new InstancedMesh(new CylinderGeometry(0.05, 0.05, 1, 14), finMat, Math.max(1, pairs.length));
  fins.frustumCulled = false;
  const zero = polyline(circle(DIAL_R, zeroY, 160), p.ink, { width: 2, opacity: 0 });
  group.add(fins, zero);
  const diffOn = () => journey.get().shown === "diff" && presence(g(), CH.behind) > 0.5;
  ctx.label({ text: "Model warmer", sub: "above the line", at: () => onCircle(ctx.bearing() + 62, DIAL_R, zeroY + 1.1), when: diffOn });
  ctx.label({ text: "Model cooler", sub: "below the line", at: () => onCircle(ctx.bearing() + 62, DIAL_R, zeroY - 0.7), when: diffOn });

  // ---- Next 24 hours -------------------------------------------------------------------------
  const ahead = rings.map((r) => {
    const band = ribbon(hours.filter((h) => h[r.id] !== null).map((h) => ({ ms: h.ms, v: h[r.id]! })), p.fc, r.y, nowMs, 1, DIAL_R, env);
    group.add(band.group);
    return { id: r.id, band, y: r.y, alpha: 0 };
  });

  // ---- The hand ------------------------------------------------------------------------------
  const hand = new Group();
  const arm = new Mesh(new BoxGeometry(0.07, 0.035, DIAL_R - 0.7), steel);
  arm.position.set(0, BASE + 0.06, -(DIAL_R - 0.7) / 2 - 0.7); arm.castShadow = true;
  const hub = rimOf(0.34, 0.78, BASE + 0.1, steel, 72);
  const staffMat = lacquer(p.ink, env, { rough: 0.4 });
  const staff = new Mesh(new CylinderGeometry(0.018, 0.026, TALL + 0.35, 12), staffMat);
  staff.position.set(0, BASE + (TALL + 0.35) / 2, -DIAL_R);
  const bead = (color: Color) => new Mesh(new SphereGeometry(0.2, 40, 28), lacquer(color, env, { rough: 0.22, env: 0.9 }));
  const obsBead = bead(p.obs);
  const fcBead = bead(p.fc);
  const diffBead = bead(p.ink);
  for (const b of [obsBead, fcBead, diffBead]) { b.position.z = -DIAL_R; b.castShadow = true; hand.add(b); }
  hand.add(arm, hub, staff);
  group.add(hand);
  let handB = nowB;
  const handLabel = ctx.label({ text: "", lead: true, at: () => onCircle(handB, DIAL_R, BASE + TALL + 0.45), when: () => presence(g(), CH.behind, CH.ahead) > 0.5 && (inAhead() ? hours.length > 0 : pairs.length > 0) });

  // ---- The week ------------------------------------------------------------------------------
  const week = new Group();
  group.add(week);
  const dayB = (i: number) => weekB - (i - (days.length - 1) / 2) * 11.5;
  const bars = days.map((d, i) => {
    if (d.low === null || d.high === null) return null;
    const bar = columnOf(p.fc, env, 0.36), at = onCircle(dayB(i), DIAL_R, 0);
    const tube = new Mesh(full, glass(p.dark ? p.ink : new Color("#ffffff"))), seat = rimOf(0.02, 0.66, BASE, ceramic, 56);
    tube.position.set(at.x, BASE + TALL / 2, at.z); tube.renderOrder = 4;
    seat.position.copy(at); bar.group.position.copy(at);
    week.add(tube, seat);
    const foot = polyline([onCircle(dayB(i), DIAL_R, 0.08), onCircle(dayB(i), DIAL_R, tempY(d.low))], p.contour, { width: 1.2 });
    week.add(bar.group, foot);
    ctx.label({
      text: d.label.split(" ")[0], sub: `${Math.round(d.high)}° / ${Math.round(d.low)}°`, kind: "plain", lead: false, at: onCircle(dayB(i), DIAL_R, tempY(d.high) + 0.2), when: () => presence(g(), CH.week) > 0.6,
      inspect: { id: `day-${i}`, title: d.label, body: `Forecast low ${Math.round(d.low)} °C, high ${Math.round(d.high)} °C${d.rain === null ? "" : `, rain chance ${Math.round(d.rain)}%`}. The bar runs from the low to the high on the same scale as the hours before it.`, zoom: 0.75 },
    });
    return { bar, tube, seat, foot, low: tempY(d.low), high: tempY(d.high), grow: 0 };
  });

  // ---- Every frame ---------------------------------------------------------------------------
  const m4 = new Matrix4();
  const still = new Quaternion();
  const place = new Vector3();
  const size = new Vector3();
  let obsA = 0, fcA = 0, diff = 0;

  /** The hour the hand stands at, and the forecast hour it names. */
  const handHour = (at: number) => {
    if (!hours.length) return { ms: nowMs, index: -1 };
    const { probeMs } = journey.get();
    const k = within(at, CH.ahead) * (hours.length - 1);
    const i = Math.floor(k);
    // Linger at each whole hour, the only moments the forecast states.
    const f = i + ramp(0.2, 0.8, k - i);
    const index = hourIndex(at, hours, probeMs);
    return { ms: probeMs === null ? hours[0].ms + f * HOUR : hours[index].ms, index };
  };

  function frame(at: number, dt: number) {
    const { shown, metric } = journey.get();
    const real = g();
    group.visible = presence(at, CH.readings, CH.week) > 0.001;
    if (!group.visible) return;

    // Posts rise as the land lies down, then close up into the first edge of the two ribbons.
    const rise = presence(at, CH.readings);
    const closing = ramp(5, 5.7, at);
    posts.visible = rise > 0.01;
    const m = measure();
    const y = toY(scales[m.id]);
    for (const [q, v] of [[obsPost, m.obs], [fcPost, m.fc]] as const) {
      q.height = ease(q.height, v === null ? 0 : y(v) - BASE, 5, dt);
      // The stand comes up first, the colour fills it a beat later, and the second source follows the first.
      const late = q.side === 1 ? 0 : 0.12;
      const stands = at < 4.4 ? ramp(3.42 + late, 3.95 + late, at) : 1, fills = at < 4.4 ? ramp(3.66 + late, 4.28 + late, at) : 1;
      const h = Math.max(0.002, q.height * fills), gone = ramp(5, 5.5, at);
      const off = q.side * 0.85 * (1 - closing);
      q.body.group.visible = q.reach.visible = v !== null;
      q.stand.position.copy(nowAt).addScaledVector(tangent, off).setY(0);
      q.body.set(BASE, BASE + h, at < 5 ? 1 : Math.max(0.12, 1 - closing), v === null ? 0 : 1 - ramp(5.5, 5.75, at));
      q.tube.scale.set(1, Math.max(0.001, stands * (1 - gone)), 1);
      q.tube.position.y = BASE + (TALL / 2) * q.tube.scale.y;
      (q.tube.material as ShaderMaterial).uniforms.uAlpha.value = stands * (1 - gone);
      q.seat.scale.setScalar(Math.max(0.001, stands * (1 - gone)));
      q.collar.scale.setScalar(Math.max(0.001, stands * (1 - gone)));
      q.at.copy(q.stand.position).setY(BASE + h + 0.05);
      q.reach.position.copy(nowAt).setY(BASE + h);
      q.reach.scale.y = 2.4 * (1 - closing) * fills;
      q.reach.material.opacity = ramp(0.6, 1, fills) * (1 - closing);
    }
    const scale = scales[m.id];
    ladder.geometry.instanceCount = scale.ticks.length;
    ladder.scale.y = TALL / Math.max(1, scale.ticks.length - 1);
    ladder.material.opacity = spine.material.opacity = 0.75 * rise;
    rungs.forEach((r, i) => r.set(scale.ticks[i] === undefined ? "" : `${scale.ticks[i]} ${m.unit}`));
    if (m.obs !== null) obsLabel.set(`${m.atLeast ? "at least " : ""}${fmt(m.obs, m.digits)} ${m.unit}`, "Airport, measured");
    if (m.fc !== null) fcLabel.set(`${fmt(m.fc, m.digits)} ${m.unit}`, "Open-Meteo, modelled");

    // Face, rings and ribbons.
    const faceA = presence(at, CH.behind, CH.ahead);
    face.visible = faceA > 0.01;
    // The rim is drawn outward from under the posts and lies down again when it goes.
    rim.scale.set(1, Math.max(0.001, faceA), 1); lip.scale.y = rim.scale.y;
    ceramic.opacity = steel.opacity = Math.max(faceA, rise, presence(at, CH.week));
    ticks.material.opacity = 0.75 * faceA;
    under.material.opacity = 0.34 * Math.max(rise, faceA, presence(at, CH.week));
    const ringA = Math.max(presence(at, CH.behind, CH.week), 0);
    for (const r of rings) {
      r.alpha = ease(r.alpha, r.on() ? 1 : 0, 8, dt);
      r.set.visible = r.alpha * ringA > 0.01;
      for (const l of r.lines) l.material.opacity = 0.45 * r.alpha * ringA;
    }
    const ahead24 = inAhead();
    const now = handHour(at);
    const swept = at >= 7.9 && hours.length ? Math.max(0, (now.ms - nowMs) / HOUR) : 0;
    const tempShown = metric === "temperature_2m" || real < 7.5 ? 1 : 0;
    const viewFor = (which: "obs" | "fc") => (shown === "both" || shown === which || real > 7.5 ? 1 : 0) * tempShown;
    obsA = ease(obsA, viewFor("obs"), 8, dt);
    fcA = ease(fcA, viewFor("fc"), 8, dt);
    const leaving = 1 - ramp(9, 9.6, at);
    const pastHours = Math.min(unrolled(at), 24 - swept);
    obsRibbon.show(pastHours, obsA * leaving);
    fcRibbon.show(pastHours, fcA * leaving);
    for (const a of ahead) {
      a.alpha = ease(a.alpha, a.id === metric ? 1 : 0, 8, dt);
      a.band.show(at > 7.9 ? swept + 0.001 : -1, a.alpha * leaving);
    }

    // Differences: from one reading to the other, or stood on a line of their own.
    diff = ease(diff, shown === "diff" && real <= 7.5 ? 1 : 0, 6, dt);
    const finA = presence(at, CH.behind) * (shown === "obs" || shown === "fc" ? 0 : 1);
    finMat.opacity = 0.8 * finA;
    fins.visible = finA > 0.01 && pairs.length > 0;
    if (fins.visible) {
      pairs.forEach((q, i) => {
        const open = unrolled(at) >= (nowMs - q.ms) / HOUR - 0.3;
        const a = tempY(q.obs) + (zeroY - tempY(q.obs)) * diff;
        const b = tempY(q.fc) + (zeroY + (q.fc - q.obs) * perDegree - tempY(q.fc)) * diff;
        const w = 1 + diff * 0.9;
        size.set(w, open ? Math.max(0.02, Math.abs(b - a)) : 0.0001, w);
        m4.compose(place.copy(onCircle(hourBearing(q.ms), DIAL_R, (a + b) / 2)), still, size);
        fins.setMatrixAt(i, m4);
      });
      fins.instanceMatrix.needsUpdate = true;
    }
    zero.material.opacity = diff * 0.9 * presence(at, CH.behind);
    zero.visible = zero.material.opacity > 0.01;

    // The hand names one hour: measured and modelled behind us, modelled only ahead.
    const handA = presence(at, CH.behind, CH.ahead);
    hand.visible = handA > 0.05 && (ahead24 ? hours.length > 0 : pairs.length > 0);
    staffMat.opacity = handA;
    if (hand.visible) {
      if (ahead24) {
        const h = hours[now.index];
        const v = h[metric];
        const spec = METRICS.find((x) => x.id === metric)!;
        handB = ease(handB, nearestTurn(handB, hourBearing(now.ms)), journey.get().probeMs === null ? 22 : 9, dt);
        obsBead.visible = diffBead.visible = false;
        fcBead.visible = v !== null;
        if (v !== null) fcBead.position.y = ease(fcBead.position.y, ahead.find((a) => a.id === metric)!.y(v), 10, dt);
        handLabel.set(clock(h.ms), v === null ? "No value" : `${fmt(v, spec.digits)} ${spec.unit}, modelled`);
      } else {
        const { probeMs } = journey.get();
        const q = pairs[pairIndex(real, pairs, nowMs, probeMs)];
        handB = ease(handB, nearestTurn(handB, hourBearing(q.ms)), 9, dt);
        const isDiff = shown === "diff";
        obsBead.visible = !isDiff && shown !== "fc";
        fcBead.visible = !isDiff && shown !== "obs";
        diffBead.visible = isDiff;
        obsBead.position.y = ease(obsBead.position.y, tempY(q.obs), 10, dt);
        fcBead.position.y = ease(fcBead.position.y, tempY(q.fc), 10, dt);
        diffBead.position.y = ease(diffBead.position.y, zeroY + (q.fc - q.obs) * perDegree, 10, dt);
        const d = Number((q.fc - q.obs).toFixed(1));
        handLabel.set(clock(q.ms), isDiff ? `${d > 0 ? "+" : ""}${fmt(d, 1)} °C` : `${fmt(q.obs, 0)} °C measured, ${fmt(q.fc, 1)} °C modelled`);
      }
      hand.rotation.y = -handB * RAD;
    }

    // The week stands up day by day as the forecast ribbon goes.
    const weekA = presence(at, CH.week);
    week.visible = weekA > 0.01;
    if (week.visible) {
      const today = days.length ? stepOf(real, CH.week, days.length) : -1;
      bars.forEach((b, i) => {
        if (!b) return;
        const up = at < 10 ? clamp01(ramp(9.25 + i * 0.07, 9.62 + i * 0.07, at)) : weekA;
        b.grow = ease(b.grow, i === today ? 1 : 0, 6, dt);
        const lift = clamp01(up * 1.5);
        b.bar.set(b.low, b.low + (b.high - b.low) * ramp(0.25, 1, up), 0.72 + 0.34 * b.grow, (0.62 + 0.38 * b.grow) * lift);
        b.tube.scale.set(0.8 + 0.2 * b.grow, Math.max(0.001, lift), 0.8 + 0.2 * b.grow);
        b.tube.position.y = BASE + (TALL / 2) * lift;
        (b.tube.material as ShaderMaterial).uniforms.uAlpha.value = lift * (0.45 + 0.55 * b.grow);
        b.seat.scale.set(0.8 + 0.2 * b.grow, Math.max(0.001, lift), 0.8 + 0.2 * b.grow);
        b.foot.material.opacity = 0.8 * up;
      });
    }
  }

  return {
    group, frame, nowB, weekB, handHour,
    handBearing: () => handB,
    widestB: widest < 0 ? nowB - 120 : hourBearing(pairs[widest].ms),
    /** Pointing at the dial picks the nearest hour on it. */
    hourAt(x: number, z: number): number | null {
      const r = Math.hypot(x, z);
      if (Math.abs(r - DIAL_R) > 2.4) return null;
      const bearing = (Math.atan2(x, -z) / RAD + 360) % 360;
      const list = chapterList();
      let best: number | null = null, gap = 12;
      for (const q of list) {
        const d = Math.abs(((hourBearing(q.ms) - bearing + 540) % 360) - 180);
        if (d < gap) { gap = d; best = q.ms; }
      }
      return best;
    },
  };
  function chapterList(): Array<{ ms: number }> {
    const at = g();
    return at >= 6 && at <= 7.5 ? pairs : at > 7.5 && at <= 9.3 ? hours : [];
  }
}
