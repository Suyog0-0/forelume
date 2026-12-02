// Inserts rows in chunks. `tail` contains the ON CONFLICT / RETURNING clause.
export async function insertMany(client, table, columns, rows, tail = "") {
  if (rows.length === 0) return [];

  const out = [];
  const chunkSize = 500;
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const part = rows.slice(offset, offset + chunkSize);
    const values = [];
    const marks = part.map((row, rowIndex) => {
      values.push(...row);
      const placeholders = columns.map((_, columnIndex) => `$${rowIndex * columns.length + columnIndex + 1}`);
      return `(${placeholders.join(",")})`;
    });
    const result = await client.query(
      `INSERT INTO ${table} (${columns.join(",")}) VALUES ${marks.join(",")} ${tail}`,
      values,
    );
    out.push(...result.rows);
  }
  return out;
}
