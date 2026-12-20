/**
 * Historical Analytics: the archive as hill country. One ridge per Nepal day, midnight to midnight, newest in front; the line of
 * each crest is the stored readings, and the contours on the slopes are their scale. Low light comes along the ridges, so their shape
 * is what shows. Where a report was never stored the ridge is cut through, as at midnight; a day without any leaves open ground.
 * A marker walks the readings in the order they were taken; the page's scrubber moves it by hand.
 * Illustrative: ground cover and the fold of the slopes below a crest.
 */
import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, SphereGeometry, Vector3 } from "three";
import type { HistoryData } from "../worldData";
import { segments } from "../kit";
import { DAY_MS as DAY, JOIN_MS, NPT_MS as NPT, ridgesByDay } from "../../../worldMath";
import { niceTicks } from "../../../chartScale";
import { block, closeIn, contact, ground, lightUp, matter, opening, Parts, rod, stock } from "./matter";
import type { EnvFactory } from "../stage";
import { clock } from "../words";

const W = 7.2;
const HIGH = 2.9;

const dayName = (day: number) => new Date(day * DAY).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export const archive = (data: HistoryData | null): EnvFactory => (ctx) => {
  const p = ctx.palette, dark = p.dark;
  const group = new Group();
  const high = [-13, 8.5, 5] as const;
  lightUp(ctx, [...high], dark ? 2.5 : 3.3, dark ? 0.35 : 0.5);
  const uAir = { value: new Color(dark ? "#111826" : "#f4f0e7") }, uDay = { value: 99 };
  const MIST = `float far = distance(at, cameraPosition) - distance(cameraPosition, vec3(0.0, 1.0, 0.0)) + 1.0, low = exp(-max(at.y, 0.0) * 2.6); float mist = clamp((1.0 - exp(-max(far + 1.0, 0.0) * 0.085)) * 0.8 + low * (0.12 + 0.42 * smoothstep(-5.0, 7.0, far)), 0.0, 0.94);`;
  group.add(ground(ctx, {
    color: dark ? "#2b3325" : "#a9a073", from: 8.5, to: 22, rough: 0.95, head: "uniform vec3 uAir;", uniforms: { uAir },
    paint: `vec2 c = grainAt(at.xz * 1.3), e = grainAt(at.xz * 0.17); diffuseColor.rgb *= 0.8 + 0.5 * e.r * c.g + 0.12 * c.r;`,
    after: `${MIST} outgoingLight = mix(outgoingLight, uAir, max(mist, smoothstep(6.5, 14.0, length(at.xz * vec2(0.85, 1.0)))));`,
  }));
  const base = { group, radius: 8.6, backdrop: "archive" };
  const pose = (s: number, narrow: boolean) => ({ bearing: (narrow ? 152 : 160) + s * 22, elev: (narrow ? 29 : 21) + s * 34, dist: (narrow ? 1.02 : closeIn(ctx, 8.6, 6)) - s * 0.1, target: new Vector3(0.1, (narrow ? 1 : 0.55) - s, 0) });
  const pts = [...(data?.points ?? [])].sort((a, b) => a.ms - b.ms);
  if (!data || !pts.length) {
    ctx.label({ text: "No stored readings to show", kind: "mute", at: new Vector3(0, 1, 0) });
    return { ...base, pose, frame() {} };
  }
  const ridges = ridgesByDay(pts);
  const first = ridges[0].day, last = ridges[ridges.length - 1].day;
  const span = Math.max(1, last - first);
  // Days keep their true spacing, so a missing day is a missing row.
  const depth = Math.min(12, 2.2 * span), gap = depth / span;
  const z = (day: number) => ((day - first) / span) * depth - depth / 2;
  const lo = Math.min(...pts.map((q) => q.v)), hi = Math.max(...pts.map((q) => q.v));
  const floor = data.unit === "kt" ? 0 : Math.floor(lo) - 1;
  const scale = HIGH / Math.max(3, hi - floor), FOOT = 0.18; // a little land under the lowest reading, so that it is still a ridge
  const y = (v: number) => FOOT + (v - floor) * scale;
  const x = (ms: number) => ((((ms + NPT) % DAY) + DAY) % DAY / DAY) * 2 * W - W;

  // ---- The ridges --------------------------------------------------------------------------
  const steps = ridges.length > 40 ? 3 : ridges.length > 14 ? 5 : 10, fine = ridges.length > 14 ? 9 : 0.1, wide = Math.min(1.35, gap * 0.72);
  const pos: number[] = [], idx: number[] = [], cutPos: number[] = [], cutTop: number[] = [], crest: number[] = [], lone: number[] = [];
  /** Gullies between spurs, 0 on a spur: they wander as they go down, and each side of each day has its own. */
  const gully = (px: number, seed: number, a: number) => {
    const bend = px + 0.16 * Math.sin(a * 4 + px * 1.7 + seed), one = Math.abs(Math.sin(bend * 2.3 + seed)), two = Math.abs(Math.sin(bend * 5.1 + seed * 1.7 + a)), three = Math.abs(Math.sin(bend * 11.3 + seed * 2.3 - a * 2));
    return 1 - (one * 0.55 + two * 0.3 + three * 0.15);
  };
  /** One slice across a ridge: steep under the crest, easing to a foot that reaches out on the spurs and draws back in the gullies. */
  const slice = (px: number, py: number, zc: number): number[] => {
    const out: number[] = [];
    for (let k = -steps; k <= steps; k += 1) {
      const u = k / steps, a = Math.abs(u), cut = gully(px, zc * 3.7 + (u > 0 ? 2.1 : 0), a), worn = Math.min(1, a * 2.6);
      out.push(px, py * Math.pow(1 - a, 1.45) * (1 - 0.5 * cut * worn) - 0.03 * a * a, zc + u * wide * (1.12 - 0.42 * cut * worn));
    }
    return out;
  };
  const cap = (s: number[], facing: number) => {
    for (let k = 0; k < steps * 2; k += 1) {
      const a = k * 3, b = a + 3, quad = [[a, 1], [b, 1], [b, 0], [a, 1], [b, 0], [a, 0]];
      for (const [i, top] of facing > 0 ? quad : quad.reverse()) { cutPos.push(s[i], top ? s[i + 1] : 0, s[i + 2]); cutTop.push(s[i + 1], 0, 0); }
    }
  };
  for (const { day, runs } of ridges) {
    const zc = z(day);
    for (const run of runs) {
      if (run.length < 2) { const q = run[0]; lone.push(x(q.ms), 0, zc, x(q.ms), y(q.v), zc); continue; }
      let before: number[] | null = null;
      const put = (px: number, py: number) => {
        const s = slice(px, py, zc), at = pos.length / 3, n = steps * 2 + 1;
        pos.push(...s);
        if (before) for (let k = 0; k < n - 1; k += 1) idx.push(at - n + k, at - n + k + 1, at + k, at + k, at - n + k + 1, at + k + 1);
        else cap(s, -1);
        before = s;
      };
      put(x(run[0].ms), y(run[0].v));
      for (let i = 1; i < run.length; i += 1) {
        const ax = x(run[i - 1].ms), bx = x(run[i].ms), ay = y(run[i - 1].v), by = y(run[i].v), parts = Math.max(1, Math.round((bx - ax) / fine));
        for (let k = 1; k <= parts; k += 1) put(ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts);
        crest.push(ax, ay + 0.012, zc, bx, by + 0.012, zc);
      }
      if (before) cap(before, 1);
    }
  }
  const ticks = niceTicks(floor, hi, 4).filter((v) => v > floor), unit = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  if (idx.length) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const head = "uniform vec3 uAir; uniform float uDay;", uniforms = { uAir, uDay };
    // The day the marker is on stands a little clearer of the mist than the others.
    const after = `${MIST} float today = exp(-pow((at.z - uDay) / ${(wide * 0.8).toFixed(3)}, 2.0)); outgoingLight = mix(outgoingLight * (1.0 + 0.16 * today), uAir, mist * (1.0 - 0.45 * today));`;
    const hills = new Mesh(geo, matter(ctx, { rough: 0.95, env: 0.8 }, {
      head, uniforms, after,
      paint: `float h = (at.y - ${FOOT.toFixed(2)}) / ${HIGH.toFixed(1)}, steep = 1.0 - normalize(up).y; vec2 q = vec2(at.x, at.y * 1.2 - at.z * 0.5), b = grainAt(q * 0.21), c = grainAt(q * 0.9), g = grainAt(q * 2.3), t = grainAt(q * 5.2 + g.r * 0.1);
        push = vec3(c.g - 0.5, 0.0, c.r - 0.5) * 0.55 + vec3(g.g - 0.5, 0.0, 0.0) * 0.6 + vec3(t.g - 0.5, (t.r - 0.5) * 0.6, 0.0) * 1.3 * smoothstep(0.85, 0.35, h);
        vec3 wood = mix(vec3(0.085, 0.14, 0.06), vec3(0.17, 0.225, 0.085), g.g), grass = mix(vec3(0.31, 0.33, 0.13), vec3(0.47, 0.40, 0.19), b.g), dry = mix(vec3(0.52, 0.42, 0.25), vec3(0.64, 0.55, 0.37), g.g);
        vec3 tint = mix(wood, grass, smoothstep(0.1, 0.5, h + (b.r - 0.5) * 0.5)); tint = mix(tint, dry, smoothstep(0.5, 0.95, h + (b.g - 0.5) * 0.4));
        tint *= 1.0 - 0.5 * smoothstep(0.56, 0.36, t.g) * smoothstep(0.95, 0.3, h + (c.g - 0.5) * 0.9);
        tint = mix(tint, vec3(0.36, 0.31, 0.24) * (0.8 + 0.4 * c.g), smoothstep(0.5, 0.72, steep + (c.g - 0.5) * 0.4) * 0.5);
        float lie = (at.y - ${FOOT.toFixed(3)}) / ${(unit * scale).toFixed(4)} + ${(((floor % unit) + unit) % unit / unit).toFixed(4)}, line = 1.0 - smoothstep(0.0, fwidth(lie) * 1.5, abs(fract(lie - 0.5) - 0.5));
        diffuseColor.rgb = tint * ${dark ? "0.62" : "1.0"}; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${dark ? "0.75" : "0.97"}), line * 0.55 * step(0.02, h));`,
    }));
    const sides = new BufferGeometry();
    sides.setAttribute("position", new Float32BufferAttribute(cutPos, 3));
    sides.setAttribute("color", new Float32BufferAttribute(cutTop, 3));
    sides.computeVertexNormals();
    const earth = matter(ctx, { rough: 0.92, env: 0.85 }, {
      head, uniforms, after,
      paint: `float under = vColor.r - at.y; vec2 w = grainAt(at.zy * vec2(0.3, 0.12)), s = grainAt(vec2(at.z * 0.12 + at.x, at.y * 0.42 + w.r * 0.1));
        vec3 bed = mix(vec3(0.43, 0.36, 0.27), vec3(0.64, 0.57, 0.46), smoothstep(0.36, 0.64, s.r * 0.6 + s.g * 0.4));
        diffuseColor.rgb = mix(vec3(0.15, 0.115, 0.07), bed, smoothstep(0.04, 0.1, under + (w.g - 0.5) * 0.05)) * ${dark ? "0.55" : "1.0"}; push = vec3(0.0, (s.g - 0.5) * 0.5, 0.0);`,
    });
    earth.vertexColors = true;
    earth.side = 2;
    const cuts = new Mesh(sides, earth);
    for (const m of [hills, cuts]) { m.castShadow = m.receiveShadow = true; group.add(m); }
    group.add(segments(crest, p.obs, { width: ridges.length > 14 ? 1.5 : 2.4 }));
  }
  if (lone.length) group.add(segments(lone, p.obs, { width: 3 }));
  group.add(contact(ridges.map(({ day, runs }) => { const a = x(runs[0][0].ms), end = runs[runs.length - 1], b = x(end[end.length - 1].ms); return [(a + b) / 2, z(day), Math.max(0.05, (b - a) / 2), wide * 0.6, 0.6, 0.5]; }), p, 0.01));

  // ---- Scales ------------------------------------------------------------------------------
  const metals = stock(ctx), parts = new Parts(), front = depth / 2 + wide + 0.35;
  const pale = matter(ctx, { color: dark ? "#aab4c2" : "#f7f4ec", rough: 0.6 }), ink = matter(ctx, { color: dark ? "#141a24" : "#24272c", rough: 0.5 });
  // The same staff as over the valley: each block is one step of the contours.
  const sx = -W - 0.75, sz = z(last), count = Math.max(1, Math.ceil((hi - floor) / unit * 2));
  parts.add(metals.iron, rod(0.2, 0.1), sx, 0, sz);
  for (let k = 0; k < count; k += 1) parts.add(k % 2 ? ink : pale, block(0.17, (unit * scale) / 2, 0.08, 0.01), sx, y(floor) + ((k + 0.5) * unit * scale) / 2, sz, [0, 0.35, 0]);
  for (const v of ticks) ctx.label({ text: `${v} ${data.unit}`, kind: "mute", minor: true, at: new Vector3(sx - 0.55, y(v) - 0.2, sz) });
  for (let hour = 0; hour <= 24; hour += 1) {
    const hx = (hour / 24) * 2 * W - W, six = hour % 6 === 0;
    parts.add(metals.rubber, block(six ? 0.05 : 0.025, 0.02, six ? 0.4 : 0.2, 0.006), hx, 0.015, front);
    if (six) ctx.label({ text: `${String(hour % 24).padStart(2, "0")}:00`, kind: "mute", minor: hour % 12 !== 0, at: new Vector3(hx, -0.2, front + 0.86) });
  }

  const pick = (q: { ms: number; v: number }, id: string, title: string, why: string) => ctx.label({
    text: `${title} ${q.v.toFixed(data.unit === "kt" ? 0 : 1).replace(".0", "")} ${data.unit}`, sub: `${dayName(Math.floor((q.ms + NPT) / DAY))}, ${clock(q.ms)}`, kind: "obs",
    at: new Vector3(x(q.ms), y(q.v) + 0.05, z(Math.floor((q.ms + NPT) / DAY))),
    inspect: { id, title: `${title}: ${q.v} ${data.unit}`, body: `${data.label} at ${clock(q.ms)} NPT on ${dayName(Math.floor((q.ms + NPT) / DAY))}. ${why}`, zoom: 0.72, elev: 17 },
  });
  pick(pts.reduce((m, q) => (q.v > m.v ? q : m)), "high", "Highest", `The land rises from ${floor} ${data.unit}, so the height of a ridge is the reading, not a share of it.`);
  pick(pts.reduce((m, q) => (q.v < m.v ? q : m)), "low", "Lowest", "Both extremes are for the readings kept in this range only.");
  const missing = last - first + 1 - ridges.length;
  ctx.label({
    text: dayName(last), sub: "newest day", at: new Vector3(W + 0.55, 0.12, z(last)),
    inspect: { id: "days", title: `${ridges.length} ${ridges.length === 1 ? "day" : "days"} with readings`, body: `${pts.length.toLocaleString("en-GB")} stored readings from ${dayName(first)} to ${dayName(last)}. ${missing > 0 ? `${missing} ${missing === 1 ? "day has" : "days have"} none and ${missing === 1 ? "leaves" : "leave"} an empty row. ` : ""}Breaks in a ridge are hours with no stored report.`, zoom: 1.12, elev: 46 },
  });
  if (last !== first) ctx.label({ text: dayName(first), sub: "oldest", kind: "mute", minor: true, at: new Vector3(W + 0.95, 0.1, z(first)) });

  // The walker: visits stored readings only, in order.
  const marker = new Group(), pin = new Parts();
  pin.add(metals.steel, rod(0.022, 0.95, 10), 0, 0, 0).into(marker);
  const bead = new Mesh(new SphereGeometry(0.13, 28, 18), metals.obs);
  bead.castShadow = true;
  marker.add(bead);
  group.add(marker);
  parts.into(group);
  const at = new Vector3(), over = new Vector3();
  const readout = ctx.label({ text: " ", kind: "obs", lead: true, at: () => over.copy(at).setY(at.y + 0.97) });
  const unveil = opening("archive", 4);
  let auto = 0;
  let manual: number | null = null;
  return {
    ...base, pose,
    scrub(v) { if (v === null && manual !== null) auto = manual; manual = v; },
    frame(_t, dt, hold) {
      // The sun comes up over the ridges as the view opens, and their shadows draw in.
      const k = unveil(dt);
      ctx.sun.position.set(high[0], high[1] * (0.42 + 0.58 * k), high[2]);
      auto = (auto + (dt * (1 - hold)) / Math.max(26, ridges.length * 4)) % 1;
      const f = (manual ?? auto) * (pts.length - 1);
      const i = Math.min(pts.length - 1, Math.floor(f));
      const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
      const sameRun = Math.floor((a.ms + NPT) / DAY) === Math.floor((b.ms + NPT) / DAY) && b.ms - a.ms <= JOIN_MS;
      const part = sameRun ? f - i : 0, zc = z(Math.floor((a.ms + NPT) / DAY));
      at.set(x(a.ms) + (sameRun ? (x(b.ms) - x(a.ms)) * part : 0), y(a.v) + (sameRun ? (y(b.v) - y(a.v)) * part : 0), zc);
      marker.position.copy(at);
      uDay.value = zc;
      readout.set(`${Number(a.v.toFixed(1))} ${data.unit}`, `${dayName(Math.floor((a.ms + NPT) / DAY))}, ${clock(a.ms)}`);
    },
  };
};
