import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, CHAPTERS, chapterOf, END, FILM, filmOf, follow, HANDS, nearestTurn, pairAt, panelAt, presence, progressAt, RESTS, restFrom, restIndex, scaleFor, STARTS, textAt, unrolled, widestPair } from "../src/journey.ts";

/** Plays `hands` (seconds, and the scroll that comes in at that moment) at `fps`, and returns every place shown. */
function play(hands: Array<[t: number, px: number]>, hand: (typeof HANDS)[keyof typeof HANDS], secs: number, from = 40, fps = 60) {
  let at = from, speed = 0, aim = from, next = 0;
  const path = [at];
  for (let f = 1; f <= secs * fps; f += 1) {
    while (next < hands.length && hands[next][0] <= f / fps) { aim = asked(aim, at, hands[next][1], hand); next += 1; }
    ({ at, speed } = follow(at, speed, aim, 1 / fps));
    path.push(at);
  }
  return path;
}
const burst = (count: number, px: number, every: number, from = 0): Array<[number, number]> => Array.from({ length: count }, (_, i) => [from + i * every, px]);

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

test("the film runs forward only, and every rest has its own moment in it", () => {
  let last = -1;
  for (let t = -1; t <= FILM + 1; t += 0.01) { const g = progressAt(t); assert.ok(g >= last - 1e-9 && g - last < (last < 0 ? 2 : 0.03) && g <= END, `at ${t}`); last = g; }
  RESTS.forEach((r, i) => { assert.ok(Math.abs(progressAt(STARTS[i]) - r) < 1e-9); assert.ok(Math.abs(filmOf(r) - STARTS[i]) < 1e-9); });
  for (let g = 0; g <= END; g += 0.07) assert.ok(Math.abs(progressAt(filmOf(g)) - g) < 1e-4, `back at ${g}`);
});

test("no hand can play it faster than the film, either way", () => {
  for (const hand of Object.values(HANDS)) for (const sign of [1, -1]) for (const hands of [burst(200, 4000 * sign, 0.016), burst(60, 100 * sign, 0.016), [[0, 1e6 * sign]] as Array<[number, number]>]) {
    const path = play(hands, hand, 5);
    for (let i = 1; i < path.length; i += 1) assert.ok(Math.abs(path[i] - path[i - 1]) * 60 <= 1 + 1e-9, "rushed");
  }
});

test("it stops soon after the hand does, however much was asked for", () => {
  for (const hand of Object.values(HANDS)) {
    const path = play(burst(100, 3000, 0.02), hand, 6), released = path[120], end = path[path.length - 1];
    assert.ok(end - released <= hand.lead + 1e-9 && end - released > 0.3, `${end - released} s still to run`);
    assert.ok(end - path[120 + 110] < 0.07, "still running after two seconds");
  }
});

test("turning round drops what was still owed, without a jolt", () => {
  const path = play([...burst(50, 2000, 0.02), ...burst(50, -2000, 0.02, 1)], HANDS.wheel, 3);
  assert.ok(Math.max(...path) - path[60] < 0.25);
  for (let i = 2; i < path.length; i += 1) assert.ok(Math.abs(path[i] - 2 * path[i - 1] + path[i - 2]) * 60 < 0.3, "jolt");
  assert.ok(path[path.length - 1] < path[60]);
});

test("it is the same film at any frame rate", () => {
  const ends = [24, 60, 144].map((fps) => play(burst(12, 100, 0.25), HANDS.wheel, 5, 40, fps)[5 * fps]);
  for (const e of ends) assert.ok(Math.abs(e - ends[0]) < 0.05, ends.join(" "));
});

test("a small movement of a finger moves it a little, and the same on every screen", () => {
  const small = play([[0, 24]], HANDS.phone, 2), end = small[small.length - 1] - 40;
  assert.ok(end > 0.05 && end < 0.15);
  assert.ok(play([[0, 300]], HANDS.phone, 3).at(-1)! - 40 <= HANDS.phone.lead + 1e-9);
});

test("no two chapters show text at once, and each is fully there at its rests", () => {
  for (let g = 0; g <= END; g += 0.01) assert.ok(CHAPTERS.filter((_, i) => textAt(g, i) > 0.02).length <= 1, `two at ${g}`);
  // The rollout is only watched.
  for (const r of RESTS) assert.equal(textAt(r, chapterOf(r)), r === 17 ? 0 : 1);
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
  for (const r of RESTS) { const p = panelAt(r); assert.equal(p.left + p.right, r === 17 ? 0 : 1); }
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
