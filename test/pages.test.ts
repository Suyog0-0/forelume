import assert from "node:assert/strict";
import test from "node:test";
import { PAGES, pageFromHash } from "../src/pages.ts";

test("pageFromHash maps each page hash to itself", () => {
  for (const { id } of PAGES) assert.equal(pageFromHash(`#${id}`), id);
});

test("pageFromHash redirects legacy section anchors", () => {
  assert.equal(pageFromHash("#overview"), "detailed");
  assert.equal(pageFromHash("#forecast-analysis"), "history");
  assert.equal(pageFromHash("#sources-health"), "operations");
});

test("pageFromHash falls back to simple for empty, unknown and prototype keys", () => {
  for (const hash of ["", "#", "#nope", "#constructor", "#__proto__"]) assert.equal(pageFromHash(hash), "simple");
});
