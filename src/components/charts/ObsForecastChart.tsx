import { useMemo } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { splitIntoRuns } from "../../chartGaps";
import { niceTicks } from "../../chartScale";
import { formatTimeTick, nptHourTicks, tickStepHours } from "../../chartTime";
import type { ComparisonPoint } from "../../simpleComparison";
import { formatRelativeMinutes } from "../../simpleComparison";
import { formatNpt } from "../../time";
import ChartFrame from "../ui/ChartFrame";
import { AXIS_LINE, AXIS_TICK, GRID, TOOLTIP } from "./chartStyle";

// Airport reports arrive every 30 min; more than 90 min between two is missing data and is drawn as a break.
const MAX_OBS_GAP_MS = 90 * 60_000;
const OBS_MATCH_MS = 20 * 60_000;
const FC_MATCH_MS = 30 * 60_000;

function nearest(series: ComparisonPoint[], timeMs: number, pick: (p: ComparisonPoint) => number | null, withinMs: number) {
  let best: { point: ComparisonPoint; value: number } | null = null;
  for (const point of series) {
    const value = pick(point);
    if (value === null || Math.abs(point.timeMs - timeMs) > withinMs) continue;
    if (!best || Math.abs(point.timeMs - timeMs) < Math.abs(best.point.timeMs - timeMs)) best = { point, value };
  }
  return best;
}

