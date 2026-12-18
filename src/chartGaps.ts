/**
 * Insert an empty row wherever consecutive timestamps are further apart than `maxGapMs`,
 * so line charts (with connectNulls off) break at missing data instead of bridging it.
 */
export function withGapBreaks<T extends { t?: string | number | null }>(rows: T[], maxGapMs: number): Array<T | { t: string }> {
  const out: Array<T | { t: string }> = [];
  let previous = Number.NaN;
  for (const row of rows) {
    const ms = typeof row.t === "string" ? Date.parse(row.t) : Number.NaN;
    if (Number.isFinite(previous) && Number.isFinite(ms) && ms - previous > maxGapMs) {
      out.push({ t: new Date(previous + (ms - previous) / 2).toISOString() });
    }
    out.push(row);
    if (Number.isFinite(ms)) previous = ms;
  }
  return out;
}
