/**
 * Detailed Weather: the air over the airport, standing on a cut piece of the valley 28 km across.
 * Literal: the land (surveyed), one height scale for hills, cloud bases and rings, the share of sky that is cloud, wind direction,
 * reported visibility, the temperatures round the dial. Estimated and labelled so: the condensation level.
 * Illustrative: ground cover, the shape and the tops of clouds, the moving ring.
 */
import { BufferGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture, Float32BufferAttribute, FrontSide, Group, LinearFilter, Mesh, RedFormat, RingGeometry, ShaderMaterial, Vector2, Vector3, type Texture } from "three";
import airport from "../../../assets/vnkt-airport.json";
import terrain from "../../../assets/vnkt-terrain.json";
import { coverFraction } from "../../../metarSky";
import type { ColumnData } from "../worldData";
import { circle, polyline, RAD, segments, windField } from "../kit";
import { reliefOf } from "./land";
import { block, contact, grain, ground, lightUp, lobes, matter, opening, Parts, rod, stock } from "./matter";
import { smallScreen } from "./valley";
import type { EnvFactory } from "../stage";
import { clock, cloudName, skyLines, visibilityLine, windLine } from "../words";

const here = new Vector3(); // where a moving label stands, read at once by the stage
const R = 9; // radius of the piece of land
const KM = R / 14; // units to a kilometre along the ground
const H = 6; // world height of the scale, whatever its top
const BASE = 1.15; // where the runway lies above the table
const DIAL = R + 0.95;
const FT = 3.28084;

/** How the sky is shared out: where the noise is above the returned level there is cloud, and that is `share` of the area. */
function cloudLevel(share: number): number {
  const bins = new Uint32Array(256), data = grain().image.data as Uint8Array;
  for (let i = 0; i < data.length; i += 2) bins[data[i]] += 1;
  let left = share * (data.length / 2), v = 255;
  while (v > 0 && (left -= bins[v]) > 0) v -= 1;
  return v / 255;
}
const GATHER = /* glsl */ "uniform vec2 uDrift; uniform float uTime; float gather(vec2 p) { return texture2D(uGrain, p * 0.062 - uDrift * uTime * 0.0016 + vec2(0.36, 0.1)).r; }";

