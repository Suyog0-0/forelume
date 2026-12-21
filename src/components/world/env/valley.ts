/**
 * Simple Weather: the real Kathmandu Valley, and the journey the page's scrolling takes through it.
 * Literal: relief, the airport's layout, cloud base heights and cover, wind direction, visibility distance, sun position.
 * Illustrative: ground cover, cloud shape and drift, streak paths, mist.
 * From the runway on, the camera belongs to a departure (departure.ts), and the readings are compared on its flight deck (timeline.ts).
 */
import { Color, Group, Vector2, Vector3 } from "three";
import { coverOktas, coverFraction, type CloudLayer } from "../../../metarSky";
import { CH, monotone, nearestTurn, presence, ramp } from "../../../journey";
import { solarPosition } from "../../../solar";
import type { JourneyData, SkyData } from "../worldData";
import { circle, disposeTree, FT_TO_KM, polyline, RAD, windField } from "../kit";
import { bandNow, journey } from "../journeyStore";
import type { EnvFactory, Pose } from "../stage";
import { createAir, createLight, decksFor, holdDay, setLight } from "./air";
import type { Layout } from "./airport";
import { AIRPORT_M, createLand, KM_PER_DEG, reliefOf, VALLEY_STRETCH, type Terrain } from "./land";
import { AHEAD_FROM, createDeparture } from "./departure";
import { baseRing, groundRule, heightRule, windsock, type Marked } from "./marks";
import { createTimeline } from "./timeline";
import { clock, cloudName, skyLines, visibilityLine, windLine } from "../words";

