import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { Layout } from "../src/components/world/env/airport.ts";
import { baysOf, boxesOf, inRunway, PAVE_M, pavingOf, roadsOf, within } from "../src/components/world/env/field.ts";

const layout = JSON.parse(fs.readFileSync(new URL("../src/assets/vnkt-airport.json", import.meta.url), "utf8")) as Layout;
const [s, n] = layout.runway.ends, len = Math.hypot(n[0] - s[0], n[1] - s[1]);
const frame = { cx: (s[0] + n[0]) / 2000, cz: (s[1] + n[1]) / 2000, ux: (n[0] - s[0]) / len, uz: (n[1] - s[1]) / len, len: len / 1000 };
const roads = roadsOf(layout, frame), to = inRunway(frame), half = { x: 0.95, y: 1.9 };

test("no road is drawn onto the runway", () => {
  for (const r of roads) for (const p of r.pts) { const [a, l] = to(p); assert.ok(Math.abs(a) >= layout.runway.width / 2 || Math.abs(l) >= len / 2); }
});

test("bays stand inside a car park, clear of the roads through it", () => {
  const bays = baysOf(layout, roads, boxesOf(layout));
  assert.ok(bays.length > 200);
  for (const b of bays) assert.ok(layout.parking.some((p) => within([b.x, b.z], p)));
  // No two share ground: rows and neighbours are at least a bay's width apart.
  for (let i = 0; i < bays.length; i += 1) for (let j = i + 1; j < bays.length; j += 1) assert.ok(Math.hypot(bays[i].x - bays[j].x, bays[i].z - bays[j].z) > 2.5);
});

test("the paving map is negative on paving, positive on grass, and unmarked on the runway", () => {
  const p = pavingOf(layout, frame, roads, half), at = (across: number, along: number) => Math.floor((along + half.y * 1000) / PAVE_M) * p.w + Math.floor((across + half.x * 1000) / PAVE_M);
  assert.ok(p.edge[at(0, 0)] < -20 && p.marked[at(0, 0)] === 0);
  assert.ok(p.edge[at(60, 900)] > 10);
  for (const a of layout.aprons) { const [x, y] = to([a.reduce((q, c) => q + c[0], 0) / a.length, a.reduce((q, c) => q + c[1], 0) / a.length]); if (within([a.reduce((q, c) => q + c[0], 0) / a.length, a.reduce((q, c) => q + c[1], 0) / a.length], a)) assert.ok(p.edge[at(x, y)] < 0); }
  // Along the middle of a marked road the offset from its centreline is nearly nothing.
  const wide = roads.filter((r) => r.w >= 12), mid = wide.flatMap((r) => r.pts.map(to)).filter(([x, y]) => Math.abs(x) < 900 && Math.abs(y) < 1800 && p.marked[at(x, y)]);
  assert.ok(mid.length > 20);
  for (const [x, y] of mid) assert.ok(Math.abs(p.off[at(x, y)]) <= PAVE_M * 1.5);
});
