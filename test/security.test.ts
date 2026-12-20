import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import type { ApiHandler, ApiRequest, ApiResponse } from "../api/_http.ts";
import healthHandler from "../api/health.ts";
import latestHandler from "../api/latest.ts";
import compareHandler from "../api/compare.ts";
import scoreboardHandler from "../api/scoreboard.ts";
import opsHandler from "../api/ops.ts";
import nepalLocationsHandler from "../api/nepal-locations.ts";
import nepalWeatherHandler from "../api/nepal-weather.ts";
import reportComparisonHandler from "../api/report-comparison.ts";
import sourcePerformanceHandler from "../api/source-performance.ts";
import stationReportHandler from "../api/station-report.ts";
import stationsHandler from "../api/stations.ts";
import { cached, clearServerCache } from "../lib/cache.ts";
import { sanitizeLogMessage } from "../lib/diagnostics.ts";
import { getJson } from "../lib/http.ts";
import { BadFileError, processWrapper } from "../lib/pipeline.ts";
import { getCompare, getHealth, getScoreboard, getWeatherAnalysis } from "../lib/queries.ts";
import { clearRateLimitBuckets, getClientIp, isTruthyQueryFlag, rateLimitSubject } from "../lib/security.ts";
import { fetchMetar } from "../lib/sources/awc.ts";
import { normalizeLiveMetar } from "../lib/station-live.ts";

interface MockRes extends ApiResponse {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: unknown;
}

