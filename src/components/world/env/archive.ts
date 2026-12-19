/**
 * Historical Analytics: the archive as a landscape. One ridge per day, midnight to midnight NPT,
 * newest in front; height is the stored reading. Missing reports leave real gaps.
 * A marker walks the readings in the order they were taken; the page's scrubber moves it by hand.
 */
import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from "three";
import type { HistoryData } from "../worldData";
import { polyline, segments, solid } from "../kit";
import { DAY_MS as DAY, JOIN_MS, NPT_MS as NPT, ridgesByDay } from "../../../worldMath";
import { plate } from "./plate";
import type { EnvFactory } from "../stage";
import { clock } from "../words";

const W = 7.2;

const dayName = (day: number) => new Date(day * DAY).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export const archive = (data: HistoryData | null): EnvFactory => (ctx) => {
  const p = ctx.palette;
  const group = new Group();
  group.add(plate(p, 14, 2.4, false));
  const base = { group, radius: 8, backdrop: "archive" };
  const pose = (s: number, narrow: boolean) => ({ bearing: 158 + s * 22, elev: (narrow ? 32 : 25) + s * (narrow ? 30 : 38), dist: (narrow ? 1.12 : 0.98) - s * 0.12, target: new Vector3(0, 1.3 - s, 0) });
  const pts = [...(data?.points ?? [])].sort((a, b) => a.ms - b.ms);
  if (!data || !pts.length) {
    ctx.label({ text: "No stored readings to show", kind: "mute", at: new Vector3(0, 1, 0) });
    return { ...base, pose, frame() {} };
  }
  const ridges = ridgesByDay(pts);
  const first = ridges[0].day, last = ridges[ridges.length - 1].day;
  const span = Math.max(1, last - first);
  // Days keep their true spacing, so a missing day is a missing row.
  const depth = Math.min(10, 1.5 * span);
  const z = (day: number) => ((day - first) / span) * depth - depth / 2;
  const lo = Math.min(...pts.map((q) => q.v)), hi = Math.max(...pts.map((q) => q.v));
  const floor = data.unit === "kt" ? 0 : Math.floor(lo) - 1;
  const scale = 4 / Math.max(3, hi - floor);
  const y = (v: number) => (v - floor) * scale;
  const x = (ms: number) => ((((ms + NPT) % DAY) + DAY) % DAY / DAY) * 2 * W - W;
  const thick = Math.min(0.34, (depth / span) * 0.32);

  const pos: number[] = [], col: number[] = [], idx: number[] = [], crest: number[] = [], lone: number[] = [];
  const low = p.floor, high = p.body.clone().lerp(p.obs, 0.2);
  const tint = low.clone();
  for (const { day, runs } of ridges) {
    const zc = z(day);
    for (const run of runs) {
      if (run.length < 2) { const q = run[0]; lone.push(x(q.ms), y(q.v) - 0.07, zc, x(q.ms), y(q.v) + 0.07, zc); continue; }
      run.forEach((q, i) => {
        const a = pos.length / 3;
        const px = x(q.ms), py = y(q.v);
        tint.copy(low).lerp(high, Math.min(1, py / 4));
        pos.push(px, py, zc + thick / 2, px, 0, zc + thick / 2, px, py, zc - thick / 2, px, 0, zc - thick / 2);
        col.push(tint.r, tint.g, tint.b, low.r, low.g, low.b, tint.r, tint.g, tint.b, low.r, low.g, low.b);
        if (i) {
          const b = a - 4;
          idx.push(b, b + 1, a, a, b + 1, a + 1, b + 2, a + 2, b + 3, a + 2, a + 3, b + 3, b, a, b + 2, b + 2, a, a + 2);
          crest.push(x(run[i - 1].ms), y(run[i - 1].v), zc + thick / 2, px, py, zc + thick / 2);
        }
      });
    }
  }
  if (idx.length) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const flat = geo.toNonIndexed();
    geo.dispose();
    flat.computeVertexNormals();
    const ridge = new Mesh(flat, new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: 2, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    ridge.castShadow = true;
    ridge.receiveShadow = true;
    group.add(ridge, segments(crest, p.obs, { width: ridges.length > 14 ? 1.5 : 2.2 }));
  }
  if (lone.length) group.add(segments(lone, p.obs, { width: 3 }));

  for (const hour of [0, 6, 12, 18, 24]) {
    const hx = (hour / 24) * 2 * W - W;
    group.add(segments([hx, 0.02, -depth / 2 - 0.4, hx, 0.02, depth / 2 + 0.7], p.contour, { width: 1, opacity: 0.55 }));
    ctx.label({ text: `${String(hour % 24).padStart(2, "0")}:00`, kind: "mute", minor: hour % 12 !== 0, at: new Vector3(hx, -0.1, depth / 2 + 1.2) });
  }

  const pick = (q: { ms: number; v: number }, id: string, title: string, why: string) => ctx.label({
    text: `${title} ${q.v.toFixed(data.unit === "kt" ? 0 : 1).replace(".0", "")} ${data.unit}`, sub: `${dayName(Math.floor((q.ms + NPT) / DAY))}, ${clock(q.ms)}`, kind: "obs",
    at: new Vector3(x(q.ms), y(q.v) + 0.15, z(Math.floor((q.ms + NPT) / DAY)) + thick / 2),
    inspect: { id, title: `${title}: ${q.v} ${data.unit}`, body: `${data.label} at ${clock(q.ms)} NPT on ${dayName(Math.floor((q.ms + NPT) / DAY))}. ${why}`, zoom: 0.45, elev: 20 },
  });
  pick(pts.reduce((m, q) => (q.v > m.v ? q : m)), "high", "Highest", `The landscape rises from ${floor} ${data.unit}, so ridge height is the reading, not a share of it.`);
  pick(pts.reduce((m, q) => (q.v < m.v ? q : m)), "low", "Lowest", "Both extremes are for the readings kept in this range only.");
  const missing = last - first + 1 - ridges.length;
  ctx.label({
    text: dayName(last), sub: "newest day", at: new Vector3(W + 0.9, 0.1, z(last)),
    inspect: { id: "days", title: `${ridges.length} ${ridges.length === 1 ? "day" : "days"} with readings`, body: `${pts.length.toLocaleString("en-GB")} stored readings from ${dayName(first)} to ${dayName(last)}. ${missing > 0 ? `${missing} ${missing === 1 ? "day has" : "days have"} none and ${missing === 1 ? "leaves" : "leave"} an empty row. ` : ""}Breaks in a ridge are hours with no stored report.`, zoom: 0.9, elev: 58 },
  });
  if (last !== first) ctx.label({ text: dayName(first), sub: "oldest", kind: "mute", minor: true, at: new Vector3(W + 0.9, 0.1, z(first)) });

  // The walker: visits stored readings only, in order.
  const bead = new Mesh(new SphereGeometry(0.16, 24, 16), solid(p.obs, { glow: 0.6 }));
  const pin = new Mesh(new CylinderGeometry(0.014, 0.014, 1, 8), solid(p.ink));
  group.add(bead, pin);
  const at = new Vector3();
  const readout = ctx.label({ text: " ", kind: "obs", lead: true, at: () => at.clone().setY(at.y + 1.15) });
  const frontRow = polyline([new Vector3(-W, 0.04, 0), new Vector3(W, 0.04, 0)], p.obs, { width: 2, opacity: 0.8 });
  group.add(frontRow);
  let auto = 0;
  let manual: number | null = null;
  return {
    ...base, pose,
    scrub(v) { if (v === null && manual !== null) auto = manual; manual = v; },
    frame(_t, dt, hold) {
      auto = (auto + (dt * (1 - hold)) / Math.max(26, ridges.length * 4)) % 1;
      const f = (manual ?? auto) * (pts.length - 1);
      const i = Math.min(pts.length - 1, Math.floor(f));
      const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
      const sameRun = Math.floor((a.ms + NPT) / DAY) === Math.floor((b.ms + NPT) / DAY) && b.ms - a.ms <= JOIN_MS;
      const k = sameRun ? f - i : 0;
      const zc = z(Math.floor((a.ms + NPT) / DAY)) + thick / 2;
      at.set(x(a.ms) + (sameRun ? (x(b.ms) - x(a.ms)) * k : 0), y(a.v) + (sameRun ? (y(b.v) - y(a.v)) * k : 0), zc);
      bead.position.copy(at);
      pin.position.set(at.x, at.y + 0.55, at.z);
      frontRow.position.z = zc;
      readout.set(`${Number(a.v.toFixed(1))} ${data.unit}`, `${dayName(Math.floor((a.ms + NPT) / DAY))}, ${clock(a.ms)}`);
    },
  };
};
