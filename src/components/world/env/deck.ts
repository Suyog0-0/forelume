/**
 * Live Comparison: a bench by a window. The measured and the modelled temperature stand on it as two glass profiles, one behind the other,
 * and the only solid thing between them is their difference: one steel blade for each airport report, from the one value to the other.
 * The same blades lie on the bench in front, measured out from one line, so that they can be compared with each other.
 * Past "now" only the model's profile goes on. One degree is the same length everywhere.
 */
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, SphereGeometry, Vector3, type MeshStandardMaterial } from "three";
import type { LiveData } from "../worldData";
import { polyline } from "../kit";
import { JOIN_MS, valueAt, type Reading as P } from "../../../worldMath";
import { niceTicks } from "../../../chartScale";
import { block, closeIn, contact, ground, lightUp, matter, opening, Parts, rod, stock, wall, WINDOW, windowAt } from "./matter";
import type { EnvFactory } from "../stage";
import { clock } from "../words";

const HOUR = 3_600_000;
const L = 7.6; // half length of the time axis
const TOP = 0.55; // the bench's working face
const Z = 0.34; // either profile's distance from the blades
const THICK = 0.1;
const FROM: [number, number, number] = [-12, 15, 11];

export const deck = (data: LiveData | null): EnvFactory => (ctx) => {
  const p = ctx.palette, dark = p.dark;
  const group = new Group();
  lightUp(ctx, FROM, dark ? 2.7 : 2.4, dark ? 0.7 : 0.7);
  const uFrom = { value: new Vector3(...FROM).normalize() };
  const onBench = windowAt(uFrom.value, [3, 0, 5], dark ? 0.6 : 0.96, dark ? 1.35 : 1.1);
  // In the evening a lamp stands by the bench, and its light on the wall is what the glass is seen against.
  const onWall = dark ? "outgoingLight *= 0.75 + 1.5 * exp(-dot((at.xy - vec2(4.0, 3.5)) * vec2(0.1, 0.16), (at.xy - vec2(4.0, 3.5)) * vec2(0.1, 0.16)));" : windowAt(uFrom.value, [5.5, 6.5, -7], 0.97, 1.07);
  group.add(
    ground(ctx, { color: dark ? "#1a2230" : "#f1ebdf", from: 16, to: 34, rough: 0.55, head: WINDOW, after: onBench, uniforms: { uFrom } }),
    wall(ctx, { color: dark ? "#19202d" : "#fffdf8", width: 84, height: 24, z: -7, head: WINDOW, after: onWall, uniforms: { uFrom } }),
    contact([[0, -7.2, 40, 0.2, 1.2, 0.6]], p, 0.004),
  );
  const pose = (s: number, narrow: boolean) => ({ bearing: (narrow ? 150 : 161) + s * 26, elev: (narrow ? 22 : 17) + s * 16, dist: (narrow ? 1 : closeIn(ctx, 8.4, 5)) - s * 0.18, target: new Vector3(narrow ? 0 : 0.1, narrow ? 1.8 : 2.35, 1) });
  const still = { group, radius: 8.4, backdrop: "deck", pose, frame() {} };

  // ---- The bench ---------------------------------------------------------------------------
  const metals = stock(ctx), parts = new Parts();
  const slab = new Mesh(block(L * 2 + 1.5, TOP, 6.6, 0.07), matter(ctx, { color: dark ? "#333d4c" : "#d9d2c3", rough: 0.4 }, {
    head: WINDOW, uniforms: { uFrom },
    paint: "vec2 a = grainAt(at.xz * 0.11 + at.y * 0.2), b = grainAt(at.xz * 0.9 + at.y), c = grainAt(at.zx * 2.7 + at.y); float fleck = smoothstep(0.66, 0.8, c.g) - smoothstep(0.3, 0.2, b.g) * 0.8; diffuseColor.rgb *= 0.93 + a.r * 0.14 + fleck * 0.09; roughnessFactor += fleck * 0.1;",
    after: onBench,
  }));
  slab.position.set(0, TOP / 2, 1.3);
  slab.castShadow = slab.receiveShadow = true;
  group.add(slab, contact([[0, 1.3, L + 0.75, 3.3, 0.55]], p, 0.008));

  const all = data ? [...data.observed, ...data.forecast] : [];
  if (!data || !all.length) {
    ctx.label({ text: "No readings to compare yet", kind: "mute", at: new Vector3(0, 1.4, 0) });
    return still;
  }
  const t0 = Math.min(...all.map((q) => q.ms)), t1 = Math.max(...all.map((q) => q.ms));
  const floor = Math.floor(Math.min(...all.map((q) => q.v))) - 1, peak = Math.max(...all.map((q) => q.v));
  const scale = 5 / Math.max(4, peak - floor), BED = TOP + 0.16;
  const x = (ms: number) => ((ms - t0) / Math.max(1, t1 - t0)) * 2 * L - L;
  const y = (v: number) => BED + (v - floor) * scale;
  const nx = x(data.nowMs);

  // ---- Two profiles ------------------------------------------------------------------------
  const runs = (points: P[]) => points.reduce<P[][]>((out, q) => {
    const run = out[out.length - 1];
    if (run && q.ms - run[run.length - 1].ms <= JOIN_MS) run.push(q); else out.push([q]);
    return out;
  }, []);
  const quads = (list: number[], mat: MeshStandardMaterial, order: number) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(list, 3));
    geo.computeVertexNormals();
    const m = new Mesh(geo, mat);
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  for (const [points, z, color, solid, order] of [[data.forecast, -Z, p.fc, metals.fc, 2], [data.observed, Z, p.obs, metals.obs, 4]] as const) {
    const faces: number[] = [], rim: number[] = [];
    for (const run of runs(points)) {
      if (run.length < 2) { const q = run[0]; parts.add(solid, block(0.07, 0.07, THICK), x(q.ms), y(q.v), z); continue; }
      run.forEach((q, i) => {
        if (!i) return;
        const u = x(run[i - 1].ms), v = x(q.ms), h = y(run[i - 1].v), k = y(q.v), f = z + THICK / 2, b = z - THICK / 2;
        faces.push(...quad([u, BED, f], [v, BED, f], [v, k, f], [u, h, f]));
        rim.push(...quad([u, h, f], [v, k, f], [v, k, b], [u, h, b]));
      });
      for (const q of [run[0], run[run.length - 1]]) { const e = x(q.ms), s = q === run[0] ? [z - THICK / 2, z + THICK / 2] : [z + THICK / 2, z - THICK / 2]; rim.push(...quad([e, BED, s[0]], [e, BED, s[1]], [e, y(q.v), s[1]], [e, y(q.v), s[0]])); }
      group.add(polyline(run.map((q) => new Vector3(x(q.ms), y(q.v) + 0.005, z + THICK / 2)), color, { width: 2.4 }));
    }
    if (!faces.length) continue;
    // Smoked glass: it takes the colour from its edge, reflects the window, and beyond now it is hatched, as it has nothing to be held against.
    const glass = matter(ctx, { color, rough: 0.12, opacity: 1, env: dark ? 0.7 : 0.5 }, {
      uniforms: { uNow: { value: nx } }, head: "uniform float uNow;",
      after: `vec3 eye = normalize(cameraPosition - at); float rim = pow(1.0 - abs(dot(normalize(up), eye)), 3.0);
        float hatch = at.x > uNow ? smoothstep(0.32, 0.4, abs(fract((at.x + at.y) * 2.6) - 0.5)) * 0.1 : 0.0, low = smoothstep(${(BED + 4).toFixed(2)}, ${BED.toFixed(2)}, at.y);
        diffuseColor.a = clamp(${dark ? "0.2" : "0.17"} + 0.1 * low + rim * 0.4 + hatch + smoothstep(0.65, 0.95, outgoingLight.g) * 0.2, 0.0, 0.8);`,
    });
    glass.side = 2;
    quads(faces, glass, order);
    const edge = quads(rim, solid, order);
    edge.material.side = 2;
    edge.castShadow = true;
  }
  for (const z of [-Z, Z]) parts.add(metals.steel, block(L * 2 + 0.5, 0.16, 0.2, 0.03), 0, TOP + 0.08, z);
  parts.add(metals.iron, block(L * 2 + 0.5, 0.1, 2 * Z - 0.24, 0.02), 0, TOP + 0.05, 0);

  // ---- The gap, standing and laid out -------------------------------------------------------
  const pairs = data.observed.map((q) => ({ ...q, fc: valueAt(data.forecast, q.ms) })).filter((q): q is P & { fc: number } => q.fc !== null);
  const worst = pairs.length ? pairs.reduce((m, q) => (Math.abs(q.fc - q.v) > Math.abs(m.fc - m.v) ? q : m)) : null;
  const bladeW = Math.max(0.05, Math.min(0.15, (L * 2 * 0.42 * (0.5 * HOUR)) / Math.max(1, t1 - t0)));
  const blade = matter(ctx, { color: dark ? "#d3dbe6" : "#7d838b", rough: 0.32, metal: 0.6 }), mark = matter(ctx, { color: dark ? "#ffffff" : "#0f1114", rough: 0.35, metal: 0.4 });
  const reach = worst ? Math.max(1, Math.abs(worst.fc - worst.v)) : 1, flat = Math.min(scale, 1.55 / reach), LINE = 2.45;
  for (const q of pairs) {
    const a = y(q.v), b = y(q.fc), mat = q === worst ? mark : blade, d = (q.fc - q.v) * flat;
    parts.add(mat, block(bladeW, Math.max(0.03, Math.abs(a - b)), 2 * Z - 0.2, 0.02), x(q.ms), (a + b) / 2, 0);
    parts.add(mat, block(bladeW, 0.05, Math.max(0.035, Math.abs(d)), 0.02), x(q.ms), TOP + 0.025, LINE - d / 2);
  }
  if (pairs.length) {
    const from = x(pairs[0].ms) - 0.25, to = x(pairs[pairs.length - 1].ms) + 0.25, mid = (from + to) / 2, half = (to - from) / 2;
    parts.add(metals.steel, block(to - from, 0.02, 0.035, 0.008), mid, TOP + 0.008, LINE);
    const unit = niceTicks(0, reach, 3).find((v) => v > 0) ?? 1;
    for (const side of [-1, 1]) for (let v = unit; v <= reach * 1.02; v += unit) {
      parts.add(metals.steel, block(half * 2, 0.008, 0.014, 0.003), mid, TOP + 0.003, LINE - side * v * flat);
      ctx.label({ text: `${v} °C ${side > 0 ? "too warm" : "too cool"}`, kind: "mute", minor: true, at: new Vector3(to + 1.15, TOP - 0.16, LINE - side * v * flat) });
    }
  }

  // ---- Scales --------------------------------------------------------------------------------
  const staff = -L - 0.45;
  parts.add(metals.iron, block(0.42, 0.14, 1.1), staff, TOP + 0.07, 0).add(metals.steel, block(0.12, y(peak) - TOP + 0.5, 0.05, 0.015), staff, (TOP + y(peak) + 0.5) / 2, -Z);
  for (let v = floor; v <= peak + 0.5; v += 1) parts.add(metals.rubber, block(v % 5 ? 0.16 : 0.3, 0.022, 0.07, 0.006), staff, y(v), -Z);
  for (const v of niceTicks(floor, peak, 4)) if (v >= floor) ctx.label({ text: `${v} °C`, kind: "mute", minor: true, at: new Vector3(staff - 0.45, y(v) - 0.22, -Z) });
  for (let h = Math.ceil(t0 / HOUR + 5.75); (h - 5.75) * HOUR <= t1; h += 1) {
    const tx = x((h - 5.75) * HOUR), six = h % 6 === 0;
    parts.add(six ? metals.rubber : metals.iron, block(six ? 0.035 : 0.018, 0.012, six ? 0.34 : 0.18, 0.004), tx, TOP + 0.004, 4.45 - (six ? 0.17 : 0.09));
    if (six) ctx.label({ text: clock((h - 5.75) * HOUR), kind: "mute", minor: true, at: new Vector3(tx, -0.12, 4.62) });
  }
  if (nx > -L && nx < L) {
    parts.add(metals.iron, rod(0.16, 0.1), nx, TOP, -0.85).add(metals.iron, rod(0.035, 5.2, 12), nx, TOP, -0.85).add(metals.iron, block(0.04, 0.012, 5, 0.004), nx, TOP + 0.005, 2);
    ctx.label({ text: "Now", sub: "model only beyond", kind: "mute", at: new Vector3(nx, TOP + 5.25, -0.85) });
  }

  const name = (title: string, points: P[], z: number, kind: "obs" | "fc", body: string) => {
    if (!points.length) return;
    const q = points[Math.floor(points.length * (kind === "obs" ? 0.16 : 0.86))];
    ctx.label({ text: title, kind, at: new Vector3(x(q.ms), y(q.v) + 0.04, z), inspect: { id: kind, title, body, zoom: 0.85, elev: 14 } });
  };
  name("Measured", data.observed, Z, "obs", `${data.observed.length} airport reports, the latest ${data.observed.at(-1)?.v} °C. Where no report arrived the profile is left open.`);
  name("Modelled", data.forecast, -Z, "fc", "Open-Meteo's hourly temperature for the same place. It carries on past now because it is a forecast; that part is hatched.");
  if (worst) {
    const d = worst.fc - worst.v;
    ctx.label({
      text: `Widest gap ${Math.abs(d).toFixed(1)} °C`, sub: clock(worst.ms), at: new Vector3(x(worst.ms), y(Math.max(worst.v, worst.fc)) + 0.06, 0),
      inspect: { id: "widest", title: `Model ${Math.abs(d).toFixed(1)} °C too ${d > 0 ? "warm" : "cool"}`, body: `At ${clock(worst.ms)} NPT the airport measured ${worst.v} °C and the model had ${worst.fc.toFixed(1)} °C, read between its two nearest hours.`, zoom: 0.66, elev: 18, bearing: 168 },
    });
  }
  parts.into(group);

  // ---- The reader: it slides along the bench and gives both values where it is -----------------
  const reader = new Group(), frame = new Parts(), tall = y(peak) - TOP + 0.35;
  for (const z of [-0.72, 0.72]) frame.add(metals.steel, block(0.34, 0.14, 0.24), 0, 0.07, z).add(metals.steel, block(0.05, tall, 0.05, 0.015), 0, tall / 2, z);
  frame.add(metals.steel, block(0.05, 0.05, 1.49, 0.015), 0, tall, 0).into(reader);
  reader.position.y = TOP;
  const bead = (mat: MeshStandardMaterial) => { const m = new Mesh(new SphereGeometry(0.13, 28, 18), mat); m.castShadow = true; group.add(m); return m; };
  const obsBead = bead(metals.obs), fcBead = bead(metals.fc);
  group.add(reader);
  const mid = new Vector3();
  const readout = ctx.label({ text: " ", lead: true, at: () => mid });
  const unveil = opening("deck", 3.2);
  let walked = 0;
  return {
    ...still,
    frame(_t, dt, hold) {
      // The reader first runs in from the left end to where the reports stop, then walks the whole bench.
      const k = unveil(dt), latest = data.observed.at(-1)?.ms ?? t1;
      if (k === 1) walked += dt * (1 - hold);
      const start = (latest - t0) / Math.max(1, t1 - t0), ms = t0 + ((k < 1 ? k * start : start + walked / 40) % 1) * (t1 - t0);
      const o = valueAt(data.observed, ms), f = valueAt(data.forecast, ms);
      obsBead.visible = o !== null;
      fcBead.visible = f !== null;
      if (o !== null) obsBead.position.set(x(ms), y(o), Z);
      if (f !== null) fcBead.position.set(x(ms), y(f), -Z);
      reader.position.x = x(ms);
      mid.set(x(ms), TOP + tall + 0.03, 0);
      readout.set(o !== null && f !== null ? `${Math.abs(f - o).toFixed(1)} °C apart` : f !== null ? `Model ${f.toFixed(1)} °C` : "No data", clock(Math.round(ms / 900_000) * 900_000));
    },
  };
};
