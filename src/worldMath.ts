/** Pure reading maths behind the 3D scenes, kept free of WebGL so it can be tested. */
export interface Reading { ms: number; v: number }
export const DAY_MS = 86_400_000;
export const NPT_MS = 5.75 * 3_600_000;
/** Readings further apart than this are not joined: the gap is drawn as a gap. */
export const JOIN_MS = 95 * 60_000;

/** Value at a moment, only between two neighbours close enough to belong together. */
export function valueAt(points: Reading[], ms: number): number | null {
  for (let i = 0; i < points.length; i += 1) {
    const b = points[i];
    if (b.ms === ms) return b.v;
    const a = points[i - 1];
    if (a && ms > a.ms && ms < b.ms) return b.ms - a.ms <= JOIN_MS ? a.v + ((b.v - a.v) * (ms - a.ms)) / (b.ms - a.ms) : null;
  }
  return null;
}

export interface DayRidge { day: number; runs: Reading[][] }

/** Splits readings into Nepal-time days, and each day into unbroken runs. */
export function ridgesByDay(points: Reading[]): DayRidge[] {
  const days = new Map<number, DayRidge>();
  let prev: { ms: number; day: number } | null = null;
  for (const q of [...points].sort((a, b) => a.ms - b.ms)) {
    const day = Math.floor((q.ms + NPT_MS) / DAY_MS);
    const ridge = days.get(day) ?? { day, runs: [] };
    days.set(day, ridge);
    if (prev && prev.day === day && q.ms - prev.ms <= JOIN_MS) ridge.runs[ridge.runs.length - 1].push(q);
    else ridge.runs.push([q]);
    prev = { ms: q.ms, day };
  }
  return [...days.values()];
}
