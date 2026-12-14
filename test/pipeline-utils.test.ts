import test from "node:test";
// Pipeline utility behavior.
import assert from "node:assert/strict";
import { checkObservation, rawKey } from "../lib/pipeline.ts";

test("rawKey uses a stable UTC object path", () => {
  assert.equal(
    rawKey("metar", new Date("2026-12-01T06:23:00Z"), "run-123"),
    "raw/metar/2026/12/01/06/run-123.json",
  );
});

test("checkObservation clamps valid visibility caps and flags out-of-range wind/pressure without crashing batch", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  const problems: Array<{ rule: string; detail?: string }> = [];
  const checked = checkObservation({
    icao: "VNKT",
    report_time: "2026-12-14T11:30:00.000Z",
    temp_c: 12,
    dewpoint_c: 4,
    wind_dir_deg: 420,
    wind_variable: false,
    wind_speed_kt: 9,
    visibility_m: 16100,
    visibility_capped: false,
    pressure_hpa: 2992,
    weather_text: null,
    flight_category: "VFR",
    raw_metar: "METAR VNKT 141130Z 42009KT 10SM 12/04 A2992",
    receipt_time: null,
  }, now, problems);

  assert.ok(checked);
  assert.equal(checked.visibility_m, 10_000);
  assert.equal(checked.visibility_capped, true);
  assert.equal(checked.wind_dir_deg, null);
  assert.equal(checked.pressure_hpa, null);
  assert.deepEqual(problems.map((p) => p.rule), ["wind_dir_out_of_range", "pressure_out_of_range"]);
});
