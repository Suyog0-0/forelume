import test from "node:test";
// Open-Meteo response series behavior.
import assert from "node:assert/strict";
import { series } from "../lib/sources/openmeteo.ts";

test("series accepts both plain and model-suffixed Open-Meteo keys", () => {
  assert.deepEqual(series({ temperature_2m: [1, 2] }, "temperature_2m", "gfs_seamless"), [1, 2]);
  assert.deepEqual(series({ temperature_2m_gfs_seamless: [3, 4] }, "temperature_2m", "gfs_seamless"), [3, 4]);
  assert.equal(series({}, "temperature_2m", "gfs_seamless"), null);
});