function mockResponse(): MockRes {
  const headers: Record<string, string | string[]> = {};
  const res: MockRes = {
    statusCode: 200,
    headers,
    body: undefined,
    setHeader(name: string, value: string | string[]) {
      headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(value: unknown) {
      res.body = value;
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
}

async function invoke(
  handler: ApiHandler,
  opts: Partial<ApiRequest> = {},
): Promise<MockRes> {
  const res = mockResponse();
  await handler(
    {
      method: opts.method ?? "GET",
      headers: opts.headers ?? { "x-vercel-forwarded-for": "198.51.100.10", host: "forelume.vercel.app" },
      query: opts.query ?? {},
      socket: opts.socket,
    },
    res,
  );
  return res;
}

const ALL_HANDLERS: Array<[string, ApiHandler]> = [
  ["health", healthHandler],
  ["latest", latestHandler],
  ["compare", compareHandler],
  ["scoreboard", scoreboardHandler],
  ["ops", opsHandler],
  ["nepal-locations", nepalLocationsHandler],
  ["nepal-weather", nepalWeatherHandler],
  ["report-comparison", reportComparisonHandler],
  ["source-performance", sourcePerformanceHandler],
  ["station-report", stationReportHandler],
  ["stations", stationsHandler],
];

test("all API handlers reject non-GET/HEAD methods with 405 and baseline security headers", async () => {
  clearRateLimitBuckets();
  for (const [name, handler] of ALL_HANDLERS) {
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const res = await invoke(handler, { method });
      assert.equal(res.statusCode, 405, `${name} ${method} should return 405`);
      assert.equal(res.headers["allow"], "GET, HEAD, OPTIONS");
      assert.equal(res.headers["cache-control"], "no-store");
      assert.equal(res.headers["x-content-type-options"], "nosniff");
      assert.equal(res.headers["x-frame-options"], "DENY");
      assert.equal(res.headers["content-security-policy"], "default-src 'none'; frame-ancestors 'none'");
    }
    const preflight = await invoke(handler, { method: "OPTIONS" });
    assert.equal(preflight.statusCode, 204, `${name} OPTIONS should return 204`);
  }
});

test("CORS only allows configured or same-host origins and blocks untrusted origins", async () => {
  clearRateLimitBuckets();
  const prevAllowed = process.env.ALLOWED_ORIGINS;
  process.env.ALLOWED_ORIGINS = "https://forelume.vercel.app";
  try {
    const evil = await invoke(opsHandler, {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", host: "forelume.vercel.app", "x-vercel-forwarded-for": "198.51.100.11" },
    });
    assert.equal(evil.statusCode, 204);
    assert.equal(evil.headers["access-control-allow-origin"], undefined);
    assert.equal(evil.headers["vary"], "Origin");

    const trusted = await invoke(opsHandler, {
      method: "OPTIONS",
      headers: { origin: "https://forelume.vercel.app", host: "forelume.vercel.app", "x-vercel-forwarded-for": "198.51.100.11" },
    });
    assert.equal(trusted.statusCode, 204);
    assert.equal(trusted.headers["access-control-allow-origin"], "https://forelume.vercel.app");
  } finally {
    if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevAllowed;
  }
});

test("API endpoints reject malformed, array, oversized, and SQLi inputs with 400", async () => {
  clearRateLimitBuckets();
  const badLatest = [
    { icao: "VNKT' OR '1'='1" },
    { icao: "1234" },
    { icao: ["VNKT", "KJFK"] },
  ];
  for (const query of badLatest) {
    const res = await invoke(latestHandler, { query });
    assert.equal(res.statusCode, 400);
    assert.equal(res.headers["cache-control"], "no-store");
  }

  const badCompare = [
    { variable: "constructor" },
    { variable: "temp; DROP TABLE observation" },
    { mode: "admin", icaos: "VNKT", from: "2026-12-01T00:00:00Z", to: "2026-12-02T00:00:00Z" },
    { mode: "history", icaos: "VNKT' UNION SELECT 1", from: "2026-12-01T00:00:00Z", to: "2026-12-02T00:00:00Z" },
    { mode: "history", icaos: "VNKT", from: "not-a-date", to: "2026-12-02T00:00:00Z" },
    { mode: "history", icaos: "VNKT", from: "2025-01-01T00:00:00Z", to: "2026-12-01T00:00:00Z" },
  ];
  for (const query of badCompare) {
    const res = await invoke(compareHandler, { query });
    assert.equal(res.statusCode, 400);
    assert.equal(res.headers["cache-control"], "no-store");
  }

  assert.equal((await invoke(scoreboardHandler, { query: { variable: "toString" } })).statusCode, 400);
  assert.equal((await invoke(sourcePerformanceHandler, { query: { period: "999", lead: "24" } })).statusCode, 400);
  assert.equal((await invoke(sourcePerformanceHandler, { query: { period: "7", lead: "999" } })).statusCode, 400);
  assert.equal((await invoke(nepalLocationsHandler, { query: { q: "x".repeat(120) } })).statusCode, 400);
  assert.equal((await invoke(nepalLocationsHandler, { query: { q: ["a", "b"] } })).statusCode, 400);
  assert.equal((await invoke(nepalWeatherHandler, { query: { include_report: "invalid" } })).statusCode, 400);
});

test("query builders block prototype pollution and invalid column identifiers", async () => {
  await assert.rejects(
    () => getWeatherAnalysis({ mode: "history", variable: "constructor" as never, icaos: ["VNKT"], from: "2026-12-01T00:00:00Z", to: "2026-12-02T00:00:00Z", lead: 6 }),
    /Invalid weather variable/,
  );
  await assert.rejects(() => getCompare("VNKT", "toString" as never, 6, 24), /Invalid weather variable/);
  await assert.rejects(() => getScoreboard("__proto__" as never), /Invalid weather variable/);
});

test("unknown station on /api/latest returns 404 without calling upstream AWC", async () => {
  clearRateLimitBuckets();
  clearServerCache();
  const originalFetch = globalThis.fetch;
  let upstreamCalled = false;
  globalThis.fetch = (async () => {
    upstreamCalled = true;
    throw new Error("should not call upstream");
  }) as typeof fetch;

  const prevReadonly = process.env.DATABASE_URL_READONLY;
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_READONLY;
  delete process.env.DATABASE_URL;

  try {
    const res = await invoke(latestHandler, { query: { icao: "ZZZZ", refresh: "1" } });
    assert.equal(res.statusCode, 404);
    assert.equal(upstreamCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevReadonly !== undefined) process.env.DATABASE_URL_READONLY = prevReadonly;
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }
});

test("rate limiting triggers 429 and safely extracts client IP from proxy headers", async () => {
  clearRateLimitBuckets();
  assert.equal(
    getClientIp({ query: {}, headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.77" } }),
    "198.51.100.77",
  );
  assert.equal(
    getClientIp({ query: {}, headers: { "x-vercel-forwarded-for": "203.0.113.5", "x-forwarded-for": "1.2.3.4" } }),
    "203.0.113.5",
  );

  // nepal-locations limit is 20 req/min; short queries (<2 chars) return 200 without upstream fetch
  const headers = { "x-vercel-forwarded-for": "203.0.113.99", host: "forelume.vercel.app" };
  for (let i = 0; i < 20; i += 1) {
    const res = await invoke(nepalLocationsHandler, { headers, query: { q: "a" } });
    assert.equal(res.statusCode, 200);
  }
  const throttled = await invoke(nepalLocationsHandler, { headers, query: { q: "a" } });
  assert.equal(throttled.statusCode, 429);
  assert.ok(Number(throttled.headers["retry-after"]) >= 1);
  assert.equal(throttled.headers["cache-control"], "no-store");
});

test("refresh cooldown prevents rapid upstream cache-bypass amplification", async () => {
  clearServerCache("test-cooldown:");
  let calls = 0;
  const first = await cached("test-cooldown:key", async () => ++calls, {
    freshMs: 60_000,
    refreshCooldownMs: 15_000,
    forceRefresh: true,
  });
  const second = await cached("test-cooldown:key", async () => ++calls, {
    freshMs: 60_000,
    refreshCooldownMs: 15_000,
    forceRefresh: true,
  });
  assert.equal(first.value, 1);
  assert.equal(second.value, 1);
  assert.equal(calls, 1);
  assert.equal(isTruthyQueryFlag("0"), false);
  assert.equal(isTruthyQueryFlag("false"), false);
  assert.equal(isTruthyQueryFlag("1"), true);
});

test("diagnostics and public error responses do not leak credentials or internal DB details", async () => {
  const sanitized = sanitizeLogMessage("connect failed postgresql://ingest_writer:SuperSecret123@ep-demo.neon.tech/neondb?apikey=secret99 Bearer tok_abc123");
  assert.ok(!sanitized.includes("SuperSecret123"));
  assert.ok(!sanitized.includes("secret99"));
  assert.ok(!sanitized.includes("tok_abc123"));

  const prevReadonly = process.env.DATABASE_URL_READONLY;
  const prevDb = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL_READONLY;
  delete process.env.DATABASE_URL;
  try {
    const health = await getHealth();
    assert.equal(health.database.status, "unavailable");
    assert.equal("code" in health.database, false);

    clearRateLimitBuckets();
    const perf = await invoke(sourcePerformanceHandler, { query: { period: "7", lead: "24" } });
    assert.equal(perf.statusCode, 503);
    assert.equal("migration_required" in (perf.body as Record<string, unknown>), false);
    assert.ok(!JSON.stringify(perf.body).includes("migration 003"));
  } finally {
    if (prevReadonly !== undefined) process.env.DATABASE_URL_READONLY = prevReadonly;
    if (prevDb !== undefined) process.env.DATABASE_URL = prevDb;
  }
});

test("SSRF protections block untrusted URLs, metadata endpoints, and non-JSON upstream payloads", async () => {
  await assert.rejects(() => getJson("http://169.254.169.254/latest/meta-data/"), /HTTPS/);
  await assert.rejects(() => getJson("https://169.254.169.254/latest/meta-data/"), /Untrusted upstream host/);
  await assert.rejects(() => getJson("https://evil.example/data.json"), /Untrusted upstream host/);

  const prevAwc = process.env.AWC_BASE;
  process.env.AWC_BASE = "http://127.0.0.1:8080";
  try {
    await assert.rejects(() => fetchMetar("VNKT", 1), /Invalid AWC_BASE/);
  } finally {
    if (prevAwc === undefined) delete process.env.AWC_BASE;
    else process.env.AWC_BASE = prevAwc;
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response("<html>error</html>", { status: 200, headers: { "Content-Type": "text/html" } })) as typeof fetch;
  try {
    const result = await getJson("https://aviationweather.gov/api/data/metar?ids=VNKT", {}, { maxAttempts: 1 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /JSON content-type/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pipeline rejects malformed wrappers and spoofed station METARs", async () => {
  await assert.rejects(() => processWrapper({ kind: "evil", results: [] }, null), BadFileError);
  assert.equal(normalizeLiveMetar({
    icaoId: "VNKT",
    reportTime: "2026-12-14T11:00:00Z",
    rawOb: "METAR KJFK 141100Z 22008KT 10SM CLR 15/05 A3000",
    temp: 15,
  }, "VNKT"), null);
});

test("production HTML and vercel.json enforce strict CSP without inline script execution", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[\s\S]+?<\/script>/i.test(html), "index.html must not contain inline scripts");
  assert.ok(!/\bonload=/i.test(html), "index.html must not contain inline event handlers");
  const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8")) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
  const rootHeaders = vercel.headers.find((rule) => rule.source === "/(.*)")?.headers ?? [];
  const csp = rootHeaders.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(rootHeaders.some((h) => h.key === "Strict-Transport-Security"));
  assert.ok(rootHeaders.some((h) => h.key === "X-Content-Type-Options" && h.value === "nosniff"));
});

test("rate limits treat one IPv6 /64 as one client", () => {
  assert.equal(rateLimitSubject("203.0.113.5"), "203.0.113.5");
  assert.equal(rateLimitSubject("::ffff:203.0.113.5"), "203.0.113.5");
  assert.equal(rateLimitSubject("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(rateLimitSubject("2001:0DB8:0001:0002:1:2:3:4"), "2001:db8:1:2::/64");
  assert.equal(rateLimitSubject("2001:db8::9"), "2001:db8:0:0::/64");
  assert.equal(rateLimitSubject("2001:db8::"), "2001:db8:0:0::/64");
  assert.equal(rateLimitSubject("::1"), "0:0:0:0::/64");
  assert.equal(rateLimitSubject("64:ff9b::192.0.2.1"), "64:ff9b:0:0::/64");
  assert.notEqual(rateLimitSubject("2001:db8:1:3::1"), rateLimitSubject("2001:db8:1:2::1"));
});

test("log messages hide a connection string whose password contains URL delimiters", () => {
  const line = sanitizeLogMessage("failed: postgresql://writer:pa/ss@db.example.test/forelume timed out");
  assert.equal(line, "failed: postgresql://[REDACTED]@db.example.test/forelume timed out");
});

test("an upstream body without a content-length stops at the size limit", async () => {
  const originalFetch = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => new Response(new ReadableStream<Uint8Array>({
    pull(controller) { sent += 1; controller.enqueue(new Uint8Array(1024 * 1024)); },
  }), { headers: { "Content-Type": "application/json" } })) as typeof fetch;
  try {
    const result = await getJson("https://aviationweather.gov/api/data/metar?ids=VNKT", {}, { maxAttempts: 1 });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, /size limit/);
    assert.ok(sent <= 5, `read ${sent} MB`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("every deployed file in api/ is a handler", async () => {
  for (const file of fs.readdirSync("api").filter((name) => name.endsWith(".ts") && !name.startsWith("_"))) {
    const module = (await import(`../api/${file}`)) as { default?: unknown };
    assert.equal(typeof module.default, "function", file);
  }
});
