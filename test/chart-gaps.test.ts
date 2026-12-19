import assert from "node:assert/strict";
import test from "node:test";
import { splitIntoRuns, withGapBreaks } from "../src/chartGaps.ts";

const HOUR = 3_600_000;

test("a gap longer than the limit gets one empty break row; regular cadence does not", () => {
  const rows = [
    { t: "2026-12-18T00:00:00Z", v: 1 },
    { t: "2026-12-18T00:30:00Z", v: 2 },
    { t: "2026-12-18T04:30:00Z", v: 3 },
  ];
  const out = withGapBreaks(rows, 1.5 * HOUR);
  assert.equal(out.length, 4);
  assert.deepEqual(out[2], { t: "2026-12-18T02:30:00.000Z" });
  assert.equal("v" in out[2], false);
});

test("rows with unparseable times pass through untouched", () => {
  const rows = [{ t: "bad", v: 1 }, { t: "2026-12-18T00:00:00Z", v: 2 }];
  assert.deepEqual(withGapBreaks(rows, HOUR), rows);
});

test("splitIntoRuns joins readings across other series' rows and breaks at long gaps", () => {
  const MIN = 60_000;
  const rows = [
    { timeMs: 0, obs: 10 as number | null },
    { timeMs: 15 * MIN, obs: null }, // forecast-only row between two reports
    { timeMs: 30 * MIN, obs: 11 },
    { timeMs: 60 * MIN, obs: 12 },
    { timeMs: 240 * MIN, obs: 9 }, // 3 h after the previous report: a real gap
  ];
  const { rows: out, keys } = splitIntoRuns(rows, (row) => row.obs, 90 * MIN, "obs_");
  assert.deepEqual(keys, ["obs_0", "obs_1"]);
  assert.deepEqual(out.map((row) => row.obs_0 ?? null), [10, null, 11, 12, null]);
  assert.deepEqual(out.map((row) => row.obs_1 ?? null), [null, null, null, null, 9]);
  assert.equal(out[1].obs, null, "original values are untouched");
});

test("splitIntoRuns returns no keys when there are no readings", () => {
  assert.deepEqual(splitIntoRuns([{ timeMs: 0, v: null }], (row) => row.v, 1, "k").keys, []);
});
