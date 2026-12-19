/**
 * Simple Weather: the real Kathmandu Valley, and the journey the page's scrolling takes through it.
 * Literal: relief, the airport's layout, cloud base heights and cover, wind direction, visibility distance, sun position.
 * Illustrative: ground cover, cloud shape and drift, streak paths, mist.
 * When readings are compared the land lies down, so that from there on height only ever means a value (see timeline.ts).
 */
import { Color, Group, Vector2, Vector3 } from "three";
import { coverFraction, type CloudLayer } from "../../../metarSky";
import { CH, nearestTurn, presence, ramp } from "../../../journey";
import { solarPosition } from "../../../solar";
import type { JourneyData, SkyData } from "../worldData";
import { circle, FT_TO_KM, polyline, RAD, windField } from "../kit";
import { bandNow, journey } from "../journeyStore";
import type { EnvFactory, Pose } from "../stage";
import { createAir, createLight, decksFor, setLight } from "./air";
import type { Layout } from "./airport";
import { AIRPORT_M, createLand, KM_PER_DEG, reliefOf, standing, VALLEY_STRETCH, type Terrain } from "./land";
import { createTimeline } from "./timeline";
import { cloudName, skyLines, visibilityLine, windLine } from "../words";

const unit = (azimuthDeg: number, elevationDeg: number, out = new Vector3()) => {
  const a = azimuthDeg * RAD, e = elevationDeg * RAD;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};

export const smallScreen = () => window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;

