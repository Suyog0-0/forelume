import assert from "node:assert/strict";
import test from "node:test";
import { isNight, solarElevationDeg, solarPosition } from "../src/solar.ts";

const VNKT = { lat: 27.6966, lon: 85.3591 };

test("Kathmandu is in daylight at local noon and dark at local midnight in December", () => {
  assert.equal(isNight("2026-12-18T06:15:00Z", VNKT.lat, VNKT.lon), false); // 12:00 NPT
  assert.equal(isNight("2026-12-18T18:15:00Z", VNKT.lat, VNKT.lon), true); // 00:00 NPT
  assert.equal(isNight("2026-12-18T15:00:00Z", VNKT.lat, VNKT.lon), true); // 20:45 NPT
});

test("Kathmandu December sunrise falls near 07:00 NPT (01:15 UTC)", () => {
  assert.equal(isNight("2026-12-18T00:45:00Z", VNKT.lat, VNKT.lon), true);
  assert.equal(isNight("2026-12-18T01:45:00Z", VNKT.lat, VNKT.lon), false);
});

test("noon sun elevation matches 90° - latitude + declination within a degree", () => {
  // June solstice: declination ≈ +23.44°, so noon elevation at VNKT ≈ 85.7°.
  const noonUtc = new Date("2026-06-21T06:20:00Z");
  assert.ok(Math.abs(solarElevationDeg(noonUtc, VNKT.lat, VNKT.lon) - 85.7) < 1);
});

test("invalid input never claims night", () => {
  assert.equal(isNight("not a date", VNKT.lat, VNKT.lon), false);
  assert.equal(isNight("2026-12-18T18:00:00Z", Number.NaN, VNKT.lon), false);
});

test("sun azimuth: south at Kathmandu solar noon, east in the morning, west in the evening", () => {
  const noon = solarPosition(new Date("2026-12-19T06:15:00Z"), 27.6966, 85.3591);
  assert.ok(Math.abs(noon.azimuthDeg - 180) < 2 && Math.abs(noon.elevationDeg - 38.9) < 0.5);
  assert.ok(solarPosition(new Date("2026-12-19T02:00:00Z"), 27.6966, 85.3591).azimuthDeg < 180);
  assert.ok(solarPosition(new Date("2026-12-19T10:30:00Z"), 27.6966, 85.3591).azimuthDeg > 180);
});