/** Shows the nearest airport report and model hour to the pointer, each with its own timestamp. */
function PairTooltip({ active, payload, series, nowMs, showObserved, showForecast }: {
  active?: boolean;
  payload?: Array<{ payload?: ComparisonPoint }>;
  series: ComparisonPoint[];
  nowMs: number;
  showObserved: boolean;
  showForecast: boolean;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  const obs = showObserved ? nearest(series, row.timeMs, (p) => p.observed_c, OBS_MATCH_MS) : null;
  const fc = showForecast ? nearest(series, row.timeMs, (p) => p.forecast_c, FC_MATCH_MS) : null;
  if (!obs && !fc) return null;
  const diff = obs && fc ? Number((fc.value - obs.value).toFixed(1)) : null;
  const age = obs ? Math.max(0, Math.round((nowMs - obs.point.timeMs) / 60_000)) : null;
  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(row.iso)} NPT <span>· {row.timeMs > nowMs ? "model only" : "observed hours"}</span>
      </p>
      {obs && (
        <div className="chart-tooltip-row">
          <span><span className="chart-tooltip-obs-dot" aria-hidden="true" />Airport {formatNpt(obs.point.iso).split(", ").pop()}</span>
          <strong>{obs.value.toFixed(1)} °C</strong>
        </div>
      )}
      {fc && (
        <div className="chart-tooltip-row">
          <span><span className="chart-tooltip-fc-dot" aria-hidden="true" />Model {formatNpt(fc.point.iso).split(", ").pop()}</span>
          <strong>{fc.value.toFixed(1)} °C</strong>
        </div>
      )}
      {diff !== null && (
        <div className="chart-tooltip-diff">
          <span>Model − airport</span>
          <strong className={diff > 0.05 ? "is-warm" : diff < -0.05 ? "is-cool" : ""}>
            {Math.abs(diff) < 0.1 ? "0.0 °C" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)} °C`}
          </strong>
        </div>
      )}
      {age !== null && <p className="forecast-tooltip-meta">Report {formatRelativeMinutes(age, "just now")}</p>}
    </div>
  );
}

interface ObsForecastChartProps {
  series: ComparisonPoint[];
  nowMs: number;
  latestObsIso: string | null;
  showObserved: boolean;
  showForecast: boolean;
  label: string;
  className?: string;
  revealId?: string;
}

/**
 * Airport temperature against the model on one true time axis.
 * Airport: discrete reports (dots) joined only while consecutive; model: one continuous dashed line.
 */
export default function ObsForecastChart({ series, nowMs, latestObsIso, showObserved, showForecast, label, className, revealId }: ObsForecastChartProps) {
  const { rows, keys } = useMemo(() => splitIntoRuns(series, (p) => p.observed_c, MAX_OBS_GAP_MS, "obs_run_"), [series]);
  const startMs = series[0]?.timeMs ?? nowMs;
  const endMs = series.at(-1)?.timeMs ?? nowMs;
  const step = tickStepHours(endMs - startMs);
  const ticks = useMemo(() => nptHourTicks(startMs, endMs, step), [startMs, endMs, step]);
  const latestMs = latestObsIso ? Date.parse(latestObsIso) : Number.NaN;
  const yTicks = useMemo(() => {
    const values = series.flatMap((p) => [showObserved ? p.observed_c : null, showForecast ? p.forecast_c : null]).filter((v): v is number => v !== null);
    return values.length ? niceTicks(Math.min(...values), Math.max(...values)) : [];
  }, [series, showObserved, showForecast]);

  const renderDot = (props: { cx?: number; cy?: number; payload?: ComparisonPoint; value?: unknown }) => {
    const { cx, cy, payload } = props;
    if (typeof cx !== "number" || typeof cy !== "number" || !payload || payload.observed_c === null) return <g key={`none-${payload?.iso ?? cx}`} />;
    if (payload.timeMs === latestMs) {
      return (
        <g key={`latest-${payload.iso}`}>
          {/* Keyed by report time, so the ring plays once per new report rather than on every re-render. */}
          <circle className="obs-halo" cx={cx} cy={cy} r={5} fill="var(--obs-color)" />
          <circle cx={cx} cy={cy} r={4.75} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={2} />
        </g>
      );
    }
    return <circle key={`obs-${payload.iso}`} cx={cx} cy={cy} r={2.6} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={1} />;
  };

  return (
    <ChartFrame label={label} motionKey={`${showObserved}-${showForecast}`} className={className} revealId={revealId}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 22, right: 14, left: -4, bottom: 0 }} accessibilityLayer={false}>
          <CartesianGrid {...GRID} />
          {nowMs < endMs && (
            <ReferenceArea x1={Math.max(nowMs, startMs)} x2={endMs} fill="var(--chart-future)" fillOpacity={1} ifOverflow="hidden"
              label={{ value: "Model only", position: "insideTopLeft", fill: "var(--text-3)", fontSize: 11, dx: 6, dy: -18 }} />
          )}
          <XAxis dataKey="timeMs" type="number" scale="time" domain={[startMs, endMs]} ticks={ticks} tickFormatter={(ms: number) => formatTimeTick(ms, step)}
            minTickGap={24} tickMargin={8} tickLine={false} axisLine={AXIS_LINE} tick={AXIS_TICK} />
          <YAxis width={44} unit="°C" tickLine={false} axisLine={false} tick={AXIS_TICK}
            ticks={yTicks.length ? yTicks : undefined} domain={yTicks.length ? [yTicks[0], yTicks[yTicks.length - 1]] : ["auto", "auto"]} />
          <Tooltip {...TOOLTIP} content={<PairTooltip series={series} nowMs={nowMs} showObserved={showObserved} showForecast={showForecast} />} />
          {nowMs >= startMs && nowMs <= endMs && (
            <ReferenceLine x={nowMs} stroke="var(--border-strong)" strokeDasharray="4 4"
              label={{ value: "Now", position: "insideTopRight", fill: "var(--text-3)", fontSize: 11, dx: -4, dy: -18 }} />
          )}
          {showForecast && (
            <Line type="monotone" dataKey="forecast_c" name="Open-Meteo model" stroke="var(--fc-color)" strokeWidth={2} strokeDasharray="6 4"
              dot={false} activeDot={{ r: 4, fill: "var(--surface)", stroke: "var(--fc-color)", strokeWidth: 2 }} connectNulls isAnimationActive={false} />
          )}
          {showObserved && keys.map((key) => (
            <Line key={key} type="linear" dataKey={key} name="Kathmandu Airport (VNKT)" stroke="var(--obs-color)" strokeWidth={2.25}
              dot={renderDot} activeDot={{ r: 5, fill: "var(--obs-color)", stroke: "var(--surface)", strokeWidth: 2 }}
              connectNulls legendType="none" isAnimationActive={false} />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
