/**
 * Simple Weather: the real Kathmandu Valley, and the journey the page's scrolling takes through it.
 * Literal: relief, cloud base heights and cover, wind direction, visibility distance, sun position.
 * Illustrative: cloud and shadow drift, streak paths, haze texture.
 * When readings are compared the land lies down, so that from there on height only ever means a value (see dial.ts).
 */
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, Mesh, NormalBlending, Points, ShaderMaterial, Vector2, Vector3 } from "three";
import { coverFraction, type CloudLayer } from "../../../metarSky";
import { CH, nearestTurn, presence, ramp } from "../../../journey";
import { solarPosition } from "../../../solar";
import type { JourneyData, SkyData } from "../worldData";
import { circle, cloudDeck, FT_TO_KM, NOISE, polyline, RAD, windField } from "../kit";
import { journey } from "../journeyStore";
import type { EnvFactory, Pose } from "../stage";
import { createDial, DIAL_R, onCircle } from "./dial";
import { cloudName, skyLines, visibilityLine, windLine } from "../words";

export interface Terrain { center: { lat: number; lon: number }; halfLat: number; halfLon: number; size: number; heights: number[] }

const KM_PER_DEG = 111.32;
export const VALLEY_STRETCH = 2.5; // vertical exaggeration, stated on the page
const DETAIL = 3; // smooth interpolation between surveyed points, for shading only

const VERT = /* glsl */ `
  uniform float uFlat;
  attribute float aHeight; varying float vH; varying vec3 vN; varying vec2 vXZ; varying float vDepth;
  void main() {
    vH = aHeight; vN = vec3(normal.x * uFlat, normal.y, normal.z * uFlat); vXZ = position.xz;
    vec4 mv = modelViewMatrix * vec4(position.x, position.y * uFlat, position.z, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform vec3 uBg, uLow, uHigh, uContour, uSun, uObs;
  uniform float uRadius, uTime, uCover, uHaze, uPulse, uVis, uSpeed, uNear, uNight, uFlat; uniform vec2 uDrift; uniform vec3 uTint;
  varying float vH; varying vec3 vN; varying vec2 vXZ; varying float vDepth;
  ${NOISE}
  void main() {
    float r = length(vXZ); float d = r / uRadius;
    if (d > 1.0) discard;
    float t = clamp((vH - 1250.0) / 1500.0, 0.0, 1.0);
    vec3 col = mix(uLow, uHigh, t);
    float diff = max(dot(normalize(vN), normalize(uSun)), 0.0);
    float shadow = smoothstep(0.62 - uCover * 0.42, 0.95 - uCover * 0.42, fbm((vXZ - uDrift * uTime * uSpeed) * 0.2 + 11.0));
    col *= (0.42 + 0.78 * diff) * (1.0 - 0.3 * shadow * step(0.01, uCover));
    float c = vH / 100.0; float w = fwidth(c);
    float line = 1.0 - smoothstep(0.0, w * 1.2, abs(fract(c - 0.5) - 0.5));
    float major = 1.0 - step(0.5, abs(mod(floor(c + 0.5), 5.0)));
    col = mix(col, uContour, line * (0.2 + 0.32 * major) * (0.45 + 0.55 * uFlat));
    // Valley haze: pools low, thicker the shorter the reported visibility.
    float low = 1.0 - smoothstep(1280.0, 1620.0, vH);
    float wisps = fbm(vXZ * 0.28 + vec2(uTime * 0.025, -uTime * 0.016));
    col = mix(col, uBg, clamp(uHaze * (low * (0.25 + 0.75 * wisps) + 0.35 * smoothstep(uNear, uNear + uRadius * 2.2, vDepth)), 0.0, 0.9));
    // A ring travels from the airport out to the reported visibility, then fades there.
    if (uVis > 0.0) {
      float at = uPulse * uVis;
      col = mix(col, uObs, exp(-pow((r - at) * 2.6, 2.0)) * 0.55 * (1.0 - uPulse) * step(0.001, uPulse));
    }
    col = mix(col, col * uTint, uNight);
    gl_FragColor = vec4(col, smoothstep(1.0, 0.7, d));
    #include <colorspace_fragment>
  }
`;

