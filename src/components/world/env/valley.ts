/**
 * Simple Weather: the real Kathmandu Valley, and the journey the page's scrolling takes through it.
 * Literal: relief, cloud base heights and cover, wind direction, visibility distance, sun position.
 * Illustrative: ground cover, cloud shape and drift, streak paths, mist.
 * When readings are compared the land lies down, so that from there on height only ever means a value (see dial.ts).
 */
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Group, Points, ShaderMaterial, Vector2, Vector3 } from "three";
import { coverFraction, type CloudLayer } from "../../../metarSky";
import { CH, nearestTurn, presence, ramp } from "../../../journey";
import { solarPosition } from "../../../solar";
import type { JourneyData, SkyData } from "../worldData";
import { circle, FT_TO_KM, polyline, RAD, windField } from "../kit";
import { journey } from "../journeyStore";
import type { EnvFactory, Pose } from "../stage";
import { createAir, createLight, decksFor, setLight } from "./air";
import { createDial, DIAL_R, onCircle } from "./dial";
import { createLand, KM_PER_DEG, reliefOf, standing, VALLEY_STRETCH, type Terrain } from "./land";
import { cloudName, skyLines, visibilityLine, windLine } from "../words";

const unit = (azimuthDeg: number, elevationDeg: number, out = new Vector3()) => {
  const a = azimuthDeg * RAD, e = elevationDeg * RAD;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};

