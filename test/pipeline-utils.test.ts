import test from "node:test";
// Pipeline utility behavior.
import assert from "node:assert/strict";
import { rawKey } from "../lib/pipeline.ts";

test("rawKey uses a stable UTC object path", () => {
  assert.equal(
    rawKey("metar", new Date("2026-12-01T06:23:00Z"), "run-123"),
    "raw/metar/2026/12/01/06/run-123.json",
  );
});
