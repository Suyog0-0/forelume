import assert from "node:assert/strict";
import test from "node:test";
import { formatTimeTick, nptHourTicks, tickStepHours } from "../src/chartTime.ts";

const HOUR = 3_600_000;

test("ticks land on whole Nepal-time hours (UTC+05:45)", () => {
  // 2026-12-18T00:00Z is 05:45 NPT; the first 3-hour NPT boundary after it is 06:00 NPT = 00:15Z.
  const start = Date.parse("2026-12-18T00:00:00Z");
  const ticks = nptHourTicks(start, start + 7 * HOUR, 3);
  assert.deepEqual(ticks.map((t) => new Date(t).toISOString()), [
    "2026-12-18T00:15:00.000Z",
    "2026-12-18T03:15:00.000Z",
    "2026-12-18T06:15:00.000Z",
  ]);
  assert.deepEqual(ticks.map((t) => formatTimeTick(t, 3)), ["06:00", "09:00", "12:00"]);
});

test("local midnight and day-level steps are labelled with the date", () => {
  const midnightNpt = Date.parse("2026-12-18T18:15:00Z"); // 00:00 NPT on 19 Dec
  assert.equal(formatTimeTick(midnightNpt, 3), "19 Dec");
  assert.equal(formatTimeTick(midnightNpt, 24), "19 Dec");
});

test("step grows with the span and invalid ranges give no ticks", () => {
  assert.equal(tickStepHours(24 * HOUR), 3);
  assert.equal(tickStepHours(7 * 24 * HOUR), 24);
  assert.equal(tickStepHours(30 * 24 * HOUR), 168);
  assert.deepEqual(nptHourTicks(10, 0), []);
});