export const valley = (full: JourneyData | null, terrain: Terrain): EnvFactory => (ctx) => {
  const data: SkyData | null = full?.sky ?? null;
  const p = ctx.palette;
  const group = new Group();
  const { center } = terrain;
  const relief = reliefOf(terrain);
  const { heightAt, near: radius } = relief;
  const elevM = data?.airportElevM ?? 1338;
  const yOf = (h: number) => ((h - elevM) / 1000) * VALLEY_STRETCH;
  const small = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;
  // With no report there is no known hour to light, so the land stands in a plain morning.
  const sunDir = data ? unit(data.sun.azimuthDeg, data.sun.elevationDeg) : unit(140, 35);
  const windy = data !== null && data.windKmh !== null && data.windKmh > 0 && !data.windVariable && data.windFromDeg !== null;
  const toward = windy ? data.windFromDeg! + 180 : 100;
  const drift = new Vector2(Math.sin(toward * RAD), -Math.cos(toward * RAD));
  const speed = windy ? 0.1 + Math.min(60, data.windKmh!) * 0.016 : 0.06;
  const visKm = data?.visibilityM ? data.visibilityM / 1000 : 0;
  const layers: CloudLayer[] = data?.sky.kind === "layers" ? data.sky.layers
    : data?.sky.kind === "vertical-visibility" ? [{ cover: "OVC", baseFt: data.sky.ft ?? 100, convective: null }] : [];
  const cover = layers.reduce((m, l) => Math.max(m, coverFraction(l.cover)), 0);

  const haze = visKm > 0 ? Math.min(1, 0.14 + 2 / (visKm + 1)) : 0.25;
  const reach = Math.min(visKm, radius * 0.92);
  let hovered = false;
  const light = createLight(p.dark);
  setLight(light, sunDir);
  const decks = decksFor(layers, VALLEY_STRETCH);
  const air3 = createAir({ light, decks, drift, speed, reach: radius * 1.25, small });
  const land = createLand({ relief, elevM, light, palette: p, drift, speed, threshold: decks.length ? decks.reduce((m, d) => Math.min(m, d.threshold), 1) : 1, cover, haze, visKm: visKm || 10, reach, small });
  const ground = land.uniforms;
  group.add(air3.sky, land.mesh);
  ctx.sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  ctx.sun.shadow.map?.dispose();
  ctx.sun.shadow.map = null;

  // The sun of each hour ahead, standing over the dial on its own bearing.
  const s = new BufferGeometry();
  s.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  const glow = new Points(s, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uScale: ctx.pointScale, uSize: { value: 3.8 }, uAlpha: { value: 0 } },
      vertexShader: "uniform float uScale, uSize; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }",
      fragmentShader: "uniform float uAlpha; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(0.2, 0.17, r) + 0.3 * pow(max(0.0, 1.0 - r), 2.6); gl_FragColor = vec4(1.0, 0.86, 0.62, a * uAlpha); }",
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
  const clocks: Array<{ value: number }> = [ground.uTime as { value: number }];
  let top = 3;
  layers.forEach((layer, i) => {
    const y = layer.baseFt * FT_TO_KM * VALLEY_STRETCH;
    // A ring on the mast at the base itself: the height, readable against the ground.
    if (y < 9) { const mark = polyline(circle(0.9, y, 48), p.ink, { width: 2, opacity: 0.9 }); fade(mark.material); marks.add(mark); }
    const obscured = data?.sky.kind === "vertical-visibility";
    const name = obscured ? "Sky obscured" : cloudName(layer.cover);
    const base = obscured && data?.sky.kind === "vertical-visibility" && data.sky.ft === null ? "height not reported" : `${layer.baseFt.toLocaleString("en-GB")} ft`;
    // Keep the label on the viewer's left so it clears the mast as the view turns.
    ctx.label({
      text: name, sub: base, when: inAir, at: () => {
        if (telling(1.4, 2.33) && y < 9) { const b = (ctx.bearing() + 90) * RAD; return new Vector3(Math.sin(b) * 1.9, y, -Math.cos(b) * 1.9); }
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
    const wind = windField({ towardDeg: toward, speed: 0.5 + data.windKmh! * 0.11, count: 170, radius: radius * 0.7, yMin: 0.5, yMax: 2.6, length: 3.4, width: 1.8, wobble: 0.2, seed: 9, res: ctx.resolution, color: p.obs.clone().lerp(new Color("#ffffff"), 0.25), opacity: 0.85 });
    clocks.push(wind.uniforms.uTime as { value: number });
    windFade = wind.uniforms.uOpacity as { value: number };
    air.add(wind.mesh);
    const from = new Vector3(-drift.x * 5.4, 1.3, -drift.y * 5.4);
    ctx.label({ text: "Wind", sub: windLine(data), kind: "obs", when: inAir, at: () => { if (!telling(2.33, 2.7)) return from; const b = (ctx.bearing() + 100) * RAD; return new Vector3(Math.sin(b) * 3.2, 1.5, -Math.cos(b) * 3.2); }, inspect: { id: "wind", title: `Wind ${windLine(data).toLowerCase()}`, body: "Streaks travel the way the wind was blowing at the airport, faster when the report is stronger. Wind elsewhere in the valley is not measured here.", zoom: 0.6, elev: 16 } });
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

  // Light across the land shows its shape; light from behind the eye hides it. So the opening view
  // looks north, to the high Himalaya, from whichever side the sun is most nearly square to.
  const keyAz = (Math.atan2(light.uKey.value.x, -light.uKey.value.z) / RAD + 360) % 360;
  const square = (b: number) => Math.abs(Math.abs(((b - keyAz + 540) % 360) - 180) - 78);
  const openB = [168, 176, 184, 192, 200, 208, 216, 224].reduce((best, b) => (square(b) < square(best) ? b : best));

  interface Key { g: number; bearing: number; elev: number; dist: number; target: Vector3; side: number; /** Keep this bearing as written instead of turning the short way. */ turn?: boolean; /** Distance in world units instead, for places that only work from one spot whatever the screen. */ reach?: number }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const keys: Key[] = [
    { g: 0, bearing: openB, elev: 9.5, dist: 0.76, target: v(0, 4.2, 0), side: 1 },
    // Down over the rim and in under the cloud.
    { g: 1.15, bearing: openB + 10, elev: 21, dist: 0.52, target: v(0, 2, 0), side: 0.3 },
    // Held above the hills until it is past them, then let down over the city.
    { g: 1.7, bearing: openB + (nearestTurn(openB, cloudB) - openB) * 0.7, elev: 27, dist: 0.32, target: v(0, 1.2, 0), side: -0.5 },
    { g: 2.15, bearing: cloudB, elev: cloudElev, dist: 0.18, reach: 10.8, target: v(0, cloudY, 0), side: -1 },
    { g: 2.5, bearing: windB, elev: 15, dist: 0.27, reach: 14, target: v(0, 0.7, 0), side: -1 },
    { g: 3, bearing: windB + 26, elev: 50, dist: 0.8, target: v(0, 0, 0), side: -1 },
    // The land goes down while the eye sinks to the level of the two posts.
    { g: 3.6, bearing: windB + 40, elev: 24, dist: 0.55, target: v(0, 0.8, 0), side: 0 },
    { g: 4.4, bearing: nowB + 5, elev: 8.5, dist: 0.29, target: onCircle(nowB, DIAL_R, 2.6), side: 1 },
    // The day behind: back and up as it unrolls, then in on the widest difference.
    { g: 5.5, bearing: nowB - 24, elev: 18, dist: 0.5, target: onCircle(nowB, DIAL_R * 0.4, 2), side: 1 },
    { g: 6.55, bearing: nowB - 66, elev: 30, dist: 0.68, target: v(0, 1.2, 0), side: 1 },
    { g: 7, bearing: widestAt, elev: 17, dist: 0.46, target: onCircle(widestAt - 24, DIAL_R * 0.55, 1.9), side: 1 },
    // The day ahead: one turn of the dial, riding beside the hand.
    { g: 8, bearing: nowB + 35, elev: 22, dist: 0.66, target: v(0, 1.7, 0), side: -1 },
    { g: 8.5, bearing: nowB + 215, elev: 19, dist: 0.64, target: v(0, 1.7, 0), side: -1, turn: true },
    { g: 9, bearing: nowB + 395, elev: 25, dist: 0.66, target: v(0, 1.7, 0), side: -1, turn: true },
    { g: 10.07, bearing: weekB + 7, elev: 9, dist: 0.46, target: onCircle(weekB, DIAL_R * 0.74, 2.3), side: 1, turn: true },
    { g: 11, bearing: weekB - 9, elev: 14, dist: 0.5, target: onCircle(weekB, DIAL_R * 0.7, 2.3), side: 1, turn: true },
    { g: 12, bearing: openB - 14, elev: 8.5, dist: 0.82, target: v(0, 4.6, 0), side: 1 },
  ];
  // Always turn the short way, except where the turn is the point.
  let turned = 0;
  keys.forEach((k, i) => {
    if (i === 0) return;
    if (k.turn) { k.bearing += turned; return; }
    const was = k.bearing;
    k.bearing = nearestTurn(keys[i - 1].bearing, k.bearing);
    if (k.g === 8) turned = k.bearing - was;
  });
  // One smooth path through all of them: no stop at a key on the way, and no swing past one (Fritsch and Carlson).
  const track = (pick: (k: Key) => number) => {
    const ys = keys.map(pick), n = keys.length;
    const slope = ys.slice(1).map((y, i) => (y - ys[i]) / (keys[i + 1].g - keys[i].g));
    const m = ys.map((_, i) => (i === 0 || i === n - 1 || slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
    return (i: number, t: number) => {
      const h = keys[i + 1].g - keys[i].g, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  };
  const path = { bearing: track((k) => k.bearing), elev: track((k) => k.elev), x: track((k) => k.target.x), y: track((k) => k.target.y), z: track((k) => k.target.z), side: track((k) => k.side) };
  let distUnit = 0;
  let distAt: (i: number, t: number) => number = () => 1;
  const look = new Vector3();

  const windU = windFade as { value: number } | null;
  const windFull = windU?.value ?? 0;
  let low = 0, upright = false;
  const sunNow = new Vector3();
  const bandAt = (i: number) => { const { bands } = journey.get(); return bands[Math.min(bands.length - 1, i)]; };
  return {
    group, radius: radius * 0.62, journey: true,
    ground: (x, z) => Math.max(0, yOf(heightAt(x, z))) * standing(Math.hypot(x, z), low),
    point(hit) {
      if (!dial) return;
      const ms = hit ? dial.hourAt(hit.x, hit.z) : null;
      if (ms !== null) { hovered = true; journey.set({ probeMs: ms }); } else if (hovered) { hovered = false; journey.set({ probeMs: null }); }
    },
    pose(_, narrow, length): Pose {
      const at = g();
      upright = narrow;
      if (length !== distUnit) { distUnit = length; distAt = track((k) => (k.reach ? k.reach / length : k.dist)); }
      let i = keys.findIndex((k) => k.g > at) - 1;
      if (i < 0) i = keys.length - 2;
      const t = Math.min(1, Math.max(0, (at - keys[i].g) / (keys[i + 1].g - keys[i].g)));
      const chapter = Math.min(6, Math.floor(at / 2)), over = ramp(2 * chapter + 1, 2 * chapter + 2, at);
      const from = bandAt(chapter), to = bandAt(chapter + 1) ?? from;
      return {
        bearing: path.bearing(i, t), elev: path.elev(i, t), dist: distAt(i, t) * (narrow && at > 3 && at < 11.5 ? 1.12 : 1),
        target: look.set(path.x(i, t), path.y(i, t), path.z(i, t)),
        side: narrow ? 1 - ramp(0.2, 1, at) - ramp(1.2, 2, at) : path.side(i, t),
        band: narrow && from && to ? { top: from.top + (to.top - from.top) * over, bottom: from.bottom + (to.bottom - from.bottom) * over } : undefined,
      };
    },
    draw(renderer, scene, camera) {
      camera.updateMatrixWorld();
      land.prepare(renderer, camera.position);
      air3.render(renderer, scene, camera);
    },
    dispose() { land.dispose(); air3.dispose(); journey.set({ night: false }); },
    frame(t, dt) {
      const at = g();
      for (const c of clocks) c.value = t;

      // The land goes down from the airport outward, and comes back the same way.
      low = at < 6 ? ramp(3.02, 4, at) : 1 - ramp(11, 11.9, at);
      const airA = Math.max(presence(at, CH.now, CH.report), presence(at, CH.close));
      air.visible = airA > 0.01;
      for (const f of fading) f.set(airA);
      const onCloud = ramp(1.5, 2.1, at) * (1 - ramp(2.2, 2.45, at));
      const offWind = onCloud * 0.8 + ramp(2.7, 2.9, at) * (1 - ramp(3.5, 4, at)) * 0.5;
      // Cloud thins before the land moves and gathers again after it has risen.
      const cloudA = at < 6 ? 1 - ramp(3.05, 3.7, at) : ramp(11.3, 11.95, at);
      air3.set(t, cloudA);
      if (windU) windU.value = windFull * airA * (1 - offWind);
      marks.visible = onCloud > 0.3;
      ground.uLow.value = low;
      // An upright screen is seen from further off, which would thicken the mist for no reason in the weather.
      ground.uHaze.value = haze * (0.1 + 0.9 * airA) * (upright ? 0.5 : 1);
      ground.uCover.value = cloudA;
      ground.uVis.value = airA > 0.5 ? reach : 0;
      mast.scale.y = 0.02 + 0.98 * airA;
      if (modelRing) { modelRing.material.opacity = ramp(2.62, 2.9, at) * (1 - ramp(3, 3.5, at)); modelRing.visible = modelRing.material.opacity > 0.01; }

      // Light. At the report it is the sun of that report; ahead, it is the sun of the hour the hand is on.
      const aheadA = full ? presence(at, CH.ahead) : 0;
      sunNow.copy(sunDir);
      let orb = 0;
      if (full && dial && aheadA > 0.001) {
        const sunAt = solarPosition(new Date(dial.handHour(at).ms), full.lat, full.lon);
        unit(sunAt.azimuthDeg, sunAt.elevationDeg, sunNow);
        glow.position.copy(sunNow).multiplyScalar(11.5);
        orb = aheadA * ramp(-3, 1, sunAt.elevationDeg);
        sunNow.lerp(sunDir, 1 - aheadA).normalize();
      }
      glow.visible = orb > 0.01;
      glow.material.uniforms.uAlpha.value = orb;
      setLight(light, sunNow);
      journey.set({ night: light.uNight.value > 0.5 });
      const dark = light.uNight.value, key = light.uKey.value;
      // The instrument is lit from where the land is, a little higher so its shadow stays near it.
      ctx.sun.position.set(key.x, Math.max(0.55, key.y), key.z).normalize().multiplyScalar(26);
      ctx.sun.intensity = 2.0 - 1.2 * dark;
      ctx.sun.color.setRGB(1 - 0.28 * dark, 0.95 - 0.12 * dark, 0.87 + 0.13 * dark);
      ctx.fill.intensity = (p.dark ? 0.7 : 0.95) - 0.2 * dark;
      ctx.fill.color.setRGB(0.86 - 0.2 * dark, 0.93 - 0.15 * dark, 1);
      dial?.frame(at, dt);

      ground.uPulse.value = t === 0 ? 0 : (t * 0.11) % 1;
      const beat = (t * 0.45) % 1;
      beacon.scale.set(0.6 + beat * 2, 1, 0.6 + beat * 2);
      beacon.material.opacity = (1 - beat) * 0.8;
    },
  };
};
