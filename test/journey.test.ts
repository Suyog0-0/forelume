import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAPTERS, chapterOf, END, FILM, filmOf, follow, nearestTurn, pairAt, panelAt, presence, progressAt, RESTS, scaleFor, STARTS, stopFrom, stopNear, textAt, touchReader, unrolled, wheelReader, widestPair } from "../src/journey.ts";

/** Plays from one moment to another at `fps`, turning to `then` after `turn` seconds, and returns every place shown. */
function play(from: number, to: number, secs: number, fps = 60, turn = Infinity, then = to) {
  let at = from, speed = 0;
  const path = [at];
  for (let f = 1; f <= secs * fps; f += 1) { ({ at, speed } = follow(at, speed, f / fps > turn ? then : to, 1 / fps)); path.push(at); }
  return path;
}

test("from anywhere there is a next stop, and coming home is one movement", () => {
  assert.equal(stopFrom(0, 1), 1);
  assert.equal(stopFrom(1, 1), 2.15);
  assert.equal(stopFrom(1, -1), 0);
  assert.equal(stopFrom(3.7, 1), 4.5);
  assert.equal(stopFrom(3.7, -1), 3);
  assert.equal(stopFrom(14.07, 1), END);
  assert.equal(stopFrom(END, -1), 14.07);
  assert.equal(stopFrom(14.07, 1, true), 16); // with nothing playing, the approach is a page of its own
  assert.equal(stopFrom(END, 1), END);
  assert.equal(stopFrom(0, -1), 0);
  assert.equal(stopNear(filmOf(16)), 14.07);
});

test("the film runs forward only, and every rest has its own moment in it", () => {
  let last = -1;
  for (let t = -1; t <= FILM + 1; t += 0.01) { const g = progressAt(t); assert.ok(g >= last - 1e-9 && g - last < (last < 0 ? 2 : 0.03) && g <= END, `at ${t}`); last = g; }
  RESTS.forEach((r, i) => { assert.ok(Math.abs(progressAt(STARTS[i]) - r) < 1e-9); assert.ok(Math.abs(filmOf(r) - STARTS[i]) < 1e-9); });
  for (let g = 0; g <= END; g += 0.07) assert.ok(Math.abs(progressAt(filmOf(g)) - g) < 1e-4, `back at ${g}`);
});

test("once asked, it plays to the stop by itself, at the pace of the film, and stands there", () => {
  for (const [from, to] of [[0, 1], [3, 4.5], [4.5, 6.5], [6.5, 4.5], [14.07, 18]]) {
    const a = filmOf(from), b = filmOf(to), path = play(a, b, Math.abs(b - a) + 3);
    assert.ok(Math.abs(path.at(-1)! - b) < 0.01);
    for (let i = 1; i < path.length; i += 1) assert.ok(Math.abs(path[i] - path[i - 1]) * 60 <= 1 + 1e-9, "rushed");
  }
});

test("turning round on the way goes back to where it came from, without a jolt", () => {
  const a = filmOf(3), path = play(a, filmOf(4.5), 10, 60, 4, a);
  assert.ok(Math.abs(path.at(-1)! - a) < 0.01);
  for (let i = 2; i < path.length; i += 1) assert.ok(Math.abs(path[i] - 2 * path[i - 1] + path[i - 2]) * 60 < 0.3, "jolt");
});

test("it is the same film at any frame rate", () => {
  const halfway = [24, 60, 144].map((fps) => play(40, 60, 8, fps)[8 * fps]);
  for (const e of halfway) assert.ok(Math.abs(e - halfway[0]) < 0.05, halfway.join(" "));
});

test("one wheel gesture is one request, however hard and with all its momentum", () => {
  const read = wheelReader(), asks: number[] = [];
  for (let t = 0, v = 300; t < 2000; t += 16, v *= 0.96) asks.push(read(v, t, -1)); // a hard trackpad flick and its tail
  assert.equal(asks.filter((a) => a !== 0).length, 1);
  assert.equal(read(100, 2400, 900), 1); // after a pause, a new one
  assert.equal(read(-4, 2420, -1), 0);   // a twitch is not a turn
  assert.equal(read(-100, 2440, -1), -1);
  assert.equal(wheelReader()(12, 0, 900), 0);
});

test("scrolling on without a pause asks again only once the view has been standing", () => {
  const read = wheelReader();
  assert.equal(read(100, 0, 900), 1);
  for (let t = 50; t < 5000; t += 50) assert.equal(read(100, t, -1), 0);
  assert.equal(read(100, 5000, 100), 0);
  assert.equal([1, 2, 3].map((i) => read(100, 5000 + i * 50, 600)).filter((a) => a === 1).length, 1);
});

test("a swipe asks once, a slip of the finger not at all, and turning back takes it back", () => {
  const swipe = (dx: number, dy: number, ms: number) => { const f = touchReader(), out: number[] = []; f.down(200, 600, 0); for (let i = 1; i <= 10; i += 1) out.push(f.move(200 + (dx * i) / 10, 600 - (dy * i) / 10)); out.push(f.up(ms)); return out.filter((d) => d !== 0); };
  assert.deepEqual(swipe(0, 8, 120), []);
  assert.deepEqual(swipe(2, 30, 400), []);   // slow and short
  assert.deepEqual(swipe(2, 24, 40), [1]);   // short but flicked
  assert.deepEqual(swipe(5, 80, 300), [1]);
  assert.deepEqual(swipe(5, 700, 200), [1]); // long and hard is still one
  assert.deepEqual(swipe(-5, -80, 300), [-1]);
  assert.deepEqual(swipe(90, 60, 200), []);  // sideways turns the view
  const f = touchReader(); f.down(0, 500, 0);
  assert.equal(f.move(0, 400), 1); assert.equal(f.move(0, 430), 0); assert.equal(f.move(0, 460), -1); assert.equal(f.up(900), 0);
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
