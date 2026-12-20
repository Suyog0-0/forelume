import assert from "node:assert/strict";
import { test } from "node:test";
import { alongAt, alongOf, CHAPTERS, chapterOf, END, follow, glide, nearestTurn, pairAt, panelAt, playTime, presence, progressAt, RESTS, restFrom, restIndex, sail, scaleFor, stepsFor, textAt, unrolled, WAY, wayTo, widestPair } from "../src/journey.ts";

test("one gesture earns one rest, and only a long one earns more", () => {
  assert.equal(stepsFor(10, 900), 0);
  assert.equal(stepsFor(40, 900), 1);
  assert.equal(stepsFor(900, 900), 1);
  assert.equal(stepsFor(-1900, 900), -3);
});

test("restFrom moves by rests from anywhere, including between two", () => {
  assert.equal(restFrom(0, 1), 1);
  assert.equal(restFrom(1, 1), 2.15);
  assert.equal(restFrom(1, -1), 0);
  assert.equal(restFrom(12.3, 1), 12.5);
  assert.equal(restFrom(12.3, -1), 12);
  assert.equal(restFrom(END, 1), END);
  assert.equal(restFrom(0, -1), 0);
  assert.equal(RESTS[restIndex(12.3)], 12);
});

test("a movement always arrives, never jumps, and keeps its speed when redirected", () => {
  const go = glide(0, 0, 2.15, 3);
  let last = 0;
  for (let t = 0; t <= 3; t += 1 / 60) { const { g } = go(t); assert.ok(g >= last - 1e-9 && g - last < 0.08); last = g; }
  assert.deepEqual(go(3), { g: 2.15, speed: 0, done: true });
  const half = go(1);
  const back = glide(half.g, half.speed, 0, 2);
  assert.ok(back(1 / 60).g > half.g - 0.02);
  assert.equal(back(2).g, 0);
});

test("long trips are shortened, and going back is quicker", () => {
  assert.ok(playTime(0, END) < 10);
  assert.ok(playTime(3, 4.5) > playTime(4.5, 3));
});

test("under a finger every place in the scroll is one place in the journey, and back", () => {
  assert.equal(WAY.length, RESTS.length);
  RESTS.forEach((r, i) => { assert.equal(alongAt(WAY[i]), i); assert.equal(progressAt(i), r); assert.equal(alongOf(r), i); });
  let last = -1;
  for (let y = -1; y <= WAY[WAY.length - 1] + 1; y += 0.01) { const g = progressAt(alongAt(y)); assert.ok(g >= last && g <= END, `back at ${y}`); last = g; }
  for (let a = 0; a <= RESTS.length - 1; a += 0.13) { assert.ok(Math.abs(alongAt(wayTo(a)) - a) < 1e-9); assert.ok(Math.abs(progressAt(alongOf(progressAt(a))) - progressAt(a)) < 1e-5); }
});

test("it follows a finger without overshoot, stops soon after it, and never rushes a hard flick", () => {
  for (const flick of [0.2, 1, 2.4, -1.5]) {
    let at = 3, speed = 0, secs = 0;
    const aim = 3 + flick;
    while (Math.abs(aim - at) > 0.01 && secs < 9) {
      const next = follow(at, speed, aim, 1 / 60);
      assert.ok((aim - next.at) * Math.sign(flick) > -1e-9, "past the finger");
      assert.ok(Math.abs(next.at - at) * 60 < 2.6, "rushed");
      ({ at, speed } = next); secs += 1 / 60;
    }
    assert.ok(secs < (Math.abs(flick) < 0.5 ? 0.9 : 4), `${flick} took ${secs}`);
  }
});

test("a played movement arrives, both ways, and bends when it is turned round", () => {
  for (const [a, b] of [[4, 5], [5, 4], [2.4, 1]]) {
    const at = sail(a, 0, b, 3); let last = a;
    for (let t = 0; t <= 3; t += 1 / 60) { const v = at(t); assert.ok((v - last) * Math.sign(b - a) >= -1e-9); last = v; }
    assert.ok(Math.abs(at(3) - b) < 1e-9);
  }
  const back = sail(4.5, 0.3, 4, 2);
  assert.ok(back(1 / 60) > 4.5 && Math.abs(back(2) - 4) < 1e-9);
});

test("no two chapters show text at once, and each is fully there at its rests", () => {
  for (let g = 0; g <= END; g += 0.01) assert.ok(CHAPTERS.filter((_, i) => textAt(g, i) > 0.02).length <= 1, `two at ${g}`);
  for (const r of RESTS) assert.equal(textAt(r, chapterOf(r)), 1);
});

test("a chapter is present while pinned and gone once the next is pinned", () => {
  assert.equal(presence(2, 1), 1);
  assert.equal(presence(3, 1), 1);
  assert.equal(presence(4, 1), 0);
  assert.equal(presence(0, 0, 1), 1);
  assert.equal(chapterOf(3.4), 1);
  assert.equal(chapterOf(3.6), 2);
});

test("turning takes the short way round", () => assert.equal(nearestTurn(350, 10), 370));

test("wherever text is readable its panel is behind it, and only there", () => {
  const right = new Set([1]);
  for (let g = 0; g <= END; g += 0.01) CHAPTERS.forEach((_, i) => { if (textAt(g, i) > 0.3) assert.ok(panelAt(g)[right.has(i) ? "right" : "left"] > 0.6, `no panel at ${g}`); });
  for (const r of RESTS) { const p = panelAt(r); assert.equal(p.left + p.right, 1); }
});

test("the last day unrolls backwards from now, then rests on the widest difference", () => {
  const now = 24 * 3_600_000;
  const pairs = [{ ms: 2 * 3_600_000, obs: 5, fc: 9 }, { ms: 12 * 3_600_000, obs: 10, fc: 9 }, { ms: 23 * 3_600_000, obs: 12, fc: 12 }];
  assert.equal(unrolled(9), 0);
  assert.equal(pairAt(9.35, pairs, now), 2);
  assert.equal(pairAt(10.9, pairs, now), 0);
  assert.equal(widestPair([]), -1);
});

test("scales keep zero in view and end on a round number", () => {
  assert.deepEqual(scaleFor([4, 18], 5), { min: 0, max: 20, ticks: [0, 5, 10, 15, 20] });
  const cold = scaleFor([-3, 12], 5);
  assert.ok(cold.min <= -3 && cold.max >= 12 && cold.ticks.includes(0));
});
