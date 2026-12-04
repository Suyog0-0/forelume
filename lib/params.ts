export function pick<const T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  const candidate = value === undefined ? fallback : String(value);
  return allowed.find((item) => item === candidate) ?? fallback;
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const numberValue = Number(value);
  if (!Number.isInteger(numberValue)) return fallback;
  return Math.min(max, Math.max(min, numberValue));
}
