import test from "node:test";
// Theme preference behavior.
import assert from "node:assert/strict";
import { resolveTheme } from "../src/theme.ts";

test("resolveTheme prefers an explicit saved choice over the system setting", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("resolveTheme follows the system when nothing valid is saved", () => {
  assert.equal(resolveTheme(null, true), "dark");
  assert.equal(resolveTheme(null, false), "light");
  assert.equal(resolveTheme("blue", true), "dark");
});
