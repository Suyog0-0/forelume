import test from "node:test";
// SQL batching behavior.
import assert from "node:assert/strict";
import type { QueryResultRow } from "pg";
import { insertMany } from "../lib/sql.ts";

test("insertMany skips empty batches", async () => {
  const client = { query: async (_sql: string, _values: unknown[]): Promise<{ rows: QueryResultRow[] }> => { throw new Error("query should not run"); } };
  assert.deepEqual(await insertMany(client, "observation", ["station_id"], []), []);
});

test("insertMany supplies sequential placeholders for each row", async () => {
  let recorded: { sql: string; values: unknown[] } | undefined;
  const client = { query: async (sql: string, values: unknown[]): Promise<{ rows: QueryResultRow[] }> => { recorded = { sql, values }; return { rows: [{ inserted: true }] }; } };
  const result = await insertMany(client, "sample", ["a", "b"], [[1, 2], [3, 4]], "RETURNING a");
  assert.ok(recorded);
  assert.match(recorded.sql, /VALUES \(\$1,\$2\),\(\$3,\$4\) RETURNING a/);
  assert.deepEqual(recorded.values, [1, 2, 3, 4]);
  assert.deepEqual(result, [{ inserted: true }]);
});
