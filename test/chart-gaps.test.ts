import assert from "node:assert/strict";
import test from "node:test";
import { withGapBreaks } from "../src/chartGaps.ts";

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
