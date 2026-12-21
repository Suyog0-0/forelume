import assert from "node:assert/strict";
import test from "node:test";
import { apca, inkFor } from "../src/journey.ts";

test("text over the journey takes the ink that reads better on what is behind it", () => {
  assert.equal(Math.round(apca(0, 1)), 106); // black on white
  assert.equal(Math.round(apca(1, 0)), 108); // white on black
  assert.equal(inkFor(0.01, 0.03), "pale"); // the cabin, the hood, the city at dusk
  assert.equal(inkFor(0.18, 0.22), "pale"); // dim hills and haze: they look dark, and dark ink on them does too
  assert.equal(inkFor(0.45, 0.8), "dark"); // a bright sky or snow
  assert.equal(inkFor(0.29, 0.31, "pale"), "pale"); // where the two are close, text keeps the ink it has
  assert.equal(inkFor(0.29, 0.31, "dark"), "dark");
});
