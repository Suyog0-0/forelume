export function pick(value, allowed, fallback) {
  const candidate = value === undefined ? fallback : String(value);
  return allowed.includes(candidate) ? candidate : fallback;
}

export function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isInteger(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
