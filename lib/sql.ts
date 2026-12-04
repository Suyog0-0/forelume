import type { QueryResultRow } from "pg";
type Queryable = {
  query: (text: string, values: unknown[]) => Promise<{ rows: QueryResultRow[] }>;
};

/** Inserts values in bounded batches. Identifiers and SQL tail are internal constants only. */
export async function insertMany(
  client: Queryable,
  table: string,
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
  tail = "",
): Promise<QueryResultRow[]> {
  if (!rows.length) return [];
  if (!/^[a-z_][a-z0-9_]*$/i.test(table) || columns.some((column) => !/^[a-z_][a-z0-9_]*$/i.test(column))) {
    throw new Error("Unsafe SQL identifier");
  }
  if (rows.some((row) => row.length !== columns.length)) throw new Error("Insert row width does not match columns");

  const out: QueryResultRow[] = [];
  for (let offset = 0; offset < rows.length; offset += 500) {
    const part = rows.slice(offset, offset + 500);
    const values: unknown[] = [];
    const marks = part.map((row, rowIndex) => {
      values.push(...row);
      return `(${columns.map((_, columnIndex) => `$${rowIndex * columns.length + columnIndex + 1}`).join(",")})`;
    });
    const result = await client.query(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${marks.join(",")} ${tail}`, values);
    out.push(...result.rows);
  }
  return out;
}