export const column = (data: ColumnData | null): EnvFactory => (ctx) => {
  const p = ctx.palette, small = smallScreen(), dark = p.dark;
  const group = new Group(), uTime = { value: 0 };
  lightUp(ctx, [-11, 12, 9], dark ? 2.1 : 2.6, dark ? 0.5 : 0.55);

  const layers = data?.sky.kind === "layers" ? data.sky.layers : data?.sky.kind === "vertical-visibility" ? [{ cover: "OVC" as const, baseFt: data.sky.ft ?? 100, convective: null }] : [];
  const spread = data && data.tempC !== null && data.dewC !== null ? data.tempC - data.dewC : null;
  // Espy's rule: about 400 ft of lift per °C between temperature and dew point.
  const lclFt = spread !== null && spread >= 0 ? Math.round((spread * 400) / 100) * 100 : null;
  const highest = Math.max(4500, lclFt ?? 0, ...layers.map((l) => l.baseFt));
  const topFt = Math.ceil((highest * 1.15) / 2000) * 2000;
  const yFt = (ft: number) => BASE + (ft / topFt) * H;
  const windy = data !== null && data.windKmh !== null && data.windKmh > 0 && !data.windVariable && data.windFromDeg !== null;
  const toward = windy ? data.windFromDeg! + 180 : 100;
  const drift = new Vector2(Math.sin(toward * RAD), -Math.cos(toward * RAD));

  // ---- The land --------------------------------------------------------------------------
  const relief = reliefOf(terrain, airport), home = relief.heightAt(0, 0);
  const yLand = (x: number, z: number) => Math.max(0.35, yFt((relief.heightAt(x / KM, z / KM) - home) * FT));
  const rings = small ? 48 : 76, spokes = small ? 132 : 208;
  const pos = new Float32Array((rings * spokes + 1) * 3), idx: number[] = [];
  pos.set([0, yLand(0, 0), 0]);
  for (let i = 0; i < rings; i += 1) for (let j = 0; j < spokes; j += 1) {
    const r = ((i + 1) / rings) * R, a = (j / spokes) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, at = 1 + i * spokes + j, next = 1 + i * spokes + ((j + 1) % spokes);
    pos.set([x, yLand(x, z), z], at * 3);
    if (i === 0) idx.push(0, next, at); else idx.push(at - spokes, next, at, at - spokes, next - spokes, next);
  }
  const landGeo = new BufferGeometry();
  landGeo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  landGeo.setIndex(idx);
  landGeo.computeVertexNormals();

  const ends = airport.runway.ends.map(([x, z]) => new Vector2((x / 1000) * KM, (z / 1000) * KM));
  const main = layers[0], shareOf = (l: (typeof layers)[number]) => cloudLevel(coverFraction(l.cover));
  const uScan = { value: 0 }, uShade = { value: main ? 1 : 0 };
  const visKm = data?.visibilityM && !data.visibilityCapped ? data.visibilityM / 1000 : null;
  const land = matter(ctx, { rough: 0.95, env: 0.75 }, {
    uniforms: {
      uTime, uDrift: { value: drift }, uScan, uShade, uLevel: { value: main ? shareOf(main) : 2 }, uA: { value: ends[0] }, uB: { value: ends[1] }, uStep: { value: H / (topFt / 500) },
      uVis: { value: visKm === null ? 99 : visKm * KM }, uInk: { value: p.ink }, uAir: { value: new Color(dark ? "#141c2a" : "#e9e6dd") }, uNight: { value: dark ? 1 : 0 },
      uBases: { value: [0, 1, 2].map((i) => (layers[i] ? yFt(layers[i].baseFt) : 99)) }, uLift: { value: main ? yFt(main.baseFt) : 0 },
    },
    head: `${GATHER} uniform float uScan, uShade, uLevel, uStep, uVis, uNight, uLift, uBases[3]; uniform vec2 uA, uB; uniform vec3 uInk, uAir;
      float along(float v, float w) { return 1.0 - smoothstep(0.0, fwidth(v) * w, abs(v)); }`,
    paint: `
      float h = at.y - ${BASE.toFixed(2)}, steep = 1.0 - normalize(up).y, r = length(at.xz);
      vec2 a = grainAt(at.xz * 0.11), b = grainAt(at.xz * 0.47), c = grainAt(at.xz * 1.7);
      // Ravines run down the slopes; the survey is too coarse to hold them.
      vec2 e = vec2(0.012, 0.0); float d0 = grainAt(at.xz * 0.2).g;
      push = vec3(d0 - grainAt((at.xz + e.xy) * 0.2).g, 0.0, d0 - grainAt((at.xz + e.yx) * 0.2).g) * (14.0 * smoothstep(0.04, 0.4, steep)) + vec3(b.g - 0.5, 0.0, c.g - 0.5) * 0.25;
      vec3 field = mix(vec3(0.30, 0.33, 0.12), vec3(0.50, 0.42, 0.20), smoothstep(0.35, 0.65, b.r + (c.r - 0.5) * 0.3));
      vec3 wood = mix(vec3(0.075, 0.13, 0.052), vec3(0.16, 0.21, 0.08), b.g * 0.7 + c.g * 0.3);
      vec3 rock = mix(vec3(0.30, 0.25, 0.18), vec3(0.42, 0.37, 0.29), c.g);
      vec3 tint = mix(field, wood, smoothstep(0.1, 0.75, h + (a.r - 0.5) * 0.9 + steep * 1.6));
      tint = mix(tint, rock, smoothstep(0.42, 0.7, steep + (c.g - 0.5) * 0.35) * 0.7);
      // The city fills the floor of the valley and thins out into fields.
      float town = smoothstep(5.2, 2.6, length(at.xz - vec2(-0.9, 0.1)) + (a.r - 0.5) * 4.2) * (1.0 - smoothstep(0.12, 0.45, h)) * (1.0 - smoothstep(0.05, 0.16, steep));
      float roof = grainAt(at.xz * 3.1).g;
      tint = mix(tint, mix(vec3(0.34, 0.21, 0.15), vec3(0.62, 0.56, 0.49), smoothstep(0.38, 0.62, roof)), town * (0.62 + 0.3 * c.g));
      // Runway 02/20 as mapped, its width drawn four times too wide to be seen at all.
      vec2 ab = uB - uA, q = at.xz - uA; float k = clamp(dot(q, ab) / dot(ab, ab), 0.0, 1.0), off = length(q - ab * k), side = fwidth(off);
      tint = mix(tint, vec3(0.30, 0.36, 0.14) * (0.8 + 0.4 * c.g), 1.0 - smoothstep(0.26, 0.34, off + (b.g - 0.5) * 0.2));
      tint = mix(tint, vec3(0.055), 1.0 - smoothstep(0.062 - side, 0.062 + side, off));
      tint = mix(tint, vec3(0.8), (1.0 - smoothstep(0.004, 0.004 + side * 1.4, abs(off))) * step(0.5, fract(k * 16.0)) * step(0.04, k) * step(k, 0.96));
      diffuseColor.rgb = tint * mix(1.0, 0.62, uNight);
      float lie = h / uStep;
      diffuseColor.rgb *= 1.0 - 0.22 * along(fract(lie - 0.5) - 0.5, 1.1) * smoothstep(0.02, 0.12, steep);`,
    after: `
      float over = smoothstep(uLevel - 0.03, uLevel + 0.05, gather(at.xz + vec2(0.9, -0.75) * max(uLift - at.y, 0.0))) * uShade;
      outgoingLight *= 1.0 - 0.42 * over;
      float far = smoothstep(uVis * 0.82, uVis * 1.5, length(at.xz));
      outgoingLight = mix(outgoingLight, uAir, far * 0.34);
      // Where a level of the air meets the hills: cloud bases thin, the moving ring stronger.
      for (int i = 0; i < 3; i++) outgoingLight = mix(outgoingLight, vec3(uNight > 0.5 ? 0.75 : 0.98), 0.75 * along(at.y - uBases[i], 1.6));
      outgoingLight = mix(outgoingLight, uNight > 0.5 ? vec3(0.95) : vec3(1.0), along(at.y - uScan, 2.2) * step(${(BASE + 0.16).toFixed(2)}, uScan));`,
  });
  const top = new Mesh(landGeo, land);
  top.castShadow = top.receiveShadow = true;
  // Its cut edge: soil over the beds of the old lake the valley floor is.
  const wall: number[] = [], face: number[] = [];
  for (let j = 0; j <= spokes; j += 1) {
    const a = (j / spokes) * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R, y = yLand(x, z);
    wall.push(x, y, z, y, x, 0, z, y);
    if (j) { const i = j * 2; face.push(i - 2, i, i - 1, i, i + 1, i - 1); }
  }
  const edgeGeo = new BufferGeometry();
  edgeGeo.setAttribute("position", new Float32BufferAttribute(wall.flatMap((_, i) => (i % 4 === 0 ? wall.slice(i, i + 3) : [])), 3));
  edgeGeo.setAttribute("color", new Float32BufferAttribute(wall.flatMap((v, i) => (i % 4 === 3 ? [v, v, v] : [])), 3));
  edgeGeo.setIndex(face);
  edgeGeo.computeVertexNormals();
  const cut = matter(ctx, { rough: 0.9, env: 0.8 }, {
    paint: `float deep = vColor.r - at.y, turn = atan(at.z, at.x); vec2 w = grainAt(vec2(turn * 1.3, at.y * 0.12)), s = vec2(0.0, grainAt(vec2(turn * 0.06, (at.y + w.r * 0.22 + sin(turn * 3.0) * 0.05) * 0.34)).r * 0.75 + grainAt(vec2(turn * 0.35, (at.y + w.r * 0.16) * 1.15)).g * 0.25);
      vec3 bed = mix(vec3(0.44, 0.38, 0.30), vec3(0.66, 0.60, 0.50), smoothstep(0.38, 0.6, s.g)); bed = mix(bed, vec3(0.30, 0.28, 0.26), smoothstep(0.585, 0.6, s.g) * 0.55);
      diffuseColor.rgb = mix(vec3(0.16, 0.12, 0.075), bed, smoothstep(0.05, 0.11, deep + (w.g - 0.5) * 0.05)) * ${dark ? "0.5" : "1.0"}; push = vec3(0.0, (s.g - 0.5) * 0.7, 0.0);`,
  });
  cut.vertexColors = true;
  const edge = new Mesh(edgeGeo, cut);
  edge.receiveShadow = true;
  group.add(top, edge);

  // ---- The table and the dial round it -----------------------------------------------------
  const metals = stock(ctx), parts = new Parts();
  const hour24 = (h: number) => (h / 24) * Math.PI * 2;
  const rim = new Mesh(new RingGeometry(R + 0.3, DIAL + 0.75, 128).rotateX(-Math.PI / 2).translate(0, 0.07, 0), matter(ctx, { color: dark ? "#5c6879" : "#cfcdc6", rough: 0.36, metal: 0.75 }, {
    uniforms: { uInk: { value: p.ink } }, head: "uniform vec3 uInk;",
    paint: `float r = length(at.xz), t = atan(at.x, -at.z) / 6.2831853 * 24.0, w = fwidth(t) > 1.0 ? 0.01 : fwidth(t), big = step(abs(mod(t + 3.0, 6.0) - 3.0), 0.25);
      roughnessFactor += (grainAt(vec2(r * 3.0, t * 0.02)).g - 0.5) * 0.2;
      float tick = 1.0 - smoothstep(0.012 + big * 0.012, 0.012 + big * 0.012 + w * 1.5, abs(fract(t - 0.5) - 0.5)); tick *= step(${(DIAL + 0.38).toFixed(2)} - big * 0.22, r) * step(r, ${(DIAL + 0.62).toFixed(2)});
      diffuseColor.rgb = mix(diffuseColor.rgb, uInk * ${dark ? "1.0" : "0.4"}, tick); roughnessFactor = mix(roughnessFactor, 0.9, tick);`,
  }));
  rim.receiveShadow = true;
  parts.add(metals.steel, new CylinderGeometry(DIAL + 0.75, DIAL + 0.8, 0.07, 128, 1, true), 0, 0.035, 0).add(metals.steel, new CylinderGeometry(R + 0.3, R + 0.3, 0.07, 128, 1, true).scale(-1, 1, 1), 0, 0.035, 0);
  group.add(ground(ctx, { color: dark ? "#1c2534" : "#ddd6c8", from: 13, to: 30 }), contact([[0, 0, DIAL + 0.8, DIAL + 0.8, 0.9, 0.9]], p, 0.01, true), contact([[0, 0, R, R, 0.7, 0.9]], p, 0.078, true), rim);

  // The height scale: a surveyor's staff at the edge, black and white by turns.
  const step = topFt > 16000 ? 5000 : topFt > 8000 ? 2000 : 1000, bearing = 62 * RAD, sx = Math.sin(bearing) * (R + 0.02), sz = -Math.cos(bearing) * (R + 0.02);
  const white = matter(ctx, { color: dark ? "#c9d1dc" : "#f6f3ec", rough: 0.45 }), black = matter(ctx, { color: dark ? "#10151e" : "#23262b", rough: 0.5 });
  parts.add(metals.iron, rod(0.26, 0.2), sx, 0.07, sz).add(metals.steel, block(0.1, BASE + H + 0.35, 0.1, 0.02), sx, (BASE + H + 0.35) / 2, sz);
  for (let k = 0; k < (topFt / step) * 2; k += 1) parts.add(k % 2 ? black : white, block(0.26, H / ((topFt / step) * 2), 0.09, 0.012), sx, BASE + (k + 0.5) * (H / ((topFt / step) * 2)), sz, [0, -bearing, 0]);
  for (let ft = step; ft <= topFt; ft += step) ctx.label({ text: `${ft.toLocaleString("en-GB")} ft`, kind: "mute", minor: true, at: () => { const b = ctx.bearing() * RAD; return here.set(sx - Math.cos(b) * 1.05, yFt(ft) - 0.22, sz - Math.sin(b) * 1.05); } });

  // ---- Cloud -------------------------------------------------------------------------------
  const N = 64, high = new Uint8Array(N * N), span = BASE + H + 1;
  if (layers.length) for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) high[j * N + i] = Math.min(255, (yLand(((i + 0.5) / N * 2 - 1) * R, ((j + 0.5) / N * 2 - 1) * R) / span) * 255);
  const heights = Object.assign(new DataTexture(high, N, N, RedFormat), { magFilter: LinearFilter, minFilter: LinearFilter, unpackAlignment: 1, needsUpdate: true });
  const textures: Texture[] = [heights];
  const uGather = { value: 0 };
  layers.slice(0, 3).forEach((layer, i) => {
    const y = yFt(layer.baseFt), thick = layer.convective ? 1.9 : 0.5 + 0.35 * (1 - coverFraction(layer.cover));
    const cloud = new Mesh(new CylinderGeometry(R, R, thick, 72), new ShaderMaterial({
      transparent: true, depthWrite: false, side: FrontSide,
      uniforms: {
        uTime, uDrift: { value: drift }, uGrain: { value: grain() }, uLobes: { value: lobes() }, uLand: { value: heights }, uLevel: { value: shareOf(layer) }, uY: { value: y }, uThick: { value: thick }, uShift: { value: i * 0.31 }, uGather,
        uLit: { value: p.cloudLit }, uDim: { value: new Color(dark ? "#2a3548" : "#8f969f") }, uSun: { value: ctx.sun.position.clone().normalize() },
      },
      vertexShader: "varying vec3 at; void main() { at = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0); }",
      fragmentShader: `precision highp sampler3D; uniform sampler2D uGrain, uLand; uniform sampler3D uLobes; uniform float uLevel, uY, uThick, uShift, uGather; uniform vec3 uLit, uDim, uSun; varying vec3 at; ${GATHER}
        float dens(vec3 q, bool fine) {
          float up = (q.y - uY) / uThick, r = length(q.xz) / ${R.toFixed(1)};
          if (up < 0.0 || up > 1.0 || r > 1.0) return 0.0;
          float c = gather(q.xz + uShift * 20.0) - uLevel - (1.0 - uGather) * 0.12;
          if (c < -0.05) return 0.0;
          vec3 s = vec3(q.x - uDrift.x * uTime * 0.05, q.y * 1.3, q.z - uDrift.y * uTime * 0.05);
          float lump = texture(uLobes, s * 0.42).r; if (fine) lump = mix(lump, texture(uLobes, s * 1.27).r, 0.4);
          float body = smoothstep(-0.02, 0.13, c);
          return clamp((lump + body * 0.62 - 0.52 - 0.55 * up * up) * 5.0, 0.0, 1.0) * body * smoothstep(0.0, 0.09, up) * (1.0 - smoothstep(0.8, 0.96, r + (lump - 0.5) * 0.22));
        }
        void main() {
          vec3 d = normalize(at - cameraPosition);
          // Through to where the ray leaves the drum.
          float a = dot(d.xz, d.xz), b = dot(at.xz, d.xz), c = dot(at.xz, at.xz) - ${(R * R).toFixed(1)};
          float out_ = (-b + sqrt(max(b * b - a * c, 0.0))) / max(a, 1e-5), lid = d.y > 0.0 ? (uY + uThick - at.y) / d.y : (uY - at.y) / min(d.y, -1e-4);
          float len = min(min(out_, lid), 9.0);
          if (len <= 0.0) discard;
          const int STEPS = ${small ? 18 : 30};
          float dt = len / float(STEPS), t = dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), clear = 1.0; float light = 0.0;
          for (int i = 0; i < STEPS; i++) {
            vec3 q = at + d * t; t += dt;
            if (q.y < texture2D(uLand, q.xz / ${(R * 2).toFixed(1)} + 0.5).r * ${span.toFixed(2)}) break;
            float m = dens(q, true); if (m <= 0.01) continue;
            float shade = dens(q + uSun * 0.16, false) + dens(q + uSun * 0.4, false), part = 1.0 - exp(-m * dt * 13.0);
            light += clear * part * (exp(-shade * 0.9) * 0.82 + 0.18 * (q.y - uY) / uThick); clear *= 1.0 - part;
            if (clear < 0.03) break;
          }
          float alpha = 1.0 - clear; if (alpha < 0.01) discard;
          gl_FragColor = vec4(mix(uDim, uLit, clamp(light / alpha, 0.0, 1.0)), alpha);
          #include <colorspace_fragment>
        }`,
    }));
    cloud.position.y = y + thick / 2;
    cloud.renderOrder = 4 + i;
    group.add(cloud, polyline(circle(R, y, 160), p.ink, { width: 1.3, opacity: 0.6 }));
    ctx.label({
      text: cloudName(layer.cover), sub: `base ${layer.baseFt.toLocaleString("en-GB")} ft`, at: () => { const a = (ctx.bearing() + 97) * RAD; return here.set(Math.sin(a) * R, y, -Math.cos(a) * R); },
      inspect: { id: `layer-${i}`, title: cloudName(layer.cover), body: `Base ${layer.baseFt.toLocaleString("en-GB")} ft above the airport, from the METAR. The report gives each layer's base, not its top. Hills are drawn to the same height scale, so the pale line on them is where this cloud would touch.`, zoom: 0.78, elev: 11 },
    });
  });
  if (data && !layers.length) ctx.label({ text: skyLines(data.sky)[0], kind: "mute", at: new Vector3(0, BASE + H * 0.6, 0) });

  if (lclFt !== null && spread !== null) {
    const y = yFt(lclFt);
    group.add(polyline(circle(R, y, 160), p.ink, { width: 1.3, dash: [0.3, 0.24], opacity: 0.7 }));
    ctx.label({
      text: "Condensation level", sub: `about ${lclFt.toLocaleString("en-GB")} ft, estimated`, at: () => { const a = (ctx.bearing() + 160) * RAD; return here.set(Math.sin(a) * R, y, -Math.cos(a) * R); },
      inspect: { id: "lcl", title: "Estimated condensation level", body: `Temperature and dew point are ${spread.toFixed(0)} °C apart. Air lifted off the runway would cool enough to form cloud near ${lclFt.toLocaleString("en-GB")} ft. This is worked out from the report, not measured.`, zoom: 0.82, elev: 9 },
    });
  }

  // ---- At the airport ----------------------------------------------------------------------
  const mast = BASE + 1.7, vane = new Group();
  parts.add(metals.steel, rod(0.035, 1.7, 14), 0, BASE, 0);
  if (data && data.windKmh !== null) {
    const arrow = new Parts(), thick = metals.obs;
    arrow.add(thick, rod(0.035, 1.5, 12), 0, 0, 0.75, [-Math.PI / 2, 0, 0]).add(thick, new ConeGeometry(0.12, 0.38, 24), 0, 0, -0.9, [-Math.PI / 2, 0, 0]).add(thick, block(0.035, 0.34, 0.5, 0.015), 0, 0.02, 0.56).add(metals.steel, rod(0.075, 0.16), 0, -0.08, 0).into(vane);
    vane.position.y = mast;
    group.add(vane);
    ctx.label({ text: "Surface wind", sub: windLine(data), kind: "obs", at: new Vector3(0, mast + 0.3, 0), inspect: { id: "wind", title: `Surface wind: ${windLine(data).toLowerCase()}`, body: data.windVariable || data.windFromDeg === null ? "The report gives no single direction, so the vane swings without settling." : "Measured near the runway. The vane points to where the wind comes from; the streaks show where it goes. Wind higher up is not in this report.", zoom: 0.66, elev: 18 } });
  }
  const clocks = [uTime];
  if (windy && data) {
    const wind = windField({ towardDeg: toward, speed: 0.4 + data.windKmh! * 0.07, count: small ? 34 : 56, radius: R * 0.92, yMin: BASE + 0.15, yMax: BASE + 1.1, length: 1.7, width: 1.5, wobble: 0.04, seed: 4, res: ctx.resolution, color: p.obs, opacity: dark ? 0.75 : 0.7 });
    clocks.push(wind.uniforms.uTime as { value: number });
    group.add(wind.mesh);
  }
  if (visKm !== null && visKm < 13.5) {
    const ring: number[] = [], r = visKm * KM;
    for (let i = 0; i < 180; i += 1) for (const k of [i, i + 1]) { const a = (k / 90) * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r; ring.push(x, yLand(x, z) + 0.03, z); }
    group.add(segments(ring, p.obs, { width: 1.8, opacity: 0.95 }));
    ctx.label({ text: `Visibility ${visibilityLine(data!)}`, kind: "obs", minor: true, at: () => { const a = (ctx.bearing() + 34) * RAD, x = Math.sin(a) * r, z = -Math.cos(a) * r; return here.set(x, yLand(x, z), z); } });
  }

  // ---- Hour dial: the model's next hours stand on the rim, north = midnight NPT, clockwise ----
  const pts = data?.forecast?.points ?? [];
  // The reading's label stands on its bar, or at the runway when there is none.
  const reading = new Vector3(ends[1].x, BASE + 0.08, ends[1].y);
  if (data && pts.length) {
    const temps = [...pts.map((q) => q.tempC), ...(data.tempC === null ? [] : [data.tempC])];
    const floor = Math.min(0, Math.floor(Math.min(...temps))), scale = Math.min(0.14, 1.9 / Math.max(1, Math.max(...temps) - floor));
    const angle = (ms: number) => hour24((((ms / 3_600_000 + 5.75) % 24) + 24) % 24);
    const spots: Array<[number, number, number, number, number]> = [];
    const stand = (ms: number, temp: number, width: number, observed: boolean) => {
      const h = Math.max(0.05, (temp - floor) * scale), a = angle(ms), x = Math.sin(a) * DIAL, z = -Math.cos(a) * DIAL;
      parts.add(observed ? metals.obs : metals.fc, block(width, h, width, 0.04), x, 0.07 + h / 2, z, [0, -a, 0]);
      if (observed) reading.set(x, 0.1 + h, z);
      spots.push([x, z, width / 2, width / 2, 0.22]);
    };
    for (const q of pts) stand(q.ms, q.tempC, 0.46, false);
    if (data.tempC !== null && Number.isFinite(data.reportMs)) stand(data.reportMs, data.tempC, 0.56, true);
    group.add(contact(spots, p, 0.085));
    for (const hour of [0, 6, 12, 18]) ctx.label({ text: `${String(hour).padStart(2, "0")}:00`, kind: "mute", minor: true, when: () => Math.cos(hour24(hour) - ctx.bearing() * RAD) > -0.5, at: new Vector3(Math.sin(hour24(hour)) * (DIAL + 1.5), 0.05, -Math.cos(hour24(hour)) * (DIAL + 1.5)) });
    const last = pts[pts.length - 1], peak = pts.reduce((m, q) => (q.tempC > m.tempC ? q : m)), mid = pts[Math.floor(pts.length / 2)];
    ctx.label({
      text: `${data.forecast!.label} next hours`, sub: `up to ${peak.tempC.toFixed(0)} °C`, kind: "fc", at: new Vector3(Math.sin(angle(mid.ms)) * DIAL, 0.12 + (mid.tempC - floor) * scale, -Math.cos(angle(mid.ms)) * DIAL),
      inspect: { id: "forecast", title: `${data.forecast!.label}: next ${pts.length} forecast hours`, body: `${pts[0].tempC.toFixed(1)} °C at ${clock(pts[0].ms)} to ${last.tempC.toFixed(1)} °C at ${clock(last.ms)} NPT. Blue bars are the model, the orange bar is the last airport reading. Bars rise from ${floor} °C.`, zoom: 0.85, elev: 30 },
    });
  }
  ctx.label({
    text: data?.tempC === null || !data ? "No temperature" : `${data.tempC} °C`, sub: data && Number.isFinite(data.reportMs) ? `at ${clock(data.reportMs)} NPT` : "at the runway", kind: "obs", at: reading,
    inspect: { id: "runway", title: "At the runway", body: data ? [`Temperature ${data.tempC === null ? "not reported" : `${data.tempC} °C`}`, `dew point ${data.dewC === null ? "not reported" : `${data.dewC} °C`}`, `pressure ${data.pressureHpa === null ? "not reported" : `${Math.round(data.pressureHpa)} hPa`}`, `visibility ${visibilityLine(data).toLowerCase()}`].join(", ") + "." : "No airport report is available right now.", zoom: 0.7, elev: 26 },
  });
  parts.into(group);

  const scan = polyline(circle(R, 0, 160), p.ink, { width: 1.5, opacity: 0.5 });
  group.add(scan);
  const readout = data ? ctx.label({ text: "0 ft", kind: "mute", at: () => { const b = ctx.bearing() * RAD; return here.set(sx + Math.cos(b) * 1.95, scan.position.y - 0.3, sz + Math.sin(b) * 1.95); } }) : null;
  const settle = windy ? Math.atan2(drift.x, drift.y) : 0, unveil = opening("column", 3.4);

  return {
    group, radius: 9.3, backdrop: "column",
    pose: (s, narrow) => ({ bearing: 196 - s * 34, elev: (narrow ? 24 : 17) + s * 6, dist: (narrow ? 1.22 : 0.98) - s * 0.3, target: new Vector3(0, 2.6 - s * 0.4, 0) }),
    frame(t, dt) {
      for (const c of clocks) c.value = t;
      // The cloud gathers over the valley as the view opens.
      uGather.value = uShade.value = unveil(dt);
      if (!main) uShade.value = 0;
      // Up and back over 26 s, slowing at each end.
      const f = 0.5 - 0.5 * Math.cos((t / 26) * Math.PI * 2);
      scan.position.y = uScan.value = BASE + f * H;
      readout?.set(`${(Math.round((f * topFt) / 100) * 100).toLocaleString("en-GB")} ft`, "above the airport");
      if (data?.windKmh) vane.rotation.y = !windy ? t * 0.5 + Math.sin(t * 0.7) * 1.4 : settle + (Math.sin(t * 1.7) * 0.07 + Math.sin(t * 0.6) * 0.09) * Math.min(1.4, data.windKmh / 12);
    },
    dispose() { for (const map of textures) map.dispose(); },
  };
};
