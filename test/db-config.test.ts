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
