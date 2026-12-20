import assert from "node:assert/strict";
import { test } from "node:test";
import { flightFrom, HOME, LIFT, LINE_UP, rolled, spareAt, STANDS, TAXI, timetable, TOUCHDOWN } from "../src/flight.ts";
import { FILM, filmOf, RESTS } from "../src/journey.ts";

const start = { x: 0.3, y: 0, z: -0.8 }, HEADING = 202, flight = flightFrom(start, HEADING, 900), at = timetable(flight);
const ahead = { x: Math.sin((HEADING * Math.PI) / 180), z: -Math.cos((HEADING * Math.PI) / 180) };
/** Km to the right of the runway's centreline, and along it from the holding point, the way it takes off. */
const onRunway = (s: number) => { const p = flight.at(s), dx = p.x - start.x, dz = p.z - start.z; return { off: -dx * ahead.z + dz * ahead.x, along: dx * ahead.x + dz * ahead.z }; };
const turned = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

test("it stays on the runway until it lifts off, then climbs away", () => {
  for (let s = 0; s < LIFT; s += 0.05) { assert.equal(flight.at(s).y, 0); assert.ok(Math.abs(flight.at(s).heading - HEADING) < 1e-6); }
  for (let s = LIFT + 0.1; s < 6; s += 0.05) assert.ok(flight.at(s + 0.05).y > flight.at(s).y);
  assert.ok(rolled(4) - rolled(3) < rolled(8) - rolled(7));
});

test("one way through the film: forward only, without a jump or a jolt, and it stops where it stands", () => {
  let last = at(0), pace = 0;
  for (let t = 0; t <= FILM; t += 0.05) {
    const s = at(t), v = (s - last) / 0.05;
    assert.ok(s >= last - 1e-9, `back at ${t}`); assert.ok(v < 0.5, `${v} km/s at ${t}`); assert.ok(t < 0.1 || Math.abs(v - pace) < 0.012, `jolt at ${t}`);
    last = s; pace = v;
  }
  assert.ok(Math.abs(at(TOUCHDOWN) - flight.touch) < 1e-6);
  assert.ok(Math.abs(at(STANDS) - flight.length) < 1e-6 && at(FILM) === at(STANDS));
});

test("it lines up on the runway: rolling slower and slower, straightening out, and standing before the brakes are tried", () => {
  const wide = onRunway(-LINE_UP), near = flight.at(-1e-6);
  assert.ok(Math.abs(wide.off) < 0.0225 - 0.004, "wheels stay on the tarmac"); // half of a 45 m runway, less the wheels' own track
  assert.ok(Math.hypot(near.x - start.x, near.z - start.z) < 1e-5 && Math.abs(near.heading - HEADING) < 1e-6);
  let last = Infinity;
  for (let t = filmOf(2.5); t < filmOf(3); t += 0.1) { const v = at(t + 0.1) - at(t); assert.ok(v >= 0 && v <= last + 1e-9 && v < 0.0013, `${t}`); last = v; }
  assert.equal(Math.abs(at(filmOf(3))), 0);
});

test("the path has no break in it: place, heading, height and attitude all run on", () => {
  for (let s = 0.01; s < flight.length; s += 0.01) {
    const a = flight.at(s - 0.01), b = flight.at(s);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) < 0.0105, `place at ${s}`);
    assert.ok(Math.abs(turned(a.heading, b.heading)) < (s < flight.touch ? 1.5 : 12), `heading at ${s}`);
    assert.ok(Math.abs(b.y - a.y) < 0.004 && Math.abs(b.pitch - a.pitch) < 1.2 && Math.abs(b.bank - a.bank) < 1.5, `height or attitude at ${s}`);
    // It points the way it goes.
    const way = (Math.atan2(b.x - a.x, a.z - b.z) * 180) / Math.PI;
    assert.ok(Math.abs(turned(way, (a.heading + b.heading) / 2)) < 4, `sideways at ${s}`);
  }
});

test("it comes back to the runway it left, lined up, down to the ground and no further", () => {
  for (let s = flight.touch - 1; s < flight.touch + 0.2; s += 0.02) { assert.ok(Math.abs(onRunway(s).off) < 0.003, `${s}`); assert.ok(Math.abs(turned(HEADING, flight.at(s).heading)) < 0.5); }
  for (let s = flight.touch - 9; s < flight.touch; s += 0.02) { const y = flight.at(s).y; assert.ok(y >= 0 && y >= flight.at(s + 0.02).y - 1e-9, `rises at ${s}`); }
  assert.ok(flight.at(flight.touch - 0.001).y < 1e-4);
  assert.equal(flight.at(flight.touch + 0.1).y, 0);
  // Main wheels first, then the nose.
  assert.ok(flight.at(flight.touch).pitch > 3 && Math.abs(flight.at(flight.touch + 0.25).pitch) < 0.05);
});

test("it ends at the stand the mapped way leads to", () => {
  const [west, north] = TAXI[TAXI.length - 1], end = onRunway(flight.length);
  assert.ok(Math.abs(Math.abs(end.off) * 1000 - west) < 1 && Math.abs((0.9 - end.along) * 1000 - north) < 1);
});

test("while the past is read it draws away, with the airport behind the right wing", () => {
  const airport = { x: start.x + ahead.x * 0.9, z: start.z + ahead.z * 0.9 };
  let far = 0;
  for (const g of RESTS.filter((r) => r >= 6.5 && r <= 11)) for (const extra of [0, spareAt(g)]) {
    const p = flight.at(Math.min(HOME + 1, at(filmOf(g)) + extra)), dx = airport.x - p.x, dz = airport.z - p.z, right = turned(p.heading, (Math.atan2(dx, -dz) * 180) / Math.PI);
    assert.ok(right > 90 && right < 145, `${g}: ${right.toFixed(0)} degrees`);
    if (extra === 0) { assert.ok(Math.hypot(dx, dz) > far, `nearer at ${g}`); far = Math.hypot(dx, dz); }
  }
});
