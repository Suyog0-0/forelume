import test from "node:test";
import assert from "node:assert/strict";
import { closePool, getPool, strictConnectionString, urlFor } from "../lib/db.ts";

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test("urlFor keeps writer isolated from readonly and direct URLs", async () => {
  await withEnv({
    DATABASE_URL: undefined,
    DATABASE_URL_READONLY: "postgresql://reader:pass@ep-demo.us-east-1.aws.neon.tech/neondb",
    DATABASE_URL_DIRECT: "postgresql://admin:pass@ep-demo.us-east-1.aws.neon.tech/neondb",
  }, async () => {
    assert.equal(urlFor("writer"), undefined);
    assert.ok(urlFor("reader")?.includes("reader:pass"));
    assert.ok(urlFor("admin")?.includes("admin:pass"));
    assert.throws(() => getPool("writer"), /expected DATABASE_URL/);
    // Closing an uninitialized pool must not re-throw and mask prior errors.
    await closePool("writer");
  });
});

test("urlFor trims whitespace and strictConnectionString enforces Neon SSL without leaking credentials", () => {
  const neon = strictConnectionString("  postgresql://user:secret@ep-demo.us-east-1.aws.neon.tech/neondb?sslmode=require  ");
  assert.ok(neon.includes("sslmode=verify-full"));

  const neonNoMode = strictConnectionString("postgresql://user:secret@ep-demo.us-east-1.aws.neon.tech/neondb");
  assert.ok(neonNoMode.includes("sslmode=verify-full"));

  const local = strictConnectionString("postgresql://postgres:localpass@localhost:5432/forelume");
  assert.equal(new URL(local).searchParams.get("sslmode"), null);

  assert.throws(
    () => strictConnectionString("not-a-valid-url-with-secret", "writer"),
    (err: Error) => err.message.includes("Invalid database connection URI") && !err.message.includes("secret"),
  );
});

test("every remote connection verifies the server certificate, whatever the URL asks for", () => {
  for (const query of ["", "?sslmode=disable", "?sslmode=no-verify", "?sslmode=require&uselibpqcompat=true", "?ssl=0"]) {
    const url = new URL(strictConnectionString(`postgresql://user:secret@db.example.test/forelume${query}`));
    assert.equal(url.searchParams.get("sslmode"), "verify-full", query);
    assert.equal(url.searchParams.has("uselibpqcompat"), false);
    assert.equal(url.searchParams.has("ssl"), false);
  }
});

test("the reader falling back to the writer credential is logged, without the credential", async (t) => {
  const warn = t.mock.method(console, "warn", () => undefined);
  await withEnv({ DATABASE_URL: "postgresql://writer:hidden@localhost:5432/forelume", DATABASE_URL_READONLY: undefined }, async () => {
    getPool("reader");
    await closePool("reader");
  });
  assert.equal(warn.mock.callCount(), 1);
  const line = String(warn.mock.calls[0].arguments[0]);
  assert.match(line, /DATABASE_URL_READONLY is not set/);
  assert.ok(!line.includes("hidden"));
});
