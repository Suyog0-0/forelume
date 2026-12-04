import test from "node:test";
// API parameter validation behavior.
import assert from "node:assert/strict";
import { clampInt, pick } from "../lib/params.ts";

test("pick accepts only whitelisted values", () => {
  assert.equal(pick("dew", ["temp", "dew"], "temp"), "dew");
  assert.equal(pick("banana", ["temp", "dew"], "temp"), "temp");
  assert.equal(pick(undefined, ["temp", "dew"], "temp"), "temp");
});

test("clampInt validates and bounds integer request values", () => {
  assert.equal(clampInt("6", 1, 72, 6), 6);
  assert.equal(clampInt(99, 1, 72, 6), 72);
  assert.equal(clampInt(-1, 1, 72, 6), 1);
  assert.equal(clampInt("6.5", 1, 72, 6), 6);
});