/** The glass goes down before the flight deck is left. */
const LEAVING = 15.01;
/** How far the light theme's shade is kept from black, in luminance, so that dark text can stand on it. */
const LIFTED = 0.18;
/** Height of the glass against its length: low enough to leave the land above it in view, taller where a narrow screen makes it short. */
const LOW = 0.8, LOW_NARROW = 1.5;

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
  const inAir = () => presence(g(), CH.now, CH.report) > 0.5 && closeUp(g()) < 0.3 && g() < 2.66;
  const fading: Array<{ set(v: number): void }> = [];
  const fade = (material: { opacity: number }) => { const full = material.opacity; fading.push({ set: (v) => { material.opacity = full * v; } }); };

  // The report is told one reading at a time, and only the one being told is marked. In the wide view at the opening all are named.
  const telling = (from: number, to: number) => { const at = g(); return at > from && at < to; };
  const cloudTold = () => telling(1.4, 2.33), visTold = () => telling(2.3, 2.66), windTold = () => telling(2.86, 3.45);
  const named = (told: () => boolean) => () => inAir() && (g() < 1.2 || told());
  const marks = new Group(), cloudMarks: Marked[] = [], visMarks: Marked[] = [];
  group.add(marks);
  /** Which way the rule of the visibility runs: up the right of the high view, once it is known where that stands. */
  let ruleB = 136;
  const clocks: Array<{ value: number }> = [ground.uTime as { value: number }];
  let top = 3;
  layers.forEach((layer, i) => {
    const y = layer.baseFt * FT_TO_KM * VALLEY_STRETCH;
    if (y < 9) { const ring = baseRing(y, data?.sky.kind === "vertical-visibility" ? null : layer.cover, 2.1 - Math.min(0.9, i * 0.45), p.ink); marks.add(ring.group); cloudMarks.push(ring); }
    const obscured = data?.sky.kind === "vertical-visibility";
    const name = obscured ? "Sky obscured" : cloudName(layer.cover);
    const base = obscured && data?.sky.kind === "vertical-visibility" && data.sky.ft === null ? "height not reported" : `${layer.baseFt.toLocaleString("en-GB")} ft`, eighths = coverOktas(layer.cover).filter((n, k, all) => k === 0 || n !== all[0]).join(" to ");
    // Keep the label on the viewer's left so it clears the mast as the view turns.
    ctx.label({
      text: name, sub: obscured ? base : `${base}, ${eighths} of 8 parts`, when: named(cloudTold), at: () => {
        if (cloudTold() && y < 9) { const b = (ctx.bearing() + 90) * RAD; return new Vector3(Math.sin(b) * 2.1, y + 0.12, -Math.cos(b) * 2.1); }
        const a = (ctx.bearing() + 128 + i * 24) * RAD; return new Vector3(Math.sin(a) * radius * 0.42, y + 0.7, -Math.cos(a) * radius * 0.42); },
      inspect: { id: `cloud-${i}`, title: name, body: `Base ${base} above the airport, drawn at that height. The amount of cloud follows the reported cover; its drift is illustrative.`, zoom: 0.62, elev: 9 },
    });
    top = Math.max(top, y + 1.2);
  });

  const reading = layers.filter((l) => l.baseFt * FT_TO_KM * VALLEY_STRETCH < 9).reduce((low, l) => Math.max(low, l.baseFt), 0);
  if (reading > 0) { const rule = heightRule(reading, VALLEY_STRETCH, p.ink); marks.add(rule.group); cloudMarks.push(rule); }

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
    // A whole line where the report gives a distance; a broken one where it only says "this far or more".
    const ring = polyline(circle(r, 0, 180).map((v) => v.setY(yOf(heightAt(v.x, v.z)) + 0.09)), p.obs, { width: 3, opacity: 0.95, ...(data.visibilityCapped ? { dash: [0.5, 0.35] as [number, number] } : {}) });
    visMarks.push({ group: new Group().add(ring), set: (v) => { ring.material.opacity = 0.95 * v; } });
    group.add(visMarks[0].group);
    ctx.label({
      text: "Visibility", sub: visibilityLine(data), kind: "obs", when: named(visTold), at: () => { const a = (visTold() ? ruleB : ctx.bearing() - 130) * RAD; const x = Math.sin(a) * r, z = -Math.cos(a) * r; return new Vector3(x, yOf(heightAt(x, z)) + 0.2, z); },
      inspect: { id: "visibility", title: `Visibility ${visibilityLine(data)}`, body: visKm > radius * 0.92 ? "The reported distance reaches past the edge of this terrain, so the ring stops at the edge." : "The ring lies on the ground at the reported distance from the airport. Haze thickens as visibility drops.", zoom: 0.95, elev: 48 },
    });
  }

  let windFade: { value: number } | null = null;
  if (windy && data) {
    const wind = windField({ towardDeg: toward, speed: 0.5 + data.windKmh! * 0.11, count: 150, radius: radius * 0.7, yMin: 0.4, yMax: 2.2, length: 3.6, width: 2.2, wobble: 0.2, seed: 9, res: ctx.resolution, color: p.obs.clone().lerp(new Color("#ffffff"), 0.25), opacity: 0.85 });
    clocks.push(wind.uniforms.uTime as { value: number });
    windFade = wind.uniforms.uOpacity as { value: number };
    air.add(wind.mesh);
    const from = new Vector3(-drift.x * 5.4, 1.3, -drift.y * 5.4);
    ctx.label({ text: "Wind", sub: windLine(data), kind: "obs", when: () => inAir() && g() < 1.2, at: from, inspect: { id: "wind", title: `Wind ${windLine(data).toLowerCase()}`, body: "Streaks travel the way the wind was blowing at the airport, faster when the report is stronger. Wind elsewhere in the valley is not measured here.", zoom: 0.6, elev: 16 } });
  }

  // Beside the runway, where an airport has one: the windsock, and the air that fills it, streaking low over the tarmac.
  const beside = (across: number, along: number, up: number) => { const f = airport.frame, x = f.cx + (-f.uz * across + f.ux * along) / 1000, z = f.cz + (f.ux * across + f.uz * along) / 1000; return new Vector3(x, yOf(heightAt(x, z)) + up / 1000, z); };
  const blows = data !== null && data.windKmh !== null, sock = blows ? windsock({ at: beside(-44, 914, 0), kmh: data.windKmh!, toward: windy ? toward : null, light }) : null;
  let lowWind: ReturnType<typeof windField> | null = null;
  if (sock && data) {
    group.add(sock.mesh);
    ctx.label({ text: "Wind", sub: windLine(data), kind: "obs", when: windTold, at: sock.name });
    if (windy) {
      lowWind = windField({ towardDeg: toward, speed: 0.006 + data.windKmh! * 0.0011, count: 96, radius: 0.15, yMin: 0.0012, yMax: 0.016, length: 0.02 + Math.min(40, data.windKmh!) * 0.0007, width: 3.4, wobble: 0.0006, seed: 21, res: ctx.resolution, color: p.obs.clone().lerp(new Color("#ffffff"), p.dark ? 0.35 : 0.08), opacity: 1 });
      lowWind.mesh.position.copy(beside(-12, 900, 0)); clocks.push(lowWind.uniforms.uTime as { value: number }); group.add(lowWind.mesh);
    }
  }

  // The model's own visibility estimate, on the same ground at the same scale: the first hint of two accounts.
  const modelVis = full?.measures.find((m) => m.id === "visibility")?.fc ?? null;
  const modelRing = modelVis !== null && modelVis <= radius * 0.92
    ? polyline(circle(modelVis, 0, 220).map((v) => v.setY(yOf(heightAt(v.x, v.z)) + 0.09)), p.fc, { width: 1.8, opacity: 0 }) : null;
  if (modelRing && modelVis !== null) {
    group.add(modelRing);
    ctx.label({ text: "Open-Meteo estimate", sub: `${modelVis.toFixed(1)} km`, kind: "fc", when: () => g() > 2.38 && g() < 2.62, at: () => { const a = (ctx.bearing() + 150) * RAD; const x = Math.sin(a) * modelVis, z = -Math.cos(a) * modelVis; return new Vector3(x, yOf(heightAt(x, z)) + 0.2, z); } });
  }

  // Two ridges everyone in the valley knows, for bearings.
  for (const [name, lat, lon] of [["Shivapuri", 27.811, 85.385], ["Phulchoki", 27.572, 85.405]] as const) {
    const x = (lon - center.lon) * KM_PER_DEG * Math.cos(center.lat * RAD);
    const z = -(lat - center.lat) * KM_PER_DEG;
    ctx.label({ text: name, kind: "mute", minor: true, when: inAir, at: new Vector3(x, yOf(heightAt(x, z)) + 0.15, z) });
  }
  ctx.label({ text: "N", kind: "mute", minor: true, when: inAir, at: new Vector3(0, yOf(heightAt(0, -radius * 0.86)) + 0.2, -radius * 0.86) });


  // ---- The journey ---------------------------------------------------------------------------
  const trip = createDeparture({
    light, dark: p.dark, small, frame: airport.frame, groundAt: (x, z) => yOf(heightAt(x, z)), onReady: () => journey.set({ aboard: true }),
    deck: full && data ? { temp: full.measures[0]?.obs == null ? "—" : `${full.measures[0].obs.toFixed(0)} °C`, wind: windLine(data), cloud: skyLines(data.sky)[0], time: full.measures[0]?.obsMs == null ? "" : clock(full.measures[0].obsMs) } : null,
  });
  Object.assign(ground, trip.craft.cast);
  // The instrument's labels stay on the page, where they are sharp and can be pressed; only the places they name are on the flight deck.
  let projected = 0;
  const line = full ? createTimeline({ ...ctx, label: (l) => ctx.label({ ...l, when: () => projected > 0.9 && (l.when?.() ?? true), at: () => trip.toWorld((typeof l.at === "function" ? l.at() : l.at).clone()) }) }, full) : null;
  if (line) trip.holo.add(line.group);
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
  // Under the cloud: the eye below the base, looking at it.
  const cloudY = Math.min(4, lowBase);
  const cloudElev = -Math.asin((cloudY - Math.max(0.6, Math.min(1.2, lowBase * 0.5))) / 10.8) / RAD;
  const cloudB = clearFrom(232, cloudElev, 0.18, cloudY);
  ruleB = cloudB + 34 - 130;
  if (visMarks.length) { const rule = groundRule(Math.min(visKm, radius * 0.92), ruleB, (x, z, up) => new Vector3(x, yOf(heightAt(x, z)) + up, z), p.obs); group.add(rule.group); visMarks.push(rule); }

  // Light across the land shows its shape; light from behind the eye hides it. So the opening view
  // looks north, to the high Himalaya, from whichever side the sun is most nearly square to.
  const keyAz = (Math.atan2(light.uKey.value.x, -light.uKey.value.z) / RAD + 360) % 360;
  const square = (b: number) => Math.abs(Math.abs(((b - keyAz + 540) % 360) - 180) - 78);
  const openB = [168, 176, 184, 192, 200, 208, 216, 224].reduce((best, b) => (square(b) < square(best) ? b : best));

  interface Key { g: number; bearing: number; elev: number; dist: number; target: Vector3; side: number; /** Distance in world units instead, for places that only work from one spot whatever the screen. */ reach?: number }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const frameR = radius * 0.62;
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
    // High over the field, with the ring of what can be seen from it laid out below.
    { g: 2.5, bearing: cloudB + 34, elev: 47, dist: 0.8, target: v(0, 0, 0), side: -1 },
    // From here to the end the view goes with the aircraft; this only holds the place it leaves from.
    { g: 3, bearing: cloudB + 34, elev: 47, dist: 0.8, target: v(0, 0, 0), side: -1 },
  ];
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
  const flown = (at: number) => ramp(0.02, 0.3, at) * (1 - ramp(1.02, 1.85, at));
  let lastBearing = openB;

  // Always turn the short way.
  keys.forEach((k, i) => { if (i > 0) k.bearing = nearestTurn(keys[i - 1].bearing, k.bearing); });
  const times = monotone(keys.map((k) => k.g)), track = (pick: (k: Key) => number) => times(keys.map(pick));
  const path = { bearing: track((k) => k.bearing), elev: track((k) => k.elev), x: track((k) => k.target.x), y: track((k) => k.target.y), z: track((k) => k.target.z), side: monotone([0, 1, 1.55, 2.15, 2.9, 3.4, 3.9, 4.4, 4.75, 5.2, 5.9, 6.4, 15, 15.4, 15.8, 16, 16.1, 16.3, 17.6, 17.9, 18])([1, 1, 0, -1, -1, -0.4, 0, 1, 1, 0.2, 0.2, 1, 1, 0.2, 1, 1, 1, 0, 0, 1, 1]) };
  /** What the displays show at each point: the middle of it and how much of it, in the instrument's units. */
  const view = [8.4, 9.5, 10.55, 11.499, 11.5, 13, 14.07, 15], shownMid = monotone(view)([0.2, -2.4, -7.6, -7.6, 6.5, 6.5, weekAt, weekAt]), shownSpan = monotone(view)([9, 12.5, 18, 18, 18.6, 18.6, weekSpan * 1.13, weekSpan * 1.13]);
  let distUnit = 0;
  let distAt: (at: number) => number = () => 1;
  const look = new Vector3();

  const windU = windFade as { value: number } | null;
  const windFull = windU?.value ?? 0;
  let upright = false, seconds = 0;
  // A phone on its side (the same test as in world.css): text covers half of everything there is to see.
  const onSide = window.matchMedia("(min-width: 640px) and (max-height: 520px)");
  const clearRange = ground.uRange.value as number;
  const sunNow = new Vector3();

  return {
    group, radius: frameR, journey: true,
    warm: (renderer, scene, camera) => air3.warm(renderer, scene, camera),
    // The eye keeps well above the hills, and may come lower only over the airport.
    ground: (x, z) => Math.max(0, yOf(heightAt(x, z))) + 1.1 * (1 - flown(g())) ** 2 + 0.003,
    point(eye, ray) {
      if (!line) return;
      // Where the line of sight meets the display.
      const a = eye && ray ? trip.toHolo(eye.clone()) : null, b = eye && ray ? trip.toHolo(eye.clone().addScaledVector(ray.clone().normalize(), 0.001)).sub(a!) : null;
      const k = a && b && b.z < -1e-6 ? -a.z / b.z : -1;
      const ms = a && b && k > 0 ? line.hourAt(a.x + b.x * k, a.y + b.y * k) : null;
      if (ms !== null) { hovered = true; journey.set({ probeMs: ms }); } else if (hovered) { hovered = false; journey.set({ probeMs: null }); }
    },
    pose(_, narrow, length): Pose {
      const at = g();
      upright = narrow;
      if (length !== distUnit) { distUnit = length; distAt = track((k) => (k.reach ? k.reach / length : k.dist)); }
      let bearing = path.bearing(at), elev = path.elev(at), dist = distAt(at);
      look.set(path.x(at), path.y(at), path.z(at));
      const w = flown(at);
      if (w > 0) {
        // Eye and aim are flown; the stage still gets them as an orbit, so turning and leaning work here as everywhere.
        (narrow ? landing.narrow : landing.wide)(at, eyeAt, aimAt);
        // Turn, height and distance go over each by itself, the distance by the same share each moment: two places mixed would keep all the turning for the last of the way.
        const dx = eyeAt.x - aimAt.x, dy = eyeAt.y - aimAt.y, dz = eyeAt.z - aimAt.z, far = Math.hypot(dx, dy, dz), d = dist * length;
        bearing += (nearestTurn(bearing, Math.atan2(dx, -dz) / RAD) - bearing) * w; elev += (Math.asin(dy / far) / RAD - elev) * w;
        dist = (d * (far / d) ** w) / length; look.lerp(aimAt, w);
        bearing = nearestTurn(lastBearing, bearing);
      } else if (Math.abs(nearestTurn(bearing, lastBearing) - bearing) < 60) bearing = nearestTurn(lastBearing, bearing);
      lastBearing = bearing;
      if (trip.active(at)) {
        const e = elev * RAD, b = bearing * RAD, d = dist * length;
        orbitEye.set(look.x + d * Math.cos(e) * Math.sin(b), look.y + d * Math.sin(e), look.z - d * Math.cos(e) * Math.cos(b));
        const c = trip.camera(at, journey.get().film, narrow, orbitEye, look);
        return { bearing, elev, dist, target: look, side: path.side(at), band: narrow ? bandNow(at) : undefined, sway: 0.12, lens: c.lens, rig: { eye: c.eye, turn: c.turn, near: c.near, hold: ramp(2.5, 2.56, at) } };
      }
      return {
        bearing, elev, dist, target: look, side: path.side(at), band: narrow ? bandNow(at) : undefined,
        sway: 1 - 0.8 * w, grip: 1 + 9 * w, lens: 30 - (narrow ? 4 : 5) * ramp(0.78, 1, at) * w + 8 * ramp(0.3, 0.5, at) * (1 - ramp(0.7, 0.95, at)),
      };
    },
    draw(renderer, scene, camera) {
      camera.updateMatrixWorld();
      trip.load(renderer);
      trip.prepare(renderer, seconds);
      land.prepare(renderer, camera);
      air3.render(renderer, scene, camera);
      trip.render(renderer, camera, g(), seconds);
    },
    dispose() {
      land.dispose(); air3.dispose(); journey.set({ night: false });
      if (line) { line.group.removeFromParent(); disposeTree(line.group); line.dispose(); }
      trip.dispose();
    },
    frame(t, dt) {
      const at = g();
      for (const c of clocks) c.value = t;

      seconds = t;
      trip.frame(at, journey.get().film, t, dt);
      // What marks the report on the valley stays behind when the view goes to the runway.
      const marksA = 1 - ramp(2.56, 2.78, at);
      const airA = presence(at, CH.now, CH.report) * marksA;
      air.visible = airA > 0.01;
      for (const f of fading) f.set(airA);
      const onCloud = ramp(1.5, 2.1, at) * (1 - ramp(2.2, 2.45, at));
      const offWind = Math.max(onCloud * 0.85, ramp(2.2, 2.4, at) * (1 - ramp(2.56, 2.64, at)));
      // Held back a little round the departure: the aircraft would otherwise fly its first minutes inside one.
      const aloft = ramp(2.75, 3, at);
      const near = closeUp(at);
      air3.set(t, (1 - 0.35 * near) * (1 - 0.3 * aloft) * (1 - 0.5 * ramp(2.28, 2.46, at) * (1 - ramp(2.54, 2.7, at))), Math.max(near, aloft));
      // The runway lights run ahead of the eye as it comes in, once, and stay on while it is there.
      airport.sweep.value = t === 0 ? 1.4 : -0.25 + 1.65 * ramp(0.26, 0.72, at);
      airport.lit.value = Math.max(near, aloft * 0.8, light.uNight.value);
      if (windU) windU.value = windFull * airA * (1 - offWind) * (0.5 + 0.5 * ramp(1, 2, at)) * (1 - near);
      // One reading gives way to the next: its marks draw in as the view arrives and are gone before the following ones come.
      const onVis = ramp(2.28, 2.46, at) * (1 - ramp(2.54, 2.7, at)), onWind = ramp(2.84, 2.98, at) * (1 - ramp(3.3, 3.7, at));
      for (const m of cloudMarks) { m.set(onCloud); m.group.visible = onCloud > 0.01; }
      for (const m of visMarks) { const v = Math.max(onVis, m === visMarks[0] ? 0.7 * airA * (1 - near) * (1 - ramp(1, 1.5, at)) : 0); m.set(v); m.group.visible = v > 0.01; }
      ground.uVeil.value = data?.visibilityCapped ? 0 : onVis;
      if (sock) { sock.mesh.visible = at > 2.7 && (at < 5 || at > 15.9); sock.set(t); }
      if (lowWind) { lowWind.uniforms.uOpacity.value = onWind; lowWind.mesh.visible = onWind > 0.01; }
      // An upright screen is seen from further off, which would thicken the mist for no reason in the weather.
      ground.uHaze.value = haze * (0.35 + 0.65 * airA) * (upright ? 0.5 : 1);
      ground.uRange.value = clearRange * (upright ? 1.9 : 1);
      ground.uCover.value = 1 - 0.5 * aloft;
      ground.uVis.value = airA > 0.5 && near < 0.05 ? reach : 0;
      mast.scale.y = 0.02 + 0.98 * airA * (1 - near); mast.visible = beacon.visible = near < 0.9 && marksA > 0.01;
      if (modelRing) { modelRing.material.opacity = ramp(2.3, 2.48, at) * (1 - ramp(2.55, 2.8, at)); modelRing.visible = modelRing.material.opacity > 0.01; }

      // Light. At the report it is the sun of that report; ahead, it is the sun of the hour the hand is on.
      const aheadA = full ? presence(at, CH.ahead) : 0;
      sunNow.copy(sunDir);
      if (full && line && aheadA > 0.001) {
        const sunAt = solarPosition(new Date(line.handHour(at).ms), full.lat, full.lon);
        unit(sunAt.azimuthDeg, sunAt.elevationDeg, sunNow);
        sunNow.lerp(sunDir, 1 - aheadA).normalize();
      }
      holdDay(light, p.dark || onSide.matches);
      setLight(light, sunNow);
      // In the light theme the sky and the land are already dark while the sun is still low (below about 7°): there the text turns pale,
      // as in the dark theme, and snow and cloud stop short of white behind it, as they do there.
      const low = !light.hold.value && sunNow.y < 0.12;
      if (low) light.uHold.value = 1 - light.uNight.value;
      const seated = upright ? ramp(3.3, 3.9, at) * (1 - ramp(15.1, 15.4, at)) : 0, inDay = 1 - light.uNight.value;
      // More of it where text lies over the land itself: at the terminal, whose hill is in shade all afternoon, and on a narrow screen.
      const overLand = Math.max(upright ? 1 : 0, ramp(0.35, 0.62, at) * (1 - ramp(1.5, 1.8, at)));
      // In the dark theme the pale apron at the end is held lower, as small words stand straight on it.
      if (light.hold.value) light.uExposure.value *= 1 - 0.3 * ramp(17.2, 17.9, at) * inDay;
      light.uLift.value = light.hold.value ? 0 : LIFTED * (1 + 0.4 * overLand) * inDay * (1 - seated);
      const held = light.hold.value ? 0 : inDay * seated * ramp(5.2, 6.2, at);
      light.uCabinHold.value = Math.max(light.uHold.value, held); light.uCabinDay.value = light.uExposure.value * (1 - 0.42 * held);
      // Text stands straight on the scene, so it is pale when what is behind it is dark: at night, and on a narrow screen, where it
      // lies over the runway and then over the cabin itself. On a wide one it stays within the window, against the land.
      // In the light theme it is pale while the sun is low too (above); the dark theme's ink is pale already, and its rule stays as it was.
      // On its side a phone has no quiet place for it, so there the day itself is held back, as in the dark theme.
      journey.set({ night: light.uNight.value > 0.5 || low || onSide.matches || (upright && at > 3.9 && at < 15.26) });
      const dark = light.uNight.value, key = light.uKey.value;
      ctx.sun.position.set(key.x, Math.max(0.55, key.y), key.z).normalize().multiplyScalar(26);
      ctx.sun.intensity = 2.0 - 1.2 * dark;
      ctx.sun.color.setRGB(1 - 0.28 * dark, 0.95 - 0.12 * dark, 0.87 + 0.13 * dark);
      ctx.fill.intensity = (p.dark ? 0.7 : 0.95) - 0.2 * dark;
      ctx.fill.color.setRGB(0.86 - 0.2 * dark, 0.93 - 0.15 * dark, 1);
      // The glass comes up once the eye has settled in its seat, and is put away before it leaves. Between the hours behind and
      // those ahead it goes down into the one recorder and up out of the other while the head is turning.
      const on = ramp(7.2, 8, at) * (1 - ramp(LEAVING, 15.2, at)) * (at < AHEAD_FROM ? 1 - ramp(11.06, 11.4, at) : ramp(11.56, 11.94, at));
      projected = on;
      const large = trip.project(on, at, upright);
      if (line && on > 0) {
        const unitM = Math.min(0.048, (upright ? Math.min(0.66, 0.395 * Math.max(1, window.innerWidth / window.innerHeight / 0.46)) : 0.70) / shownSpan(at));
        trip.holo.scale.set(unitM * large, unitM * large * (upright ? LOW_NARROW : LOW) * on, unitM * large); trip.holo.position.set(-shownMid(at) * unitM * large, 0, 0); trip.holo.updateWorldMatrix(true, true);
        line.frame(at, dt);
      }

      ground.uPulse.value = t === 0 ? 0 : (t * 0.11) % 1;
      const beat = (t * 0.45) % 1;
      beacon.scale.set(0.6 + beat * 2, 1, 0.6 + beat * 2);
      beacon.material.opacity = (1 - beat) * 0.8;
    },
  };
};
