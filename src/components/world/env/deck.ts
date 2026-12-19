/**
 * Live analysis: a deck stretched between the measured line and the modelled line.
 * Every slat joins one airport report to the model's value for that moment, so a level slat is
 * agreement and its tilt is the error. Past "now" only the model's side exists.
 */
import { BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { LiveData } from "../worldData";
import { polyline, segments, solid } from "../kit";
import { JOIN_MS, valueAt, type Reading as P } from "../../../worldMath";
import { plate } from "./plate";
import type { EnvFactory } from "../stage";
import { clock } from "../words";

const HOUR = 3_600_000;
const L = 9; // half length of the time axis
const W = 1.9; // half the gap between the two lines


export const deck = (data: LiveData | null): EnvFactory => (ctx) => {
  const p = ctx.palette;
  const group = new Group();
  group.add(plate(p, 14, 1.5, false));
  const all = data ? [...data.observed, ...data.forecast] : [];
  const still = { group, radius: 8, backdrop: "deck", pose: (s: number, narrow: boolean) => ({ bearing: (narrow ? 124 : 152) + s * 50, elev: (narrow ? 30 : 24) + s * 6, dist: 0.95 - s * 0.2, target: new Vector3(0, narrow ? 1.4 : 2.2, 0) }), frame() {} };
  if (!data || !all.length) {
    ctx.label({ text: "No readings to compare yet", kind: "mute", at: new Vector3(0, 1, 0) });
    return still;
  }
  const t0 = Math.min(...all.map((q) => q.ms)), t1 = Math.max(...all.map((q) => q.ms));
  const floor = Math.floor(Math.min(...all.map((q) => q.v))) - 1;
  const scale = 4.6 / Math.max(4, Math.max(...all.map((q) => q.v)) - floor);
  const x = (ms: number) => ((ms - t0) / Math.max(1, t1 - t0)) * 2 * L - L;
  const y = (v: number) => (v - floor) * scale;

  const uTime = { value: 0 };
  const runs = (points: P[]) => points.reduce<P[][]>((out, q) => {
    const run = out[out.length - 1];
    if (run && q.ms - run[run.length - 1].ms <= JOIN_MS) run.push(q); else out.push([q]);
    return out;
  }, []);

  // Curtain from each line to the floor: a wash that travels forward in time.
  const curtain = (run: P[], z: number, color: Color) => {
    const pos: number[] = [], idx: number[] = [];
    run.forEach((q, i) => { pos.push(x(q.ms), y(q.v), z, x(q.ms), 0, z); if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a, a - 1, a + 1); } });
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const m = new Mesh(geo, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uColor: { value: color }, uTime, uNow: { value: x(data.nowMs) } },
      vertexShader: "varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 uColor; uniform float uTime, uNow; varying vec3 vP; void main() {
        float wave = exp(-pow(fract((vP.x + 9.0) / 18.0 - uTime * 0.07) * 6.0, 2.0));
        float a = (0.05 + 0.2 * smoothstep(0.0, 5.0, vP.y) + wave * 0.16) * (vP.x > uNow ? 0.6 : 1.0);
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
    }));
    m.renderOrder = 3;
    group.add(m);
  };
  for (const [points, z, color] of [[data.observed, W, p.obs], [data.forecast, -W, p.fc]] as const) {
    for (const run of runs(points)) {
      if (run.length < 2) continue;
      group.add(polyline(run.map((q) => new Vector3(x(q.ms), y(q.v), z)), color, { width: 3.5 }));
      curtain(run, z, color);
    }
  }

  // Slats
  const pairs = data.observed.map((q) => ({ ...q, fc: valueAt(data.forecast, q.ms) })).filter((q): q is P & { fc: number } => q.fc !== null);
  const slatW = Math.min(0.3, (L * 2 * 0.55 * (0.5 * HOUR)) / Math.max(1, t1 - t0));
  const slats = pairs.map((q) => {
    const a = new Vector3(x(q.ms), y(q.v), W), b = new Vector3(x(q.ms), y(q.fc), -W);
    const slat = new Mesh(new BoxGeometry(slatW, 0.05, a.distanceTo(b)), solid(p.dark ? p.metal : p.body, { rough: 0.5 }));
    slat.position.copy(a).add(b).multiplyScalar(0.5);
    slat.lookAt(b.x, b.y, b.z);
    slat.castShadow = true;
    group.add(slat);
    return { slat, x: a.x };
  });

  // Now
  const nx = x(data.nowMs);
  if (nx > -L && nx < L) {
    group.add(polyline([new Vector3(nx, 0, W + 0.6), new Vector3(nx, 5.6, W + 0.6), new Vector3(nx, 5.6, -W - 0.6), new Vector3(nx, 0, -W - 0.6), new Vector3(nx, 0, W + 0.6)], p.ink, { width: 1.4, opacity: 0.55 }));
    ctx.label({ text: "Now", sub: "model only beyond", kind: "mute", at: new Vector3(nx, 5.7, 0) });
  }
  const ticks: number[] = [];
  for (let h = Math.ceil((t0 / HOUR + 5.75) / 6) * 6; (h - 5.75) * HOUR <= t1; h += 6) {
    const tx = x((h - 5.75) * HOUR);
    ticks.push(tx, 0.03, W + 0.2, tx, 0.03, W + 0.7);
    ctx.label({ text: clock((h - 5.75) * HOUR), kind: "mute", minor: true, at: new Vector3(tx, -0.1, W + 1.3) });
  }
  if (ticks.length) group.add(segments(ticks, p.ink, { width: 1.5, opacity: 0.6 }));

  const name = (title: string, points: P[], z: number, kind: "obs" | "fc", body: string) => {
    if (!points.length) return;
    const q = points[Math.floor(points.length * (kind === "obs" ? 0.16 : 0.9))];
    ctx.label({ text: title, kind, at: new Vector3(x(q.ms), y(q.v) + 0.15, z), inspect: { id: kind, title, body, zoom: 0.7, elev: 18 } });
  };
  name("Measured", data.observed, W, "obs", `${data.observed.length} airport reports, the latest ${data.observed.at(-1)?.v} °C. Where no report arrived the line is left open.`);
  name("Modelled", data.forecast, -W, "fc", "Open-Meteo's hourly temperature for the same place. It carries on past now because it is a forecast.");
  const worst = pairs.length ? pairs.reduce((m, q) => (Math.abs(q.fc - q.v) > Math.abs(m.fc - m.v) ? q : m)) : null;
  if (worst) {
    const d = worst.fc - worst.v;
    ctx.label({
      text: `Widest gap ${Math.abs(d).toFixed(1)} °C`, sub: clock(worst.ms), at: new Vector3(x(worst.ms), (y(worst.v) + y(worst.fc)) / 2 + 0.2, 0),
      inspect: { id: "widest", title: `Model ${Math.abs(d).toFixed(1)} °C too ${d > 0 ? "warm" : "cool"}`, body: `At ${clock(worst.ms)} NPT the airport measured ${worst.v} °C and the model had ${worst.fc.toFixed(1)} °C, read between its two nearest hours.`, zoom: 0.4, elev: 10, bearing: 100 },
    });
  }

  // Two beads walk the lines in step; their label reads out both sides.
  const bead = (color: Color) => { const m = new Mesh(new SphereGeometry(0.15, 24, 16), solid(color, { glow: 0.5 })); group.add(m); return m; };
  const obsBead = bead(p.obs), fcBead = bead(p.fc);
  const mid = new Vector3();
  const readout = ctx.label({ text: " ", lead: true, at: () => mid });
  let walked = 0;
  return {
    ...still,
    frame(t, dt, hold) {
      uTime.value = t;
      walked += dt * (1 - hold);
      const ms = t0 + ((walked / 34) % 1) * (t1 - t0);
      const o = valueAt(data.observed, ms), f = valueAt(data.forecast, ms);
      obsBead.visible = o !== null;
      fcBead.visible = f !== null;
      if (o !== null) obsBead.position.set(x(ms), y(o), W);
      if (f !== null) fcBead.position.set(x(ms), y(f), -W);
      mid.set(x(ms), Math.max(o === null ? 0 : y(o), f === null ? 0 : y(f)) + 0.45, 0);
      readout.set(o !== null && f !== null ? `${Math.abs(f - o).toFixed(1)} °C apart` : f !== null ? `Model ${f.toFixed(1)} °C` : "No data", clock(Math.round(ms / 900_000) * 900_000));
      for (const s of slats) (s.slat.material as ReturnType<typeof solid>).emissiveIntensity = 0.25 * Math.exp(-Math.pow((s.x - x(ms)) * 1.4, 2));
    },
  };
};
