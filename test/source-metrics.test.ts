import test from "node:test";
import assert from "node:assert/strict";
import { median, positiveMinutesBetween, temperatureMetrics, updateIntervals } from "../lib/source-metrics.ts";

test("median ignores non-finite values and returns null for empty input", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, Number.NaN, 1, 2]), 2);
  assert.equal(median([4, 2]), 3);
});

test("forecast metrics use only finite forecast and observation pairs", () => {
  const metrics = temperatureMetrics([
    { forecast: 22, actual: 20 },
    { forecast: 19, actual: 20 },
    { forecast: null, actual: 21 },
  ], 3);
  assert.equal(metrics.n, 2);
  assert.equal(metrics.expected_n, 3);
  assert.ok(Math.abs(metrics.availability_pct! - 200 / 3) < 1e-10);
  assert.equal(metrics.mae_c, 1.5);
  assert.equal(metrics.mbe_c, 0.5);
  assert.equal(metrics.rmse_c, Math.sqrt(2.5));
  assert.equal(metrics.median_absolute_error_c, 1.5);
  assert.equal(metrics.correlation, null);
});

test("correlation is omitted until at least five varied matched pairs exist", () => {
  const few = temperatureMetrics([{ forecast: 1, actual: 1 }, { forecast: 2, actual: 2 }], 2);
  const enough = temperatureMetrics([1, 2, 3, 4, 5].map((value) => ({ forecast: value, actual: value * 2 })), 5);
  assert.equal(few.correlation, null);
  assert.equal(enough.correlation, 1);
});

test("update intervals deduplicate repeated source runs and count missed cadence", () => {
  const result = updateIntervals([
    "2026-01-01T00:00:00Z",
    "2026-01-01T06:00:00Z",
    "2026-01-01T06:00:00Z",
    "2026-01-01T18:00:00Z",
  ], 6 * 60 * 60);
  assert.equal(result.count, 3);
  assert.equal(result.median_minutes, 540);
  assert.equal(result.p90_minutes, 720);
  assert.equal(result.gaps_over_expected, 1);
  assert.equal(updateIntervals([], null).median_minutes, null);
});

test("positive age difference rejects missing, invalid, or reversed clocks", () => {
  assert.equal(positiveMinutesBetween("2026-01-01T01:00:00Z", "2026-01-01T00:30:00Z"), 30);
  assert.equal(positiveMinutesBetween(null, "2026-01-01T00:30:00Z"), null);
  assert.equal(positiveMinutesBetween("2026-01-01T00:00:00Z", "2026-01-01T00:30:00Z"), null);
});
