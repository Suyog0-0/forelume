import assert from "node:assert/strict";
import { test } from "node:test";
import { flightFrom, flownAt, LIFT, rolled, spareAt } from "../src/flight.ts";
import { RESTS } from "../src/journey.ts";

const flight = flightFrom({ x: 0.3, y: 0, z: -0.8 }, 202);
const airport = { x: 0, z: 0.1 };
/** Where the airport lies from the aircraft: degrees right of the nose, and km away. */
const seen = (s: number) => {
  const p = flight.at(s), dx = airport.x - p.x, dz = airport.z - p.z, bearing = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return { right: (((bearing - p.heading) % 360) + 540) % 360 - 180, far: Math.hypot(dx, dz), up: p.y };
};

test("it stays on the runway until it lifts off, then only climbs", () => {
  for (let s = 0; s < LIFT; s += 0.05) { assert.equal(flight.at(s).y, 0); assert.ok(Math.abs(flight.at(s).heading - 202) < 1e-6); }
  for (let s = LIFT + 0.1; s < 12; s += 0.05) assert.ok(flight.at(s + 0.05).y > flight.at(s).y);
});

test("it moves forward only, gathers speed, and never jumps", () => {
  let last = 0;
  for (let g = 0; g <= 16; g += 0.002) { const s = flownAt(g) + 0; assert.ok(s >= last - 1e-9, `back at ${g}`); assert.ok(s - last < (Math.abs(g - 4.5) < 0.01 ? 0.25 : 0.05), `jump at ${g}`); last = s; }
  assert.equal(flownAt(3), 0);
  assert.ok(rolled(4) - rolled(3) < rolled(8) - rolled(7));
});

test("from the flight deck on, the airport is behind the right wing, below, and further at every stop", () => {
  let far = 0;
  for (const g of RESTS.filter((r) => r >= 6.5 && r < 16)) for (const extra of [0, spareAt(g)]) {
    const q = seen(flownAt(g) + extra);
    assert.ok(q.right > 96 && q.right < 138, `${g}: ${q.right.toFixed(0)} degrees`);
    assert.ok(q.up > 0.5 && q.far > 2.4, `${g}: ${q.far.toFixed(1)} km`);
    if (extra === 0) { assert.ok(q.far > far, `nearer at ${g}`); far = q.far; }
  }
});
