import assert from "node:assert/strict";
import { test } from "node:test";
import { ridgesByDay, valueAt } from "../src/worldMath.ts";

const at = (iso: string) => Date.parse(iso);

test("valueAt interpolates between close neighbours and refuses to bridge a gap", () => {
  const pts = [{ ms: at("2026-12-01T00:00Z"), v: 10 }, { ms: at("2026-12-01T01:00Z"), v: 12 }, { ms: at("2026-12-01T05:00Z"), v: 20 }];
  assert.equal(valueAt(pts, at("2026-12-01T00:30Z")), 11);
  assert.equal(valueAt(pts, at("2026-12-01T03:00Z")), null);
  assert.equal(valueAt(pts, at("2026-12-01T05:00Z")), 20);
  assert.equal(valueAt(pts, at("2026-12-01T06:00Z")), null);
});

test("ridgesByDay starts a new day at Nepal midnight and splits at missing reports", () => {
  const ridges = ridgesByDay([
    { ms: at("2026-12-01T20:15Z"), v: 3 }, // 02:00 NPT next day
    { ms: at("2026-12-01T18:00Z"), v: 1 }, // 23:45 NPT
    { ms: at("2026-12-01T18:30Z"), v: 2 }, // 00:15 NPT next day
    { ms: at("2026-12-01T20:45Z"), v: 4 },
  ]);
  assert.equal(ridges.length, 2);
  assert.deepEqual(ridges[0].runs.map((r) => r.map((q) => q.v)), [[1]]);
  assert.deepEqual(ridges[1].runs.map((r) => r.map((q) => q.v)), [[2], [3, 4]]);
});
