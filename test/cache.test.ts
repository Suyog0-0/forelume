import test from "node:test";
import assert from "node:assert/strict";
import { cached, clearServerCache } from "../lib/cache.ts";

test("cached serves fresh hits without re-invoking loader and preserves timestamps", async () => {
  clearServerCache();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    return { retrievedAt: `t-${calls}`, value: 42 };
  };

  const first = await cached("test:fresh", loader, { freshMs: 5_000, staleMs: 10_000 });
  const second = await cached("test:fresh", loader, { freshMs: 5_000, staleMs: 10_000 });

  assert.equal(first.cacheState, "miss");
  assert.equal(second.cacheState, "hit");
  assert.equal(calls, 1);
  assert.equal(second.value.retrievedAt, "t-1");
});

test("cached coalesces concurrent misses into one upstream call", async () => {
  clearServerCache();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return { count: calls };
  };

  const results = await Promise.all([
    cached("test:coalesce", loader, { freshMs: 5_000 }),
    cached("test:coalesce", loader, { freshMs: 5_000 }),
    cached("test:coalesce", loader, { freshMs: 5_000 }),
  ]);

  assert.equal(calls, 1);
  assert.deepEqual(results.map((item) => item.value.count), [1, 1, 1]);
});

test("cached falls back to stale entry when allowStaleOnError is enabled", async () => {
  clearServerCache();
  let shouldFail = false;
  const loader = async () => {
    if (shouldFail) throw new Error("upstream down");
    return { temp: 18 };
  };

  const initial = await cached("test:fallback", loader, { freshMs: 10, staleMs: 5_000 });
  assert.equal(initial.value.temp, 18);

  shouldFail = true;
  const forced = await cached("test:fallback", loader, {
    freshMs: 10,
    staleMs: 5_000,
    forceRefresh: true,
    allowStaleOnError: true,
  });

  assert.equal(forced.cacheState, "stale");
  assert.equal(forced.value.temp, 18);
});

test("request-chosen keys are bounded and cannot evict another family", async () => {
  clearServerCache();
  let calls = 0;
  const loader = async () => ++calls;
  await cached("test-ops", loader, { freshMs: 60_000 });
  for (let i = 0; i < 300; i += 1) await cached(`test-flood:${i}`, loader, { freshMs: 60_000 });
  assert.equal((await cached("test-ops", loader, { freshMs: 60_000 })).cacheState, "hit");
  assert.equal((await cached("test-flood:275", loader, { freshMs: 60_000 })).cacheState, "hit");
  assert.equal((await cached("test-flood:274", loader, { freshMs: 60_000 })).cacheState, "miss");
});
