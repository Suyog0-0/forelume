import test from "node:test";
// Nepal-local time formatting behavior.
import assert from "node:assert/strict";
import { ageText, formatNpt } from "../src/time.ts";

test("ageText reports missing data, minutes, and hours", () => {
  assert.equal(ageText(null), "no data");
  assert.equal(ageText(undefined), "no data");
  assert.equal(ageText(0), "0 min ago");
  assert.equal(ageText(59), "59 min ago");
  assert.equal(ageText(60), "1 h 0 min ago");
  assert.equal(ageText(195), "3 h 15 min ago");
});

test("formatNpt renders timestamps in Nepal time (UTC+5:45)", () => {
  // 09:00 UTC is 14:45 in Kathmandu.
  assert.match(formatNpt("2026-12-03T09:00:00Z"), /03 Dec,? 14:45/);
});
