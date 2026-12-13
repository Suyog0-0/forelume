export function median(values: number[]): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function percentile(values: number[], fraction: number): number | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}

export function temperatureMetrics(pairs: Array<{ forecast: number | null; actual: number | null }>, expectedCount: number) {
  const usable = pairs.filter((pair): pair is { forecast: number; actual: number } => typeof pair.forecast === "number" && Number.isFinite(pair.forecast) && typeof pair.actual === "number" && Number.isFinite(pair.actual));
  const errors = usable.map(({ forecast, actual }) => forecast - actual);
  const absolute = errors.map(Math.abs);
  const mae = errors.length ? absolute.reduce((sum, value) => sum + value, 0) / errors.length : null;
  const bias = errors.length ? errors.reduce((sum, value) => sum + value, 0) / errors.length : null;
  const rmse = errors.length ? Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length) : null;
  const forecasts = usable.map(({ forecast }) => forecast);
  const actuals = usable.map(({ actual }) => actual);
  let correlation: number | null = null;
  if (usable.length >= 5) {
    const meanForecast = forecasts.reduce((sum, value) => sum + value, 0) / forecasts.length;
    const meanActual = actuals.reduce((sum, value) => sum + value, 0) / actuals.length;
    const covariance = usable.reduce((sum, _, index) => sum + (forecasts[index] - meanForecast) * (actuals[index] - meanActual), 0);
    const forecastVariance = forecasts.reduce((sum, value) => sum + (value - meanForecast) ** 2, 0);
    const actualVariance = actuals.reduce((sum, value) => sum + (value - meanActual) ** 2, 0);
    if (forecastVariance > 0 && actualVariance > 0) correlation = covariance / Math.sqrt(forecastVariance * actualVariance);
  }
  return {
    n: usable.length,
    expected_n: Math.max(0, expectedCount),
    availability_pct: expectedCount > 0 ? usable.length / expectedCount * 100 : null,
    mae_c: mae,
    mbe_c: bias,
    rmse_c: rmse,
    median_absolute_error_c: median(absolute),
    correlation,
  };
}

export function updateIntervals(timestamps: Array<string | Date>, expectedIntervalSeconds: number | null) {
  const values = [...new Set(timestamps.map((time) => new Date(time).getTime()).filter(Number.isFinite))].sort((a, b) => a - b);
  const gaps = values.slice(1).map((time, index) => (time - values[index]) / 60_000);
  const expectedMinutes = expectedIntervalSeconds !== null && expectedIntervalSeconds > 0 ? expectedIntervalSeconds / 60 : null;
  const missed = expectedMinutes === null ? null : gaps.reduce((sum, gap) => sum + Math.max(0, Math.floor(gap / expectedMinutes) - 1), 0);
  return {
    count: values.length,
    median_minutes: median(gaps),
    p90_minutes: percentile(gaps, 0.9),
    gaps_over_expected: missed,
  };
}

export function positiveMinutesBetween(later: string | Date | null, earlier: string | Date | null): number | null {
  if (later === null || earlier === null) return null;
  const delta = new Date(later).getTime() - new Date(earlier).getTime();
  return Number.isFinite(delta) && delta >= 0 ? delta / 60_000 : null;
}
