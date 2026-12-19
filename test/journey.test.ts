import assert from "node:assert/strict";
import { test } from "node:test";
import { chapterOf, hourBearing, nearestTurn, pairAt, presence, progressAt, scaleFor, scrollFor, settled, unrolled, widestPair } from "../src/journey.ts";

const view = 800;
const spans = [{ top: 0, height: 1000 }, { top: 1000, height: 2400 }, { top: 3400, height: 800 }];

test("progressAt pins each chapter, then travels to the next", () => {
  assert.equal(progressAt(0, spans, view), 0);
  assert.equal(progressAt(200, spans, view), 1);
  assert.equal(progressAt(600, spans, view), 1.5);
  assert.equal(progressAt(1000, spans, view), 2);
  assert.equal(progressAt(1800, spans, view), 2.5);
  assert.equal(progressAt(3400, spans, view), 4);
});

test("scrollFor undoes progressAt inside a pinned chapter", () => {
  for (const g of [0.25, 2, 2.4, 2.9]) assert.ok(Math.abs(progressAt(scrollFor(g, spans, view), spans, view) - g) < 1e-9);
});

test("a chapter is present while pinned and gone once the next is pinned", () => {
  assert.equal(presence(2, 1), 1);
  assert.equal(presence(3, 1), 1);
  assert.equal(presence(4, 1), 0);
  assert.equal(presence(0, 0, 1), 1);
  assert.equal(chapterOf(3.4), 1);
  assert.equal(chapterOf(3.6), 2);
});

test("settled only ever stops at a chapter's own steps", () => {
  assert.equal(settled(3.7, 24, 8), 4);
  assert.equal(settled(2.1, 24, 8), 2 + 0.5 / 3);
  assert.equal(settled(8.5, 25, 8), 8.5);
});

test("the dial puts Nepal midnight north and noon south", () => {
  assert.equal(hourBearing(Date.parse("2026-12-19T00:00:00+05:45")), 0);
  assert.equal(hourBearing(Date.parse("2026-12-19T12:00:00+05:45")), 180);
  assert.equal(nearestTurn(350, 10), 370);
});

test("the last day unrolls backwards from now, then rests on the widest difference", () => {
  const now = 24 * 3_600_000;
  const pairs = [{ ms: 2 * 3_600_000, obs: 5, fc: 9 }, { ms: 12 * 3_600_000, obs: 10, fc: 9 }, { ms: 23 * 3_600_000, obs: 12, fc: 12 }];
  assert.equal(unrolled(5), 0);
  assert.equal(pairAt(5.35, pairs, now), 2);
  assert.equal(pairAt(6.9, pairs, now), 0);
  assert.equal(widestPair([]), -1);
});

test("scales keep zero in view and end on a round number", () => {
  assert.deepEqual(scaleFor([4, 18], 5), { min: 0, max: 20, ticks: [0, 5, 10, 15, 20] });
  const cold = scaleFor([-3, 12], 5);
  assert.ok(cold.min <= -3 && cold.max >= 12 && cold.ticks.includes(0));
});