export const valley = (full: JourneyData | null, terrain: Terrain, layout: Layout): EnvFactory => (ctx) => {
  const data: SkyData | null = full?.sky ?? null;
  const p = ctx.palette;
  const group = new Group();
  const { center } = terrain;
  const relief = reliefOf(terrain, layout);
  const { heightAt, near: radius } = relief;
  const elevM = data?.airportElevM ?? AIRPORT_M;
  const yOf = (h: number) => ((h - elevM) / 1000) * VALLEY_STRETCH;
  const small = smallScreen();
  // Without a report the hour is still known, so the sun stands where it is now; with nothing at all, in a plain morning.
  const sunHere = data ? data.sun : full ? solarPosition(new Date(full.nowMs), full.lat, full.lon) : { azimuthDeg: 140, elevationDeg: 35 };
  const sunDir = unit(sunHere.azimuthDeg, sunHere.elevationDeg);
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
  const land = createLand({ relief, elevM, light, palette: p, drift, speed, threshold: decks.length ? decks.reduce((m, d) => Math.min(m, d.threshold), 1) : 1, cover, haze, visKm: visKm || 10, reach, small, layout, pointScale: ctx.pointScale });
  const ground = land.uniforms;
  const { airport } = land;
  group.add(air3.sky, land.mesh, airport.group);
  ctx.sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  ctx.sun.shadow.map?.dispose();
  ctx.sun.shadow.map = null;

  // Everything that belongs to the airport report lives in `air`, and leaves with it.
  const air = new Group();
  group.add(air);
  const g = () => journey.get().g;
  /** 1 while the view is down at the airport itself. */
  const closeUp = (at: number) => ramp(0.1, 0.34, at) * (1 - ramp(1.12, 1.5, at));
  const inAir = () => Math.max(presence(g(), CH.now, CH.report), presence(g(), CH.close)) > 0.5 && closeUp(g()) < 0.3;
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
  group.add(mast);
  const beacon = polyline(circle(1, 0.12, 48), p.obs, { width: 1.5 });
  group.add(beacon);
  ctx.label({
    text: "Airport", sub: "VNKT", kind: "obs", when: inAir, at: new Vector3(0, 0.4, 0),
    inspect: { id: "airport", title: "Tribhuvan International (VNKT)", body: data ? `${Math.round(elevM).toLocaleString("en-GB")} m above sea level. ${skyLines(data.sky).join("; ")}. Wind: ${windLine(data).toLowerCase()}. Visibility: ${visibilityLine(data)}.` : "No airport report is available right now, so only the terrain is drawn.", zoom: 0.42, elev: 22 },
  });

  // Down at the airport: the parts of it a traveller would name.
  const [south, north] = layout.runway.ends, mid = (pts: number[][]) => [pts.reduce((q, c) => q + c[0], 0) / pts.length / 1000, pts.reduce((q, c) => q + c[1], 0) / pts.length / 1000];
  const spot = (x: number, z: number, up: number) => new Vector3(x, yOf(heightAt(x, z)) + up, z);
  const atAirport = () => g() > 0.93 && g() < 1.1;
  for (const b of layout.terminals) {
    // The international terminal carries its own name.
    const name = b.name.startsWith("Domestic") ? "Domestic terminal" : null, [x, z] = mid(b.pts);
    if (name) ctx.label({ text: name, kind: "plain", at: spot(x, z, 0.05), when: atAirport });
  }
  ctx.label({ text: "Control tower", kind: "plain", minor: true, at: spot(layout.tower[0] / 1000, layout.tower[1] / 1000, 0.075), when: atAirport });
  ctx.label({ text: "Runway 02/20", kind: "plain", at: spot((south[0] * 0.43 + north[0] * 0.57) / 1000, (south[1] * 0.43 + north[1] * 0.57) / 1000, 0.002), when: atAirport });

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
  const line = full ? createTimeline(ctx, full, light) : null;
  if (line) group.add(line.group);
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

  // Light across the land shows its shape; light from behind the eye hides it. So the opening view
  // looks north, to the high Himalaya, from whichever side the sun is most nearly square to.
  const keyAz = (Math.atan2(light.uKey.value.x, -light.uKey.value.z) / RAD + 360) % 360;
  const square = (b: number) => Math.abs(Math.abs(((b - keyAz + 540) % 360) - 180) - 78);
  const openB = [168, 176, 184, 192, 200, 208, 216, 224].reduce((best, b) => (square(b) < square(best) ? b : best));

  interface Key { g: number; bearing: number; elev: number; dist: number; target: Vector3; side: number; /** Distance in world units instead, for places that only work from one spot whatever the screen. */ reach?: number }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const frameR = radius * 0.62;
  /** Distance that fits this many world units of the time axis into the free part of the screen. */
  const fit = (span: number) => (span * 0.5 * 1.07) / frameR;
  const weekAt = line?.weekMid ?? 0, weekSpan = (line?.weekHalf ?? 8) * 2;
  // The airport from the side the sun lights, with the runway running away from the eye and the terminals on its near side.
  const portB = openB > 196 ? 214 : 152;
  const keys: Key[] = [
    { g: 0, bearing: openB, elev: 9.5, dist: 0.76, target: v(0, 4.2, 0), side: 1 },
    // One descent: off the mountains, over the rim, and down to the airport.
    { g: 0.5, bearing: openB + (portB - openB) * 0.45, elev: 21, dist: 0.36, target: v(0, 1.1, 0), side: 1 },
    { g: 1, bearing: portB, elev: 20, dist: 0.1, reach: 3.3, target: v(-0.12, 0.05, -0.1), side: 1 },
    // Held above the hills until it is past them, then let down again under the cloud.
    { g: 1.55, bearing: portB + (nearestTurn(portB, cloudB) - portB) * 0.5, elev: 22, dist: 0.2, reach: 8.5, target: v(0, 0.8, 0), side: 0 },
    { g: 2.15, bearing: cloudB, elev: cloudElev, dist: 0.18, reach: 10.8, target: v(0, cloudY, 0), side: -1 },
    { g: 2.5, bearing: windB, elev: 15, dist: 0.27, reach: 14, target: v(0, 0.7, 0), side: -1 },
    { g: 3, bearing: windB + 26, elev: 50, dist: 0.8, target: v(0, 0, 0), side: -1 },
    // The land goes down while the eye sinks to the level of the two posts.
    { g: 3.6, bearing: windB + 40, elev: 24, dist: 0.55, target: v(0, 0.8, 0), side: 0 },
    { g: 4.4, bearing: 186, elev: 8.5, dist: 0.29, target: v(0, 3.1, 0), side: 1 },
    // The day behind is laid out leftwards from now, then the eye goes in on the widest difference.
    { g: 5.5, bearing: 174, elev: 12, dist: 0.4, target: v(-2, 3.2, 0), side: 1 },
    { g: 6.55, bearing: 175, elev: 11, dist: fit(16.6), target: v(-7.2, 3, 0), side: 1 },
    { g: 7, bearing: 189, elev: 10, dist: fit(16.2), target: v(-7.5, 3.1, 0), side: 1 },
    // The day ahead: past now and along the same axis, beside the hand.
    { g: 8, bearing: 186, elev: 12, dist: fit(17.4), target: v(6.4, 2.9, 0.4), side: -1 },
    { g: 8.5, bearing: 180, elev: 10.5, dist: fit(17), target: v(6.9, 2.9, 0.4), side: -1 },
    { g: 9, bearing: 173, elev: 12, dist: fit(17.4), target: v(7.4, 2.9, 0.4), side: -1 },
    // The same axis drawn closer together, until every day stands on it.
    { g: 10.07, bearing: 186, elev: 12, dist: fit(weekSpan * 1.1), target: v(weekAt, 2.3, 0.4), side: 1 },
    { g: 11, bearing: 176, elev: 14, dist: fit(weekSpan * 1.1), target: v(weekAt, 2.3, 0.4), side: 1 },
    { g: 12, bearing: openB - 14, elev: 8.5, dist: 0.82, target: v(0, 4.6, 0), side: 1 },
  ];
  /** One smooth path through given values: no stop at a key on the way, and no swing past one (Fritsch and Carlson). */
  const monotone = (xs: number[]) => (ys: number[]) => {
    const n = ys.length, slope = ys.slice(1).map((y, i) => (y - ys[i]) / (xs[i + 1] - xs[i]));
    const m = ys.map((_, i) => (i === 0 || i === n - 1 || slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
    return (x: number) => {
      let i = xs.findIndex((q) => q > x) - 1; if (i < 0) i = n - 2;
      const h = xs[i + 1] - xs[i], t = Math.min(1, Math.max(0, (x - xs[i]) / h)), t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  };
  // ---- The landing (g 0 to 1) ----------------------------------------------------------------
  // Flown along the real centreline, in metres across the runway (+ east), along it (+ north) and above it: over the fence at
  // threshold 02, level a few metres up with the markings running under, then up and out to the east to turn toward the terminal.
  // Each row: when, where the eye is, and what it looks at.
  const f = airport.frame, signAt = airport.signAt, midY = yOf(heightAt(f.cx, f.cz));
  const overRunway = (across: number, along: number, up: number) => { const x = f.cx + (-f.uz * across + f.ux * along) / 1000, z = f.cz + (f.ux * across + f.uz * along) / 1000; return new Vector3(x, yOf(heightAt(x, z)) + up / 1000, z); };
  const flight = (narrow: boolean) => {
    const last = narrow ? overRunway(215, 236, 37) : overRunway(112, 128, 31);
    const rows: Array<[number, Vector3, Vector3]> = [
      [0.1, overRunway(90, -5200, 900), overRunway(0, -1500, 40)],
      [0.26, overRunway(20, -3050, 300), overRunway(0, -1250, 0)],
      [0.38, overRunway(0, -2050, 78), overRunway(0, -1180, 0)],
      [0.48, overRunway(0, -1640, 19), overRunway(0, -1150, 2)],
      [0.58, overRunway(-2, -1180, 7.5), overRunway(-2, -640, 5)],
      [0.69, overRunway(-3, -620, 7), overRunway(-8, -60, 9)],
      [0.78, overRunway(6, -270, 9), overRunway(-70, 190, 13)],
      [0.88, overRunway(58, -20, 19), overRunway(-190, 300, 20)],
      [1, last, signAt ? signAt.clone().add(new Vector3(0, narrow ? -0.034 : -0.029, 0)).add(overRunway(0, narrow ? 0 : 12, 0).sub(overRunway(0, 0, 0)).setY(0)) : overRunway(-290, 315, 20)],
    ];
    const at = monotone(rows.map(([q]) => q)), part = (k: 1 | 2) => (["x", "y", "z"] as const).map((c) => at(rows.map((q) => q[k][c])));
    const eye = part(1), aim = part(2);
    return (q: number, outEye: Vector3, outAim: Vector3) => { const u = Math.min(1, Math.max(0.1, q)); outEye.set(eye[0](u), eye[1](u), eye[2](u)); outAim.set(aim[0](u), aim[1](u), aim[2](u)); };
  };
  const landing = { wide: flight(false), narrow: flight(true) };
  const eyeAt = new Vector3(), aimAt = new Vector3(), orbitEye = new Vector3();
  /** How far the view is flown rather than orbited: 1 from the valley's rim to the composed view, then handed back on the way up. */
  const flown = (at: number) => ramp(0.02, 0.3, at) * (1 - ramp(1.02, 1.5, at));
  let lastBearing = openB;

  // Always turn the short way.
  keys.forEach((k, i) => { if (i > 0) k.bearing = nearestTurn(keys[i - 1].bearing, k.bearing); });
  const times = monotone(keys.map((k) => k.g)), track = (pick: (k: Key) => number) => times(keys.map(pick));
  const path = { bearing: track((k) => k.bearing), elev: track((k) => k.elev), x: track((k) => k.target.x), y: track((k) => k.target.y), z: track((k) => k.target.z), side: track((k) => k.side) };
  let distUnit = 0;
  let distAt: (at: number) => number = () => 1;
  const look = new Vector3();

  const windU = windFade as { value: number } | null;
  const windFull = windU?.value ?? 0;
  let low = 0, upright = false;
  const clearRange = ground.uRange.value as number;
  const sunNow = new Vector3();
  /** Where along the time axis the view is, so the shadows are drawn there. */
  let cameraX = 0;
  const dayAir = p.bg.clone(), nightAir = new Color("#0b0f17"); // the dark tokens' page colour, which the text wears at night
  return {
    group, radius: frameR, journey: true,
    warm: (renderer, scene, camera) => air3.warm(renderer, scene, camera),
    air: (out) => out.copy(dayAir).lerp(nightAir, light.uNight.value > 0.5 ? 1 : 0),
    // The eye keeps well above the hills, and may come lower only over the airport.
    ground: (x, z) => Math.max(0, yOf(heightAt(x, z))) * standing(Math.hypot(x, z), low) + 1.1 * (1 - flown(g())) ** 2 + 0.003,
    point(eye, ray) {
      if (!line) return;
      // Where the line of sight meets the board.
      const k = eye && ray && ray.z < -1e-4 ? -eye.z / ray.z : -1;
      const ms = eye && ray && k > 0 ? line.hourAt(eye.x + ray.x * k, eye.y + ray.y * k) : null;
      if (ms !== null) { hovered = true; journey.set({ probeMs: ms }); } else if (hovered) { hovered = false; journey.set({ probeMs: null }); }
    },
    pose(_, narrow, length): Pose {
      const at = g();
      upright = narrow;
      if (length !== distUnit) { distUnit = length; distAt = track((k) => (k.reach ? k.reach / length : k.dist)); }
      cameraX = look.x;
      let bearing = path.bearing(at), elev = path.elev(at), dist = distAt(at) * (narrow && at > 3 && at < 5 ? 1.12 : 1);
      look.set(path.x(at), path.y(at), path.z(at));
      const w = flown(at);
      if (w > 0) {
        // Eye and aim are flown; the stage still gets them as an orbit, so turning and leaning work here as everywhere.
        (narrow ? landing.narrow : landing.wide)(at, eyeAt, aimAt);
        const e = elev * RAD, b = bearing * RAD, d = dist * length;
        orbitEye.set(look.x + d * Math.cos(e) * Math.sin(b), look.y + d * Math.sin(e), look.z - d * Math.cos(e) * Math.cos(b));
        orbitEye.lerp(eyeAt, w); look.lerp(aimAt, w);
        const dx = orbitEye.x - look.x, dy = orbitEye.y - look.y, dz = orbitEye.z - look.z, far = Math.hypot(dx, dy, dz);
        bearing = nearestTurn(lastBearing, Math.atan2(dx, -dz) / RAD); elev = Math.asin(dy / far) / RAD; dist = far / length;
      } else if (Math.abs(nearestTurn(bearing, lastBearing) - bearing) < 60) bearing = nearestTurn(lastBearing, bearing);
      lastBearing = bearing;
      return {
        bearing, elev, dist, target: look, side: path.side(at), band: narrow ? bandNow(at) : undefined,
        sway: 1 - 0.8 * w, grip: 1 + 9 * w, lens: 30 - (narrow ? 4 : 5) * ramp(0.78, 1, at) * w + 8 * ramp(0.3, 0.5, at) * (1 - ramp(0.7, 0.95, at)),
      };
    },
    draw(renderer, scene, camera) {
      camera.updateMatrixWorld();
      land.prepare(renderer, camera.position);
      air3.render(renderer, scene, camera);
    },
    dispose() { land.dispose(); air3.dispose(); line?.dispose(); ctx.sun.target.position.set(0, 0, 0); ctx.sun.target.updateMatrixWorld(); journey.set({ night: false }); },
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
      const near = closeUp(at);
      air3.set(t, cloudA * (1 - 0.35 * near), near);
      // The runway lights run ahead of the eye as it comes in, once, and stay on while it is there.
      airport.sweep.value = t === 0 ? 1.4 : -0.25 + 1.65 * ramp(0.26, 0.72, at);
      airport.lit.value = Math.max(near, light.uNight.value * (1 - low));
      airport.group.visible = low < 0.995;
      if (windU) windU.value = windFull * airA * (1 - offWind) * (0.5 + 0.5 * ramp(1, 2, at)) * (1 - near);
      marks.visible = onCloud > 0.3;
      ground.uLow.value = low;
      // An upright screen is seen from further off, which would thicken the mist for no reason in the weather.
      ground.uHaze.value = haze * (0.1 + 0.9 * airA) * (upright ? 0.5 : 1);
      ground.uRange.value = clearRange * (upright ? 1.9 : 1);
      ground.uCover.value = cloudA;
      ground.uVis.value = airA > 0.5 && near < 0.05 ? reach : 0;
      mast.scale.y = 0.02 + 0.98 * airA * (1 - near); mast.visible = beacon.visible = near < 0.9;
      if (modelRing) { modelRing.material.opacity = ramp(2.62, 2.9, at) * (1 - ramp(3, 3.5, at)); modelRing.visible = modelRing.material.opacity > 0.01; }

      // Light. At the report it is the sun of that report; ahead, it is the sun of the hour the hand is on.
      const aheadA = full ? presence(at, CH.ahead) : 0;
      sunNow.copy(sunDir);
      if (full && line && aheadA > 0.001) {
        const sunAt = solarPosition(new Date(line.handHour(at).ms), full.lat, full.lon);
        unit(sunAt.azimuthDeg, sunAt.elevationDeg, sunNow);
        sunNow.lerp(sunDir, 1 - aheadA).normalize();
      }
      setLight(light, sunNow);
      journey.set({ night: light.uNight.value > 0.5 });
      const dark = light.uNight.value, key = light.uKey.value;
      // The instrument is lit from where the land is, a little higher so its shadow stays near it.
      ctx.sun.position.set(key.x, Math.max(0.55, key.y), key.z).normalize().multiplyScalar(26);
      const along = at > 5 && at < 11.5 ? cameraX : 0;
      ctx.sun.target.position.set(along, 0, 0); ctx.sun.target.updateMatrixWorld(); ctx.sun.position.x += along;
      ctx.sun.intensity = 2.0 - 1.2 * dark;
      ctx.sun.color.setRGB(1 - 0.28 * dark, 0.95 - 0.12 * dark, 0.87 + 0.13 * dark);
      ctx.fill.intensity = (p.dark ? 0.7 : 0.95) - 0.2 * dark;
      ctx.fill.color.setRGB(0.86 - 0.2 * dark, 0.93 - 0.15 * dark, 1);
      line?.frame(at, dt);

      ground.uPulse.value = t === 0 ? 0 : (t * 0.11) % 1;
      const beat = (t * 0.45) % 1;
      beacon.scale.set(0.6 + beat * 2, 1, 0.6 + beat * 2);
      beacon.material.opacity = (1 - beat) * 0.8;
    },
  };
};
