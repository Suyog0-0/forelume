/**
 * Where the airfield is paved and where cars stand, as arithmetic on the mapped outlines: no drawing, so it can be tested.
 * Literal: every outline, road and width. Illustrative: the bays, which follow the longest edge of the car park they are in.
 */
import type { Frame, Layout } from "./airport";

type Pt = number[];
export type Road = Layout["roads"][number];
/** Metres across and along the runway from its middle. */
export const inRunway = (f: Frame) => ([x, z]: Pt): Pt => { const dx = x - f.cx * 1000, dz = z - f.cz * 1000; return [-dx * f.uz + dz * f.ux, dx * f.ux + dz * f.uz]; };
export const within = (p: Pt, poly: Pt[]) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) if (poly[i][1] > p[1] !== poly[j][1] > p[1] && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) k = !k; return k; };
const toSegment = (p: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); };

/** The mapped roads, less the two vehicle crossings that run onto the runway itself: drawn, they would read as roads across it. */
export function roadsOf(layout: Layout, f: Frame): Road[] {
  const to = inRunway(f), half = layout.runway.width / 2;
  return layout.roads.filter((r) => !r.pts.some((p) => { const [a, l] = to(p); return Math.abs(a) < half && Math.abs(l) < f.len * 500; }));
}

export interface Box { x: number; z: number; w: number; d: number; turn: number; levels: number }
/** The mapped buildings, unpacked, in metres. */
export function boxesOf(layout: Layout): Box[] {
  const bytes = Uint8Array.from(atob(layout.buildings), (c) => c.charCodeAt(0)), view = new DataView(bytes.buffer);
  return Array.from({ length: bytes.length / 8 }, (_, i) => ({ x: view.getInt16(i * 8, true) / 2, z: view.getInt16(i * 8 + 2, true) / 2, w: view.getUint8(i * 8 + 4), d: view.getUint8(i * 8 + 5), turn: (view.getUint8(i * 8 + 6) / 256) * Math.PI, levels: view.getUint8(i * 8 + 7) }));
}
export const cornersOf = ({ x, z, w, d, turn }: Box, more = 0): Pt[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = i * (w / 2 + more), q = j * (d / 2 + more), c = Math.cos(turn), s = Math.sin(turn); return [x + p * c - q * s, z + p * s + q * c]; });

export interface Bay { x: number; z: number; /** Which way a car in it points: east and south parts of that direction. */ ux: number; uz: number }
export const BAY = { wide: 2.6, deep: 5, aisle: 6.4 };
/** Marked bays: rows along the longest edge of each car park, two to an aisle, clear of its rim, the roads through it and any building in it. */
export function baysOf(layout: Layout, roads: Road[], boxes: Box[]): Bay[] {
  const bays: Bay[] = [];
  for (const p of layout.parking) {
    let a = p[0], b = p[1];
    p.forEach((q, i) => { const n = p[(i + 1) % p.length]; if (Math.hypot(n[0] - q[0], n[1] - q[1]) > Math.hypot(b[0] - a[0], b[1] - a[1])) { a = q; b = n; } });
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / long, uz = (b[1] - a[1]) / long;
    const side = within([(a[0] + b[0]) / 2 - uz * 0.5, (a[1] + b[1]) / 2 + ux * 0.5], p) ? 1 : -1, vx = -uz * side, vz = ux * side;
    const us = p.map((q) => (q[0] - a[0]) * ux + (q[1] - a[1]) * uz), vs = p.map((q) => (q[0] - a[0]) * vx + (q[1] - a[1]) * vz);
    const reach = Math.max(...vs), lo = Math.min(...us), hi = Math.max(...us), mid = [(Math.min(...p.map((q) => q[0])) + Math.max(...p.map((q) => q[0]))) / 2, (Math.min(...p.map((q) => q[1])) + Math.max(...p.map((q) => q[1]))) / 2], wide = Math.max(...p.map((q) => Math.hypot(q[0] - mid[0], q[1] - mid[1])));
    const near = roads.filter((r) => r.pts.some((q, i) => i > 0 && toSegment(mid, r.pts[i - 1], q) < wide + r.w)), sheds = boxes.filter((k) => Math.hypot(k.x - mid[0], k.z - mid[1]) < wide + Math.max(k.w, k.d)).map((k) => cornersOf(k, 0.6));
    const at = (u: number, v: number): Pt => [a[0] + ux * u + vx * v, a[1] + uz * u + vz * v];
    const free = (q: Pt) => within(q, p) && !sheds.some((k) => within(q, k)) && !near.some((r) => r.pts.some((e, i) => i > 0 && toSegment(q, r.pts[i - 1], e) < r.w / 2 + 0.4));
    for (let row = 0; ; row += 1) {
      const v = 0.8 + Math.floor(row / 2) * (2 * BAY.deep + BAY.aisle) + (row % 2) * (BAY.deep + BAY.aisle);
      if (v + BAY.deep > reach - 0.4) break;
      // A row against the aisle points into it: the first of each pair faces the edge, the second the next pair.
      const facing = row % 2 ? 1 : -1;
      for (let u = lo + 0.8; u + BAY.wide <= hi - 0.4; u += BAY.wide) {
        const m = u + BAY.wide / 2;
        if ([at(u, v - 0.4), at(u + BAY.wide, v - 0.4), at(u, v + BAY.deep + 0.4), at(u + BAY.wide, v + BAY.deep + 0.4), at(m, v + BAY.deep / 2)].every(free)) { const [x, z] = at(m, v + BAY.deep / 2); bays.push({ x, z, ux: vx * facing, uz: vz * facing }); }
      }
    }
  }
  return bays;
}

