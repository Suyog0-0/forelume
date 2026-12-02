import test from "node:test";
import assert from "node:assert/strict";
import { insertMany } from "../lib/sql.js";

test("insertMany skips empty batches", async () => {
  const client = { query: async () => { throw new Error("query should not run"); } };
  assert.deepEqual(await insertMany(client, "observation", ["station_id"], []), []);
});

test("insertMany supplies sequential placeholders for each row", async () => {
  let recorded;
  const client = { query: async (sql, values) => { recorded = { sql, values }; return { rows: [{ inserted: true }] }; } };
  const result = await insertMany(client, "sample", ["a", "b"], [[1, 2], [3, 4]], "RETURNING a");
  assert.match(recorded.sql, /VALUES \(\$1,\$2\),\(\$3,\$4\) RETURNING a/);
  assert.deepEqual(recorded.values, [1, 2, 3, 4]);
  assert.deepEqual(result, [{ inserted: true }]);
});
