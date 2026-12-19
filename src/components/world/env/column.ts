/**
 * Detailed Weather: inside the column of air above the runway.
 * Literal: altitude scale, cloud bases, wind direction, the hour dial's temperatures.
 * Estimated and labelled so: the condensation level, from the temperature/dew-point spread.
 * Illustrative: the scan ring, cloud and streak motion.
 */
import { BoxGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, ShaderMaterial, Vector2, Vector3 } from "three";
import { coverFraction } from "../../../metarSky";
import type { ColumnData } from "../worldData";
import { circle, cloudDeck, NOISE, polyline, RAD, segments, solid, windField } from "../kit";
import { plate } from "./plate";
import type { EnvFactory } from "../stage";
import { clock, cloudName, skyLines, visibilityLine, windLine } from "../words";

const H = 11; // world height of the column
const R = 4.2;
const DIAL = 6;

export const column = (data: ColumnData | null): EnvFactory => (ctx) => {
  const p = ctx.palette;
  const group = new Group();
  group.add(plate(p, 11, 1));

  const layers = data?.sky.kind === "layers" ? data.sky.layers : data?.sky.kind === "vertical-visibility" ? [{ cover: "OVC" as const, baseFt: data.sky.ft ?? 100, convective: null }] : [];
  const spread = data && data.tempC !== null && data.dewC !== null ? data.tempC - data.dewC : null;
  // Espy's rule: about 400 ft of lift per °C between temperature and dew point.
  const lclFt = spread !== null && spread >= 0 ? Math.round((spread * 400) / 100) * 100 : null;
  const highest = Math.max(4500, lclFt ?? 0, ...layers.map((l) => l.baseFt));
  const topFt = Math.ceil((highest * 1.15) / 2000) * 2000;
  const yFt = (ft: number) => (ft / topFt) * H;

  // Altitude scale
  const step = topFt > 16000 ? 5000 : topFt > 8000 ? 2000 : 1000;
  for (let ft = step; ft <= topFt; ft += step) {
    group.add(polyline(circle(R, yFt(ft)), p.contour, { width: 1, opacity: 0.45 }));
    ctx.label({ text: `${ft.toLocaleString("en-GB")} ft`, kind: "mute", minor: true, at: () => { const a = (ctx.bearing() - 98) * RAD; return new Vector3(Math.sin(a) * (R + 0.5), yFt(ft), -Math.cos(a) * (R + 0.5)); } });
  }

  // The air itself: thicker near the ground when visibility is short.
  const visKm = data?.visibilityM ? data.visibilityM / 1000 : 10;
  const air = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { uColor: { value: p.metal }, uTime: { value: 0 }, uHaze: { value: Math.min(0.5, 0.1 + 0.9 / (visKm + 1)) }, uScan: { value: 0 }, uObs: { value: p.obs } },
    vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
    fragmentShader: `uniform vec3 uColor, uObs; uniform float uTime, uHaze, uScan; varying vec2 vUv; varying vec3 vN, vV; ${NOISE}
      void main() {
        float rim = pow(1.0 - abs(dot(vN, vV)), 2.2);
        float n = fbm(vec2(vUv.x * 9.0 + uTime * 0.03, vUv.y * 5.0 - uTime * 0.05));
        float scan = exp(-pow((vUv.y - uScan) * 42.0, 2.0));
        float a = rim * 0.34 + uHaze * n * pow(1.0 - vUv.y, 2.5);
        gl_FragColor = vec4(mix(uColor, uObs, scan * 0.7), a * smoothstep(1.0, 0.75, vUv.y) + scan * 0.16);
        #include <colorspace_fragment>
      }`,
  });
  const shell = new Mesh(new CylinderGeometry(R, R, H, 96, 1, true), air);
  shell.position.y = H / 2;
  shell.renderOrder = 3;
  group.add(shell);

  // Runway 02/20 at its true heading.
  const runway = new Group();
  const tarmac = new Mesh(new BoxGeometry(0.9, 0.12, 6.4), solid(p.dark ? p.body : p.metal));
  tarmac.position.y = 0.06;
  tarmac.receiveShadow = true;
  const dashes: number[] = [];
  for (let z = -2.7; z < 2.7; z += 0.6) dashes.push(0, 0.14, z, 0, 0.14, z + 0.32);
  runway.add(tarmac, segments(dashes, p.bg, { width: 2 }));
  runway.rotation.y = -20 * RAD;
  group.add(runway);

  const clocks = [air.uniforms.uTime as { value: number }];
  const windy = data !== null && data.windKmh !== null && data.windKmh > 0 && !data.windVariable && data.windFromDeg !== null;
  const toward = windy ? data.windFromDeg! + 180 : 100;
  const drift = new Vector2(Math.sin(toward * RAD), -Math.cos(toward * RAD));

  layers.forEach((layer, i) => {
    const y = yFt(layer.baseFt);
    const deck = cloudDeck({ y, radius: R * 0.98, cover: coverFraction(layer.cover) * 0.85, seed: layer.baseFt + i * 31, puff: 1.35, thickness: 0.4, drift, speed: windy ? 0.1 + data.windKmh! * 0.006 : 0.05, scale: ctx.pointScale, palette: p });
    clocks.push(deck.uniforms.uTime as { value: number });
    group.add(deck.points, polyline(circle(R, y), p.ink, { width: 1.6, opacity: 0.8 }));
    ctx.label({
      text: cloudName(layer.cover), sub: `base ${layer.baseFt.toLocaleString("en-GB")} ft`, at: () => { const a = (ctx.bearing() + 94) * RAD; return new Vector3(Math.sin(a) * (R + 0.9), y, -Math.cos(a) * (R + 0.9)); },
      inspect: { id: `layer-${i}`, title: cloudName(layer.cover), body: `Base ${layer.baseFt.toLocaleString("en-GB")} ft above the airport, from the METAR. The report gives each layer's base, not its top.`, zoom: 0.5, elev: 4 },
    });
  });
  if (data && !layers.length) ctx.label({ text: skyLines(data.sky)[0], kind: "mute", at: new Vector3(0, H * 0.78, 0) });

  if (lclFt !== null && spread !== null) {
    const y = yFt(lclFt);
    group.add(polyline(circle(R, y), p.ink, { width: 1.4, dash: [0.28, 0.22], opacity: 0.75 }));
    ctx.label({
      text: "Condensation level", sub: `about ${lclFt.toLocaleString("en-GB")} ft, estimated`, at: () => { const a = (ctx.bearing() - 70) * RAD; return new Vector3(Math.sin(a) * (R + 1), y, -Math.cos(a) * (R + 1)); },
      inspect: { id: "lcl", title: "Estimated condensation level", body: `Temperature and dew point are ${spread.toFixed(0)} °C apart. Air lifted off the runway would cool enough to form cloud near ${lclFt.toLocaleString("en-GB")} ft. This is worked out from the report, not measured.`, zoom: 0.55, elev: 5 },
    });
  }

  // Mast with a vane that points into the reported wind.
  const mast = new Mesh(new CylinderGeometry(0.035, 0.05, 2.2, 12), solid(p.metal, { metal: 0.6, rough: 0.35 }));
  mast.position.set(1.6, 1.1, 0.6);
  mast.castShadow = true;
  group.add(mast);
  const vane = new Group();
  if (data && data.windKmh !== null) {
    const rod = new Mesh(new BoxGeometry(0.05, 0.05, 1.5), solid(p.obs));
    const tip = new Mesh(new ConeGeometry(0.13, 0.34, 16), solid(p.obs));
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.85;
    const fin = new Mesh(new BoxGeometry(0.03, 0.36, 0.42), solid(p.obs));
    fin.position.z = 0.62;
    for (const m of [rod, tip, fin]) { m.castShadow = true; vane.add(m); }
    vane.position.set(1.6, 2.25, 0.6);
    group.add(vane);
    ctx.label({ text: "Surface wind", sub: windLine(data), kind: "obs", at: new Vector3(1.6, 2.6, 0.6), inspect: { id: "wind", title: `Surface wind: ${windLine(data).toLowerCase()}`, body: data.windVariable || data.windFromDeg === null ? "The report gives no single direction, so the vane swings without settling." : "Measured near the runway. The vane points to where the wind comes from; the streaks show where it goes. Wind higher up is not in this report.", zoom: 0.38, elev: 12 } });
  }
  if (windy && data) {
    const wind = windField({ towardDeg: toward, speed: 0.4 + data.windKmh! * 0.07, count: 70, radius: 8, yMin: 0.3, yMax: 2.4, length: 1.5, width: 1.6, wobble: 0.05, seed: 4, res: ctx.resolution, color: p.obs, opacity: p.dark ? 0.8 : 0.65 });
    clocks.push(wind.uniforms.uTime as { value: number });
    group.add(wind.mesh);
  }
  ctx.label({
    text: data?.tempC === null || !data ? "No temperature" : `${data.tempC} °C`, sub: data && Number.isFinite(data.reportMs) ? `at ${clock(data.reportMs)} NPT` : "at the runway", kind: "obs", at: new Vector3(-1.1, 0.3, 1),
    inspect: { id: "runway", title: "At the runway", body: data ? [`Temperature ${data.tempC === null ? "not reported" : `${data.tempC} °C`}`, `dew point ${data.dewC === null ? "not reported" : `${data.dewC} °C`}`, `pressure ${data.pressureHpa === null ? "not reported" : `${Math.round(data.pressureHpa)} hPa`}`, `visibility ${visibilityLine(data).toLowerCase()}`].join(", ") + "." : "No airport report is available right now.", zoom: 0.42, elev: 24 },
  });

  // Hour dial: the model's next hours stand around the column, north = midnight NPT, clockwise.
  const bars: Array<{ mesh: Mesh; order: number }> = [];
  const pts = data?.forecast?.points ?? [];
  if (data && pts.length) {
    const temps = [...pts.map((q) => q.tempC), ...(data.tempC === null ? [] : [data.tempC])];
    const floor = Math.floor(Math.min(...temps)) - 2;
    const scale = Math.min(0.26, 2.6 / (Math.max(...temps) - floor));
    const angle = (ms: number) => ((((ms / 3_600_000 + 5.75) % 24) + 24) % 24 / 24) * Math.PI * 2;
    const stand = (ms: number, temp: number, width: number, observed: boolean) => {
      const h = (temp - floor) * scale;
      const bar = new Mesh(new BoxGeometry(width, h, width), solid(observed ? p.obs : p.fc, { rough: 0.45 }));
      bar.position.set(Math.sin(angle(ms)) * DIAL, h / 2, -Math.cos(angle(ms)) * DIAL);
      bar.rotation.y = -angle(ms);
      bar.castShadow = true;
      group.add(bar);
      return bar;
    };
    pts.forEach((q, i) => bars.push({ mesh: stand(q.ms, q.tempC, 0.34, false), order: i }));
    if (data.tempC !== null && Number.isFinite(data.reportMs)) stand(data.reportMs, data.tempC, 0.44, true);
    group.add(polyline(circle(DIAL, 0.03), p.contour, { width: 1.2, opacity: 0.6 }));
    for (const hour of [0, 6, 12, 18]) ctx.label({ text: `${String(hour).padStart(2, "0")}:00`, kind: "mute", minor: true, at: new Vector3(Math.sin((hour / 24) * Math.PI * 2) * (DIAL + 0.9), 0.05, -Math.cos((hour / 24) * Math.PI * 2) * (DIAL + 0.9)) });
    const last = pts[pts.length - 1];
    const peak = pts.reduce((m, q) => (q.tempC > m.tempC ? q : m));
    ctx.label({
      text: `${data.forecast!.label} next hours`, sub: `up to ${peak.tempC.toFixed(0)} °C`, kind: "fc", at: new Vector3(Math.sin(angle(last.ms)) * DIAL, (last.tempC - floor) * scale + 0.1, -Math.cos(angle(last.ms)) * DIAL),
      inspect: { id: "forecast", title: `${data.forecast!.label}: next ${pts.length} forecast hours`, body: `${pts[0].tempC.toFixed(1)} °C at ${clock(pts[0].ms)} to ${last.tempC.toFixed(1)} °C at ${clock(last.ms)} NPT. Blue bars are the model, the orange bar is the last airport reading. Bars rise from ${floor} °C.`, zoom: 0.8, elev: 34 },
    });
  }

  const scan = polyline(circle(R, 0), p.obs, { width: 2.2 });
  group.add(scan);
  const readout = data ? ctx.label({ text: "0 ft", kind: "mute", at: () => { const a = (ctx.bearing() + 180) * RAD; return new Vector3(Math.sin(a) * -R, scan.position.y, Math.cos(a) * R); } }) : null;
  const settle = windy ? Math.atan2(drift.x, drift.y) : 0;

  return {
    group, radius: 7.7, backdrop: "column",
    pose: (s) => ({ bearing: 196 - s * 34, elev: 14 + s * 4, dist: 1 - s * 0.34, target: new Vector3(0, 4.3 - s * 0.6, 0) }),
    frame(t, _dt, hold) {
      for (const c of clocks) c.value = t;
      // Up and back over 26 s, slowing at each end.
      const f = 0.5 - 0.5 * Math.cos((t / 26) * Math.PI * 2);
      scan.position.y = f * H;
      air.uniforms.uScan.value = f;
      readout?.set(`${(Math.round((f * topFt) / 100) * 100).toLocaleString("en-GB")} ft`, "above the airport");
      if (data?.windKmh) {
        const loose = !windy;
        vane.rotation.y = loose ? t * 0.5 + Math.sin(t * 0.7) * 1.4 : settle + (Math.sin(t * 1.7) * 0.07 + Math.sin(t * 0.6) * 0.09) * Math.min(1.4, data.windKmh / 12);
      }
      const at = t === 0 ? -9 : (t * 1.6) % (bars.length + 6);
      for (const b of bars) (b.mesh.material as ReturnType<typeof solid>).emissiveIntensity = 0.55 * Math.exp(-Math.pow(b.order - at, 2) * 0.6) * (1 - hold * 0.6);
    },
  };
};
