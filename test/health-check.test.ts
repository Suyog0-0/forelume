import assert from "node:assert/strict";
import test from "node:test";
import { runHealthCheck } from "../scripts/health-check.ts";
import { healthOutcome, type SourceProbe } from "../lib/health.ts";

type Reply = { status: number; body: string; headers?: Record<string, string> } | Error;
const up: SourceProbe = { status: "available", http_status: 200, latency_ms: 10 };
const down: SourceProbe = { status: "unavailable", http_status: 503, latency_ms: 10 };
const body = (status: string, extra: Record<string, unknown> = {}) => JSON.stringify({ status, obs_age_minutes: 20, external_sources: { awc: up }, ...extra });

function harness(replies: Reply[], site: string | null = "https://forelume.example") {
  const siteUrl = site ?? undefined; // null = secret not set
  const lines: string[] = [];
  const waits: number[] = [];
  const urls: string[] = [];
  let calls = 0;
  const fetchFn = (async (url: string | URL | Request) => {
    urls.push(String(url));
    const reply = replies[Math.min(calls++, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    return new Response(reply.body, { status: reply.status, headers: reply.headers });
  }) as typeof fetch;
  const run = () => runHealthCheck({ siteUrl, fetch: fetchFn, sleep: async (ms) => { waits.push(ms); }, log: (line) => lines.push(line) });
  return { run, lines, waits, urls, calls: () => calls };
}
const timeout = () => Object.assign(new Error("timed out"), { name: "TimeoutError" });

test("200 + fresh passes on the first attempt", async () => {
  const h = harness([{ status: 200, body: body("fresh") }]);
  assert.equal(await h.run(), true);
  assert.equal(h.calls(), 1);
  assert.equal(h.urls[0], "https://forelume.example/api/health");
});

test("a transient 503 is retried and recovers", async () => {
  const h = harness([{ status: 503, body: body("unavailable") }, { status: 200, body: body("fresh") }]);
  assert.equal(await h.run(), true);
  assert.deepEqual(h.waits, [5_000]);
  assert.match(h.lines.join("\n"), /Attempt 1: HTTP 503 .*status=unavailable/);
});

test("a persistent 503 fails after four attempts with bounded backoff", async () => {
  const h = harness([{ status: 503, body: body("unavailable") }]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 4);
  assert.deepEqual(h.waits, [5_000, 10_000, 20_000]);
  assert.match(h.lines.at(-1) ?? "", /::error::Database unavailable \(HTTP 503\) after 4 attempts/);
});

test("Retry-After lengthens a wait but is capped at 30 s", async () => {
  const h = harness([{ status: 503, body: "", headers: { "retry-after": "120" } }, { status: 200, body: body("fresh") }]);
  assert.equal(await h.run(), true);
  assert.deepEqual(h.waits, [30_000]);
});

test("stale data fails at once without retrying", async () => {
  const h = harness([{ status: 200, body: body("stale", { obs_age_minutes: 147 }) }]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 1);
  assert.match(h.lines.at(-1) ?? "", /stale \(147 min old\)/);
});

test("a degraded upstream source is retried, warned about, and fails if it persists", async () => {
  const h = harness([{ status: 200, body: body("degraded", { external_sources: { awc: down } }) }]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 4);
  assert.ok(h.lines.some((line) => line.startsWith("::warning::External source awc unavailable (503)")));
});

test("invalid JSON fails without retrying and shows the body", async () => {
  const h = harness([{ status: 200, body: "<html>oops</html>" }]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 1);
  assert.ok(h.lines.includes("Non-JSON body: <html>oops</html>"));
});

test("request timeouts and connection failures are retried, then reported", async () => {
  const h = harness([timeout(), new TypeError("fetch failed")]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 4);
  assert.match(h.lines[0], /no response within 25000 ms/);
  assert.match(h.lines.at(-1) ?? "", /unreachable after 4 attempts: connection failed \(TypeError\)/);
});

test("missing, malformed or non-https SITE_URL fails before any request", async () => {
  for (const url of [null, "  ", "not a url", "http://forelume.example"]) {
    const h = harness([{ status: 200, body: body("fresh") }], url);
    assert.equal(await h.run(), false, String(url));
    assert.equal(h.calls(), 0);
  }
});

test("a 404 (wrong SITE_URL) is not retried", async () => {
  const h = harness([{ status: 404, body: "Not found" }]);
  assert.equal(await h.run(), false);
  assert.equal(h.calls(), 1);
});

test("healthOutcome: only a database outage is a 503; stale outranks a source outage", () => {
  assert.deepEqual(healthOutcome("fresh", { awc: up }), { status: "fresh", httpStatus: 200 });
  assert.deepEqual(healthOutcome("fresh", { awc: down }), { status: "degraded", httpStatus: 200 });
  assert.deepEqual(healthOutcome("stale", { awc: down }), { status: "stale", httpStatus: 200 });
  assert.deepEqual(healthOutcome("unavailable", { awc: up }), { status: "unavailable", httpStatus: 503 });
});