/** Alongside the runway and within this many metres of it every marked way is a taxiway; beyond, a road. */
export const AIRSIDE = 300;
/** The turns between taxiways are mapped without a name of their own, and are narrower. */
export const taxiWide = (t: Layout["taxiways"][number]) => (t.ref ? 23 : 15);

/** Metres from one texel of the paving map to the next, and how far from an edge it still tells the distance. */
export const PAVE_M = 2, PAVE_REACH = 12.7;
/**
 * The paving as distances rather than colours, so its edges and painted lines stay sharp however near the eye comes. Rows run north, columns east.
 * `edge`: metres to the nearest edge of anything paved, negative on it. For roads wide enough to be marked, and taxiways: `off` metres from the centreline, signed,
 * `dash` 0 to 1 and back every 9 m along it, and `marked` 0 where two of them meet.
 */
export function pavingOf(layout: Layout, f: Frame, roads: Road[], half: { x: number; y: number }) {
  const w = Math.round((half.x * 2000) / PAVE_M), h = Math.round((half.y * 2000) / PAVE_M), n = w * h, x0 = -half.x * 1000 + PAVE_M / 2, y0 = -half.y * 1000 + PAVE_M / 2, to = inRunway(f);
  const edge = new Float32Array(n).fill(99), off = new Float32Array(n), dash = new Float32Array(n), marked = new Uint8Array(n), nearest = new Float32Array(n).fill(99), turn = new Float32Array(n), met = new Uint8Array(n);
  const each = (ax: number, ay: number, bx: number, by: number, far: number, visit: (i: number, x: number, y: number) => void) => {
    const c0 = Math.max(0, Math.ceil((Math.min(ax, bx) - far - x0) / PAVE_M)), c1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + far - x0) / PAVE_M)), r0 = Math.max(0, Math.ceil((Math.min(ay, by) - far - y0) / PAVE_M)), r1 = Math.min(h - 1, Math.floor((Math.max(ay, by) + far - y0) / PAVE_M));
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) visit(r * w + c, x0 + c * PAVE_M, y0 + r * PAVE_M);
  };
  // Aprons and taxiways are kept apart as well, to find the gaps between them.
  const slab = new Float32Array(n).fill(99), way = new Float32Array(n).fill(99);
  const strip = (pts: Pt[], wide: number, lines: "drawn" | "broken" | null, also?: Float32Array) => {
    let gone = 0;
    for (let k = 1; k < pts.length; k += 1) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], long = Math.hypot(bx - ax, by - ay); if (long < 0.01) continue;
      const ux = (bx - ax) / long, uy = (by - ay) / long, lean = ux * 0.34 + uy * 0.94, sign = lean < 0 ? -1 : 1, angle = Math.atan2(uy, ux), parts = Math.ceil(long / 24);
      // In short pieces: the box round a long slanting one would be mostly empty.
      for (let q = 0; q < parts; q += 1) {
        const s0 = (q / parts) * long, s1 = ((q + 1) / parts) * long;
        each(ax + ux * s0, ay + uy * s0, ax + ux * s1, ay + uy * s1, wide / 2 + PAVE_REACH, (i, x, y) => {
          const s = Math.max(s0, Math.min(s1, (x - ax) * ux + (y - ay) * uy)), d = Math.hypot(x - ax - ux * s, y - ay - uy * s), e = d - wide / 2;
          if (e < edge[i]) edge[i] = e;
          if (also && e < also[i]) also[i] = e;
          if (!lines || e > 3) return;
          if (nearest[i] < 90 && Math.abs(Math.sin(angle - turn[i])) > 0.42) met[i] = 1;
          if (lines === "broken") { met[i] = 1; return; }
          // All centrelines are read the same way along, so two pieces that join agree on which side is which.
          if (d < nearest[i]) { nearest[i] = d; turn[i] = angle; off[i] = sign * ((x - ax) * -uy + (y - ay) * ux); dash[i] = Math.abs((((gone + s) / 9) % 1) * 2 - 1); marked[i] = Math.abs(lean) < 0.1 ? 0 : 1; }
        });
      }
      gone += long;
    }
  };
  const region = (pts: Pt[], also?: Float32Array) => {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    each(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), PAVE_REACH, (i, x, y) => {
      let d = Infinity; for (let k = 0; k < pts.length; k += 1) d = Math.min(d, toSegment([x, y], pts[k], pts[(k + 1) % pts.length]));
      if (within([x, y], pts)) d = -d;
      edge[i] = Math.min(edge[i], d); if (also) also[i] = Math.min(also[i], d);
    });
  };
  for (const r of roads) strip(r.pts.map(to), r.w, r.w >= 7 && !r.loose ? "drawn" : null);
  for (const t of layout.taxiways) strip(t.pts.map(to), taxiWide(t), t.ref && t.pts.every((p) => Math.abs(to(p)[0]) < AIRSIDE) ? "drawn" : "broken", way);
  for (const p of layout.aprons) region(p.map(to), slab);
  for (const p of layout.parking) region(p.map(to));
  // The map leaves a few metres between an apron and the taxiway along it; there is no such gap.
  for (let i = 0; i < n; i += 1) edge[i] = Math.min(edge[i], slab[i] + way[i] - 9);
  const a = layout.runway.width / 2 + 7.5, l = f.len * 500 + 60;
  const runway = new Uint8Array(n); each(-a, -l, a, l, 0, (i) => { runway[i] = 1; });
  region([[-a, -l], [a, -l], [a, l], [-a, l]]);
  for (let i = 0; i < n; i += 1) if (met[i] || runway[i]) marked[i] = 0;
  return { w, h, edge, off, dash, marked };
}