let reliefCache: { key: number; geo: BufferGeometry } | null = null;

export const valley = (full: JourneyData | null, terrain: Terrain): EnvFactory => (ctx) => {
  const data: SkyData | null = full?.sky ?? null;
  const p = ctx.palette;
  const group = new Group();
  const { size, heights, center, halfLat, halfLon } = terrain;
  const north = halfLat * KM_PER_DEG;
  const east = halfLon * KM_PER_DEG * Math.cos(center.lat * RAD);
  const radius = Math.min(north, east);
  const elevM = data?.airportElevM ?? 1338;
  const yOf = (h: number) => ((h - elevM) / 1000) * VALLEY_STRETCH;

  const cell = (r: number, c: number) => heights[Math.max(0, Math.min(size - 1, r)) * size + Math.max(0, Math.min(size - 1, c))];
  const cubic = (a: number, b: number, c: number, d: number, f: number) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  const heightAt = (x: number, z: number) => {
    const col = ((x + east) / (2 * east)) * (size - 1);
    const row = ((z + north) / (2 * north)) * (size - 1);
    const c = Math.floor(col), r = Math.floor(row), fc = col - c, fr = row - r;
    const across = (k: number) => cubic(cell(k, c - 1), cell(k, c), cell(k, c + 1), cell(k, c + 2), fc);
    return cubic(across(r - 1), across(r), across(r + 1), across(r + 2), fr);
  };

  // Relief. Kept between data refreshes: it is the one slow thing to build and it never changes.
  const buildRelief = () => {
  const n = (size - 1) * DETAIL + 1;
  const pos: number[] = [], hs: number[] = [], index: number[] = [];
  for (let row = 0; row < n; row += 1) for (let col = 0; col < n; col += 1) {
    const x = -east + (2 * east * col) / (n - 1);
    const z = -north + (2 * north * row) / (n - 1);
    const h = heightAt(x, z);
    pos.push(x, yOf(h), z);
    hs.push(h);
    if (row < n - 1 && col < n - 1) { const a = row * n + col; index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("aHeight", new Float32BufferAttribute(hs, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
  };
  if (reliefCache?.key !== elevM) reliefCache = { key: elevM, geo: buildRelief() };
  const geo = reliefCache.geo;

  const sunUp = data !== null && data.sun.elevationDeg > -0.8;
  const az = (sunUp ? data.sun.azimuthDeg : 315) * RAD;
  const el = Math.max(sunUp ? data.sun.elevationDeg : 35, 10) * RAD;
  const sunDir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const windy = data !== null && data.windKmh !== null && data.windKmh > 0 && !data.windVariable && data.windFromDeg !== null;
  const toward = windy ? data.windFromDeg! + 180 : 100;
  const drift = new Vector2(Math.sin(toward * RAD), -Math.cos(toward * RAD));
  const speed = windy ? 0.1 + Math.min(60, data.windKmh!) * 0.016 : 0.06;
  const visKm = data?.visibilityM ? data.visibilityM / 1000 : 0;
  const layers: CloudLayer[] = data?.sky.kind === "layers" ? data.sky.layers
    : data?.sky.kind === "vertical-visibility" ? [{ cover: "OVC", baseFt: data.sky.ft ?? 100, convective: null }] : [];
  const cover = layers.reduce((m, l) => Math.max(m, coverFraction(l.cover)), 0);

  const haze = visKm > 0 ? Math.min(1, 0.22 + 2.4 / (visKm + 1)) : 0.25;
  const reach = Math.min(visKm, radius * 0.92);
  const moon = new Vector3(-0.5, 0.75, 0.45).normalize();
  let hovered = false;
  const ground = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true,
    uniforms: {
      uBg: { value: p.bg }, uLow: { value: p.low }, uHigh: { value: p.high }, uContour: { value: p.contour }, uObs: { value: p.obs },
      uSun: { value: sunDir.clone() }, uRadius: { value: radius }, uTime: { value: 0 }, uCover: { value: cover }, uDrift: { value: drift }, uSpeed: { value: speed },
      uHaze: { value: haze }, uPulse: { value: 0 }, uFlat: { value: 1 }, uNight: { value: 0 }, uTint: { value: p.dark ? new Vector3(0.5, 0.6, 0.85) : new Vector3(0.74, 0.79, 0.92) }, uVis: { value: reach }, uNear: { value: 30 },
    },
  });
  group.add(new Mesh(geo, ground));

  // The sun: where it stood at report time, then where it will stand at each hour ahead.
  const s = new BufferGeometry();
  s.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  const glow = new Points(s, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: p.dark ? AdditiveBlending : NormalBlending,
      uniforms: { uScale: ctx.pointScale, uSize: { value: 44 }, uAlpha: { value: 1 } },
      vertexShader: "uniform float uScale, uSize; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform float uAlpha; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(0.2, 0.17, r) + 0.42 * pow(max(0.0, 1.0 - r), 2.4); gl_FragColor = vec4(1.0, 0.94, 0.8, a * uAlpha); }",
    }));
  glow.frustumCulled = false;
  group.add(glow);

  // Everything that belongs to the airport report lives in `air`, and leaves with it.
  const air = new Group();
  group.add(air);
  const g = () => journey.get().g;
  const inAir = () => Math.max(presence(g(), CH.now, CH.report), presence(g(), CH.close)) > 0.5;
  const fading: Array<{ set(v: number): void }> = [];
  const fade = (material: { opacity: number }) => { const full = material.opacity; fading.push({ set: (v) => { material.opacity = full * v; } }); };

  /** Which line of the report is being told, so the thing it names can step forward. */
  const telling = (from: number, to: number) => { const at = g(); return at > from && at < to; };
  const marks = new Group();
  air.add(marks);
  const clocks: Array<{ value: number }> = [ground.uniforms.uTime as { value: number }];
  const deckRadius = radius * 0.8;
  let top = 3;
  const cloudFades: Array<{ value: number }> = [];
  layers.forEach((layer, i) => {
    const y = layer.baseFt * FT_TO_KM * VALLEY_STRETCH;
    const deck = cloudDeck({ y, radius: deckRadius, cover: coverFraction(layer.cover), seed: layer.baseFt * 7 + i, puff: 3, thickness: 0.7, drift, speed, scale: ctx.pointScale, palette: p });
    clocks.push(deck.uniforms.uTime as { value: number });
    cloudFades.push(deck.uniforms.uOpacity as { value: number });
    // A ring on the mast at the base itself: the height, readable against the ground.
    if (y < 9) { const mark = polyline(circle(0.9, y, 48), p.ink, { width: 2, opacity: 0.9 }); fade(mark.material); marks.add(mark); }
    air.add(deck.points);
    const obscured = data?.sky.kind === "vertical-visibility";
    const name = obscured ? "Sky obscured" : cloudName(layer.cover);
    const base = obscured && data?.sky.kind === "vertical-visibility" && data.sky.ft === null ? "height not reported" : `${layer.baseFt.toLocaleString("en-GB")} ft`;
    // Keep the label on the viewer's left so it clears the mast as the view turns.
    ctx.label({
      text: name, sub: base, when: inAir, at: () => {
        if (telling(1.7, 2.4) && y < 9) { const b = (ctx.bearing() + 90) * RAD; return new Vector3(Math.sin(b) * 1.9, y, -Math.cos(b) * 1.9); }
        const a = (ctx.bearing() + 128 + i * 24) * RAD; return new Vector3(Math.sin(a) * radius * 0.42, y + 0.7, -Math.cos(a) * radius * 0.42); },
      inspect: { id: `cloud-${i}`, title: name, body: `Base ${base} above the airport, drawn at that height. The amount of cloud follows the reported cover; its drift is illustrative.`, zoom: 0.62, elev: 9 },
    });
    top = Math.max(top, y + 1.2);
  });

  // Airport mast
  const mastTop = Math.min(top, 9);
  const mast = polyline([new Vector3(0, 0, 0), new Vector3(0, mastTop, 0)], p.obs, { width: 2 });
  group.add(mast, polyline(circle(0.6, 0.1, 40), p.obs, { width: 2 }));
  const beacon = polyline(circle(1, 0.12, 48), p.obs, { width: 1.5 });
  group.add(beacon);
  ctx.label({
    text: "Airport", sub: "VNKT", kind: "obs", when: inAir, at: new Vector3(0, 0.4, 0),
    inspect: { id: "airport", title: "Tribhuvan International (VNKT)", body: data ? `${Math.round(elevM).toLocaleString("en-GB")} m above sea level. ${skyLines(data.sky).join("; ")}. Wind: ${windLine(data).toLowerCase()}. Visibility: ${visibilityLine(data)}.` : "No airport report is available right now, so only the terrain is drawn.", zoom: 0.42, elev: 22 },
  });

  if (visKm > 0 && data) {
    const r = Math.min(visKm, radius * 0.92);
    const ring = polyline(circle(r, 0, 180).map((v) => v.setY(yOf(heightAt(v.x, v.z)) + 0.09)), p.obs, { width: 1.6, dash: [0.5, 0.35], opacity: 0.9 });
    fade(ring.material);
    air.add(ring);
    ctx.label({
      text: "Visibility", sub: visibilityLine(data), kind: "obs", when: inAir, at: () => { const a = (ctx.bearing() - 130) * RAD; const x = Math.sin(a) * r, z = -Math.cos(a) * r; return new Vector3(x, yOf(heightAt(x, z)) + 0.2, z); },
      inspect: { id: "visibility", title: `Visibility ${visibilityLine(data)}`, body: visKm > radius * 0.92 ? "The reported distance reaches past the edge of this terrain, so the ring stops at the edge." : "The dashed ring lies on the ground at the reported distance from the airport. Haze thickens as visibility drops.", zoom: 0.95, elev: 48 },
    });
  }

  let windFade: { value: number } | null = null;
  if (windy && data) {
    const wind = windField({ towardDeg: toward, speed: 0.5 + data.windKmh! * 0.11, count: 150, radius: radius * 0.8, yMin: 0.5, yMax: 2.6, length: 2.4, width: 1.5, wobble: 0.12, seed: 9, res: ctx.resolution, color: p.obs, opacity: p.dark ? 0.75 : 0.6 });
    clocks.push(wind.uniforms.uTime as { value: number });
    windFade = wind.uniforms.uOpacity as { value: number };
    air.add(wind.mesh);
    const from = new Vector3(-drift.x * 5.4, 1.3, -drift.y * 5.4);
    ctx.label({ text: "Wind", sub: windLine(data), kind: "obs", when: inAir, at: () => { if (!telling(2.4, 2.72)) return from; const b = (ctx.bearing() + 100) * RAD; return new Vector3(Math.sin(b) * 3.2, 1.5, -Math.cos(b) * 3.2); }, inspect: { id: "wind", title: `Wind ${windLine(data).toLowerCase()}`, body: "Streaks travel the way the wind was blowing at the airport, faster when the report is stronger. Wind elsewhere in the valley is not measured here.", zoom: 0.6, elev: 16 } });
  }

  // The model's own visibility estimate, on the same ground at the same scale: the first hint of two accounts.
  const modelVis = full?.measures.find((m) => m.id === "visibility")?.fc ?? null;
  const modelRing = modelVis !== null && modelVis <= radius * 0.92
    ? polyline(circle(modelVis, 0, 220).map((v) => v.setY(yOf(heightAt(v.x, v.z)) + 0.09)), p.fc, { width: 1.8, opacity: 0 }) : null;
  if (modelRing && modelVis !== null) {
    group.add(modelRing);
    ctx.label({ text: "Open-Meteo estimate", sub: `${modelVis.toFixed(1)} km`, kind: "fc", when: () => g() > 2.72 && g() < 3.5, at: () => { const a = (ctx.bearing() + 150) * RAD; const x = Math.sin(a) * modelVis, z = -Math.cos(a) * modelVis; return new Vector3(x, yOf(heightAt(x, z)) + 0.2, z); } });
  }

  // Two ridges everyone in the valley knows, for bearings.
  for (const [name, lat, lon] of [["Shivapuri", 27.811, 85.385], ["Phulchoki", 27.572, 85.405]] as const) {
    const x = (lon - center.lon) * KM_PER_DEG * Math.cos(center.lat * RAD);
    const z = -(lat - center.lat) * KM_PER_DEG;
    ctx.label({ text: name, kind: "mute", minor: true, when: inAir, at: new Vector3(x, yOf(heightAt(x, z)) + 0.15, z) });
  }
  ctx.label({ text: "N", kind: "mute", minor: true, when: inAir, at: new Vector3(0, yOf(heightAt(0, -radius * 0.86)) + 0.2, -radius * 0.86) });


  // ---- The journey ---------------------------------------------------------------------------
  const dial = full ? createDial(ctx, full) : null;
  if (dial) group.add(dial.group);
  const nowB = dial?.nowB ?? 180;
  const weekB = dial?.weekB ?? 215;
  const lowBase = layers.length ? Math.min(...layers.map((l) => l.baseFt)) * FT_TO_KM * VALLEY_STRETCH : 2.4;
  // Low cameras need a sight line: turn from the preferred bearing until no hill stands in it.
  const clearFrom = (prefer: number, elev: number, dist: number, y: number) => {
    const far = dist * 60, e = elev * RAD;
    const blocked = (bearing: number) => {
      for (let d = 1; d <= far + 1; d += 0.5) {
        const x = Math.sin(bearing * RAD) * Math.cos(e) * d, z = -Math.cos(bearing * RAD) * Math.cos(e) * d;
        if (yOf(heightAt(x, z)) > y + Math.sin(e) * d - 0.25) return true;
      }
      return false;
    };
    for (let o = 0; o <= 180; o += 12) for (const s of [1, -1]) if (!blocked(prefer + o * s)) return prefer + o * s;
    return prefer;
  };
  const windB = clearFrom(windy ? data!.windFromDeg! + 62 : 250, 14, 0.27, 0.9);
  // Under the cloud: the eye below the base, looking at it.
  const cloudY = Math.min(4, lowBase);
  const cloudElev = -Math.asin((cloudY - Math.max(0.6, Math.min(1.2, lowBase * 0.5))) / 10.8) / RAD;
  const cloudB = clearFrom(232, cloudElev, 0.18, cloudY);
  const widestAt = nearestTurn(nowB - 80, (dial?.widestB ?? nowB - 120) + 24);

  interface Key { g: number; bearing: number; elev: number; dist: number; target: Vector3; side: number; linear?: boolean; /** Distance in world units instead, for places that only work from one spot whatever the screen. */ reach?: number }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const keys: Key[] = [
    { g: 0, bearing: 205, elev: 13, dist: 0.84, target: v(0, 2.1, 0), side: 1 },
    { g: 1, bearing: 212, elev: 15, dist: 0.78, target: v(0, 1.7, 0), side: 1 },
    // The report: under the cloud base, along the wind, then up over what can be seen.
    { g: 2, bearing: cloudB, elev: cloudElev, dist: 0.18, reach: 10.8, target: v(0, cloudY, 0), side: -1 },
    { g: 2.3, bearing: cloudB + 8, elev: cloudElev, dist: 0.17, reach: 10.2, target: v(0, cloudY, 0), side: -1 },
    { g: 2.45, bearing: windB, elev: 14, dist: 0.27, reach: 16.2, target: v(0, 0.9, 0), side: -1 },
    { g: 2.64, bearing: windB + 12, elev: 16, dist: 0.27, reach: 16.2, target: v(0, 0.9, 0), side: -1 },
    { g: 2.82, bearing: windB + 22, elev: 52, dist: 0.95, target: v(0, 0, 0), side: -1 },
    { g: 3, bearing: windB + 30, elev: 57, dist: 1, target: v(0, 0, 0), side: -1 },
    // Two posts, level with the eye.
    { g: 4, bearing: nowB + 7, elev: 8, dist: 0.3, target: onCircle(nowB, DIAL_R, 2.7), side: 1 },
    { g: 5, bearing: nowB - 6, elev: 10, dist: 0.31, target: onCircle(nowB, DIAL_R, 2.7), side: 1 },
    // The day behind: back and up as it unrolls, then in on the widest difference.
    { g: 5.9, bearing: nowB - 34, elev: 24, dist: 0.66, target: v(0, 1.8, 0), side: 1 },
    { g: 6.55, bearing: nowB - 76, elev: 33, dist: 0.7, target: v(0, 1.2, 0), side: 1 },
    { g: 7, bearing: widestAt, elev: 19, dist: 0.52, target: onCircle(widestAt - 24, DIAL_R * 0.5, 1.9), side: 1 },
    // The day ahead: one turn of the dial, riding beside the hand.
    { g: 8, bearing: nowB + 35, elev: 24, dist: 0.68, target: v(0, 1.7, 0), side: -1 },
    { g: 9, bearing: nowB + 395, elev: 27, dist: 0.68, target: v(0, 1.7, 0), side: -1, linear: true },
    { g: 10, bearing: weekB + 9, elev: 10, dist: 0.5, target: onCircle(weekB, DIAL_R * 0.72, 2.2), side: 1 },
    { g: 11, bearing: weekB - 9, elev: 13, dist: 0.5, target: onCircle(weekB, DIAL_R * 0.72, 2.2), side: 1 },
    { g: 12, bearing: 205, elev: 11, dist: 0.9, target: v(0, 2.5, 0), side: 1 },
  ];
  // Always turn the short way, except where a full turn is the point.
  for (let i = 1; i < keys.length; i += 1) if (!keys[i].linear && keys[i].g !== 10 && keys[i].g !== 11) keys[i].bearing = nearestTurn(keys[i - 1].bearing, keys[i].bearing);
  const turned = keys[13].bearing - (nowB + 35);
  for (const k of keys) if (k.g === 9 || k.g === 10 || k.g === 11) k.bearing += turned;
  keys[17].bearing = nearestTurn(keys[16].bearing, 205);

  const cloudFull = cloudFades.map((u) => u.value);
  const windU = windFade as { value: number } | null;
  const windFull = windU?.value ?? 0;
  let at = journey.get().g;
  let flat = 1;
  let night = 0;
  const sunNow = new Vector3();
  const bandAt = (i: number) => { const { bands } = journey.get(); return bands[Math.min(bands.length - 1, i)]; };

  const daytime = data === null ? "day" : data.sun.elevationDeg > 8 ? "day" : data.sun.elevationDeg > -6 ? "low" : "night";
  return {
    group, radius: radius * 0.62, backdrop: `valley-${daytime}`, journey: true,
    ground: (x, z) => (Math.hypot(x, z) < radius ? Math.max(0, yOf(heightAt(x, z))) * flat : 0),
    point(hit) {
      if (!dial) return;
      const ms = hit ? dial.hourAt(hit.x, hit.z) : null;
      if (ms !== null) { hovered = true; journey.set({ probeMs: ms }); } else if (hovered) { hovered = false; journey.set({ probeMs: null }); }
    },
    pose(_, narrow, unit): Pose {
      let i = keys.findIndex((k) => k.g > at);
      if (i < 0) i = keys.length - 1;
      const a = keys[Math.max(0, i - 1)], b = keys[i];
      const raw = Math.min(1, Math.max(0, (at - a.g) / Math.max(1e-6, b.g - a.g)));
      const k = b.linear ? raw : raw * raw * (3 - 2 * raw);
      const mix = (x: number, y: number) => x + (y - x) * k;
      let bearing = mix(a.bearing, b.bearing);
      // With motion reduced the valley does not turn; only the hand moves.
      if (journey.get().still && at >= 8 && at <= 9) bearing = keys[13].bearing;
      const chapter = Math.floor(at / 2), over = ramp(2 * chapter + 1, 2 * chapter + 2, at);
      const from = bandAt(chapter), to = bandAt(chapter + 1) ?? from;
      return {
        bearing, elev: mix(a.elev, b.elev), dist: mix(a.reach ? a.reach / unit : a.dist, b.reach ? b.reach / unit : b.dist) * (narrow && at > 3 && at < 11.5 ? 1.12 : 1), target: a.target.clone().lerp(b.target, k),
        side: narrow ? 1 - ramp(1, 1.35, at) - ramp(1.6, 2, at) : mix(a.side, b.side),
        band: narrow && from && to ? { top: from.top + (to.top - from.top) * over, bottom: from.bottom + (to.bottom - from.bottom) * over } : undefined,
        night,
      };
    },
    frame(t, dt) {
      const goal = journey.get().g;
      at = dt === 0 ? goal : goal + (at - goal) * Math.exp(-13 * dt);
      for (const c of clocks) c.value = t;

      flat = 1 - 0.955 * presence(at, CH.readings, CH.week);
      const airA = Math.max(presence(at, CH.now, CH.report), presence(at, CH.close));
      air.visible = airA > 0.01;
      for (const f of fading) f.set(airA);
      const onCloud = ramp(1.5, 2, at) * (1 - ramp(2.28, 2.44, at));
      const offWind = onCloud * 0.8 + ramp(2.7, 2.85, at) * (1 - ramp(3.5, 4, at)) * 0.5;
      cloudFades.forEach((u, i) => { u.value = cloudFull[i] * airA * (1 + 0.5 * onCloud); });
      if (windU) windU.value = windFull * airA * (1 - offWind);
      marks.visible = onCloud > 0.3;
      ground.uniforms.uFlat.value = flat;
      ground.uniforms.uHaze.value = haze * (0.15 + 0.85 * airA);
      ground.uniforms.uCover.value = cover * airA;
      ground.uniforms.uVis.value = airA > 0.5 ? reach : 0;
      mast.scale.y = 0.02 + 0.98 * airA;
      if (modelRing) { modelRing.material.opacity = ramp(2.7, 2.85, at) * (1 - ramp(3, 3.5, at)); modelRing.visible = modelRing.material.opacity > 0.01; }

      // Light. At the report it is the sun of that report; ahead, it is the sun of the hour the hand is on.
      const aheadA = full ? presence(at, CH.ahead) : 0;
      let dir = sunDir;
      night = 0;
      if (full && dial && aheadA > 0.001) {
        const hour = dial.handHour(at);
        const sunAt = solarPosition(new Date(hour.ms), full.lat, full.lon);
        const day = ramp(-7, 7, sunAt.elevationDeg);
        const a = sunAt.azimuthDeg * RAD, e = Math.max(8, sunAt.elevationDeg) * RAD;
        sunNow.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(day).addScaledVector(moon, 1 - day).normalize();
        dir = sunNow.lerp(sunDir, 1 - aheadA).normalize();
        night = (1 - day) * aheadA;
        const el2 = sunAt.elevationDeg * RAD;
        glow.position.set(Math.sin(a) * Math.cos(el2), Math.sin(el2), -Math.cos(a) * Math.cos(el2)).multiplyScalar(11.5);
        glow.material.uniforms.uSize.value = 3.4;
        glow.material.uniforms.uAlpha.value = aheadA * ramp(-3, 1, sunAt.elevationDeg);
      } else {
        const e = data ? data.sun.elevationDeg * RAD : 0;
        glow.position.set(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e)).multiplyScalar(120);
        glow.material.uniforms.uSize.value = 44;
        glow.material.uniforms.uAlpha.value = data && data.sun.elevationDeg > 0 ? airA : 0;
      }
      (ground.uniforms.uSun.value as Vector3).copy(dir);
      ground.uniforms.uNight.value = night;
      dial?.frame(at, dt);

      ground.uniforms.uPulse.value = t === 0 ? 0 : (t * 0.13) % 1;
      const beat = (t * 0.45) % 1;
      beacon.scale.set(0.6 + beat * 2, 1, 0.6 + beat * 2);
      beacon.material.opacity = (1 - beat) * 0.8;
    },
  };
};
