// Nepal Time is UTC+05:45 all year (no daylight saving), so hour boundaries are a fixed offset from UTC.
const NPT_OFFSET_MS = (5 * 60 + 45) * 60_000;
const HOUR_MS = 3_600_000;

/** Tick spacing in hours that keeps a time axis readable for the given span. */
export function tickStepHours(spanMs: number): number {
  const hours = spanMs / HOUR_MS;
  if (hours <= 30) return 3;
  if (hours <= 54) return 6;
  if (hours <= 4 * 24) return 12;
  if (hours <= 10 * 24) return 24;
  if (hours <= 21 * 24) return 48;
  return 24 * 7;
}

/** Ticks on whole Nepal-time hours (multiples of `stepHours` since local midnight) between start and end, inclusive. */
export function nptHourTicks(startMs: number, endMs: number, stepHours = tickStepHours(endMs - startMs)): number[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || stepHours <= 0) return [];
  const step = stepHours * HOUR_MS;
  const ticks: number[] = [];
  for (let t = Math.ceil((startMs + NPT_OFFSET_MS) / step) * step - NPT_OFFSET_MS; t <= endMs; t += step) ticks.push(t);
  return ticks;
}

const nptParts = (ms: number) => {
  const local = new Date(ms + NPT_OFFSET_MS);
  return { hour: local.getUTCHours(), minute: local.getUTCMinutes() };
};

/** Axis label: the date at local midnight or on day-level steps, otherwise the Nepal-time clock hour. */
export function formatTimeTick(ms: number, stepHours: number): string {
  const { hour, minute } = nptParts(ms);
  if (stepHours >= 24 || (hour === 0 && minute === 0)) {
    return new Date(ms).toLocaleDateString("en-GB", { timeZone: "Asia/Kathmandu", day: "numeric", month: "short" });
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
