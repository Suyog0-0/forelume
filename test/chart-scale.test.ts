import assert from "node:assert/strict";
import test from "node:test";
import { niceTicks } from "../src/chartScale.ts";

test("ticks are evenly spaced and cover the data", () => {
  const ticks = niceTicks(2.3, 15.4);
  const steps = new Set(ticks.slice(1).map((t, i) => Number((t - ticks[i]).toFixed(6))));
  assert.equal(steps.size, 1);
  assert.ok(ticks[0] <= 2.3 && ticks.at(-1)! >= 15.4);
  assert.deepEqual(ticks, [0, 5, 10, 15, 20]);
});

test("flat or invalid data still gets a usable axis", () => {
  assert.deepEqual(niceTicks(6, 6), [5, 5.5, 6, 6.5, 7]);
  assert.deepEqual(niceTicks(Number.NaN, 1), []);
});
