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

/**
 * Split one sparse series inside a shared table into runs of consecutive readings, each under its own key
 * (`${prefix}0`, `${prefix}1`, …). Drawn as separate lines with connectNulls, each run joins its own readings
 * across rows that belong to other series, while a gap longer than `maxGapMs` starts a new run (a visible break).
 */
export function splitIntoRuns<T extends { timeMs: number }>(
  rows: T[],
  valueOf: (row: T) => number | null,
  maxGapMs: number,
  prefix: string,
): { rows: Array<T & Record<string, number>>; keys: string[] } {
  const keys: string[] = [];
  let lastMs = Number.NaN;
  const out = rows.map((row) => {
    const value = valueOf(row);
    if (value === null || !Number.isFinite(value)) return { ...row } as T & Record<string, number>;
    if (!keys.length || !(row.timeMs - lastMs <= maxGapMs)) keys.push(`${prefix}${keys.length}`);
    lastMs = row.timeMs;
    return { ...row, [keys[keys.length - 1]]: value } as T & Record<string, number>;
  });
  return { rows: out, keys };
}
