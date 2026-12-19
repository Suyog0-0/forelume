import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AnalysisStation, Variable } from "../contracts";
import { modelName, seriesName, stationName } from "../displayNames";
import { formatNpt } from "../time";
import { useMemo } from "react";
import { withGapBreaks } from "../chartGaps";
import { formatTimeTick, nptHourTicks, tickStepHours } from "../chartTime";
import { niceTicks } from "../chartScale";
import ChartFrame from "./ui/ChartFrame";
import { AXIS_LINE, AXIS_TICK, GRID, TOOLTIP } from "./charts/chartStyle";

type Mode = "history" | "forecast" | "locations";

interface ForecastTooltipPayload {
  dataKey?: string | number;
  value?: number | string | null;
  name?: string;
  stroke?: string;
  color?: string;
  payload?: Record<string, string | number | null>;
}

function ForecastTooltip({ active, payload, unit }: { active?: boolean; payload?: ForecastTooltipPayload[]; unit: string }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row || typeof row.t !== "string") return null;
  const observationTime = typeof row._actual_t === "string" ? row._actual_t : null;
  const issuedAt = typeof row._issued_at === "string" ? row._issued_at : null;
  const actual = typeof row._actual_value === "number" ? row._actual_value : null;
  const forecast = typeof row._forecast_value === "number" ? row._forecast_value : null;
  const source = typeof row._source_label === "string" ? row._source_label : "Open-Meteo forecast";
  const station = typeof row._station_label === "string" ? row._station_label : "Station observation";
  const difference = actual !== null && forecast !== null ? actual - forecast : null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">Forecast valid {formatNpt(row._valid_t as string || row.t)} NPT</p>
      <p className="forecast-tooltip-meta">
        {issuedAt ? `Model issued ${formatNpt(issuedAt)} NPT` : "Issue time unavailable"}
        {typeof row._lead_hours === "number" ? ` · ${row._lead_hours} h lead` : ""}
      </p>
      <div className="chart-tooltip-row">
        <span><i style={{ background: "var(--series-1)" }} aria-hidden="true" />{source}</span>
        <strong>{forecast === null ? "Unavailable" : `${forecast.toFixed(1)} ${unit}`}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span><i style={{ background: "var(--series-obs)" }} aria-hidden="true" />{station}</span>
        <strong>{actual === null ? "No report within 30 min" : `${actual.toFixed(1)} ${unit}`}</strong>
      </div>
      <p className="forecast-tooltip-meta">
        {observationTime ? `Observed ${formatNpt(observationTime)} NPT` : "Observation not time-aligned"}
        {difference !== null ? ` · Difference ${difference > 0 ? "+" : ""}${difference.toFixed(1)} ${unit} (observed − forecast)` : ""}
      </p>
    </div>
  );
}

// Observations arrive every 30 min; more than 90 min between points is missing data, drawn as a break.
const MAX_GAP_MS = 90 * 60_000;
// A real time axis, so missing days take up their true width instead of collapsing.
const timeMs = (row: { t?: unknown }) => (typeof row.t === "string" ? Date.parse(row.t) : Number.NaN);
const colors = ["var(--obs-color)", "var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const observedKey = (icao: string) => `${icao}__observed`;
const forecastKey = (icao: string, model: string) => `${icao}__${model}__forecast`;

interface WeatherWorkspaceChartProps {
  chart: Array<Record<string, string | number | null>>;
  mode: Mode;
  variable: Variable;
  label: string;
  unit: string;
  effectiveModel: string;
  selected: string[];
  seriesNames: string[];
  stations: AnalysisStation[];
}

export default function WeatherWorkspaceChart({
  chart,
  mode,
  label,
  unit,
  effectiveModel,
  selected,
  seriesNames,
  stations,
}: WeatherWorkspaceChartProps) {
  const rows = useMemo(() => withGapBreaks(chart, MAX_GAP_MS), [chart]);
  const axis = useMemo(() => {
    const times = chart.map(timeMs).filter(Number.isFinite);
    const start = times.length ? Math.min(...times) : 0;
    const end = times.length ? Math.max(...times) : 0;
    const keys = mode === "forecast" ? selected.flatMap((icao) => [observedKey(icao), forecastKey(icao, effectiveModel)]) : seriesNames;
    const values = chart.flatMap((row) => keys.map((key) => row[key])).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const step = tickStepHours(end - start);
    return { start, end, step, ticks: nptHourTicks(start, end, step), yTicks: values.length ? niceTicks(Math.min(...values), Math.max(...values)) : [] };
  }, [chart, mode, selected, effectiveModel, seriesNames]);
  // Same identity → no motion; a new measurement, window or series set crossfades (never morphs).
  const motionKey = `${mode}|${label}|${effectiveModel}|${selected.join()}|${seriesNames.join()}|${axis.start}|${axis.end}`;
  return (
    <>
      <p className="chart-caption">
        {label} <span>in {unit} · {mode === "forecast" ? `Open-Meteo ${modelName(effectiveModel)} forecast and time-matched station observations · Nepal time` : "Observed conditions · Nepal time"}</span>
      </p>
      <ChartFrame motionKey={motionKey} label={`${label} line chart for the selected period, Nepal time; gaps mark missing readings`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ left: 0, right: 10, top: 8, bottom: 0 }} accessibilityLayer={false}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey={timeMs} type="number" scale="time" domain={[axis.start, axis.end]} ticks={axis.ticks} tickFormatter={(ms: number) => formatTimeTick(ms, axis.step)} minTickGap={28} tickMargin={8} tickLine={false} axisLine={AXIS_LINE} tick={AXIS_TICK} />
            <YAxis width={46} tickMargin={4} tickLine={false} axisLine={false} tick={AXIS_TICK} unit={unit}
              ticks={axis.yTicks.length ? axis.yTicks : undefined} domain={axis.yTicks.length ? [axis.yTicks[0], axis.yTicks[axis.yTicks.length - 1]] : ["auto", "auto"]} />
            <Tooltip
              {...TOOLTIP}
              content={mode === "forecast" ? <ForecastTooltip unit={unit} /> : undefined}
              labelFormatter={(value) => `${formatNpt(new Date(Number(value)).toISOString())} Nepal time`}
              formatter={(value, name) => [value == null ? "No observation" : `${Number(value).toFixed(1)} ${unit}`, typeof name === "string" ? seriesName(name, stations) : name]}
            />
            {mode === "forecast"
              ? selected.map((icao) => (
                  <Line
                    key={observedKey(icao)}
                    dataKey={observedKey(icao)}
                    name={`Observations · ${stationName(icao, stations.find((station) => station.icao === icao)?.name)}`}
                    stroke={colors[0]}
                    strokeWidth={2.25}
                    activeDot={{ r: 4 }}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))
              : seriesNames.map((name, index) => (
                  <Line
                    key={name}
                    dataKey={name}
                    name={seriesName(name, stations)}
                    stroke={colors[index % colors.length]}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
            {mode === "forecast" && selected.map((icao, index) => (
              <Line
                key={forecastKey(icao, effectiveModel)}
                dataKey={forecastKey(icao, effectiveModel)}
                name={`Open-Meteo · ${modelName(effectiveModel)} · ${stationName(icao, stations.find((station) => station.icao === icao)?.name)}`}
                stroke={colors[(index + 1) % colors.length]}
                strokeDasharray="6 4"
                strokeWidth={2}
                activeDot={{ r: 4 }}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </ChartFrame>
      <ul className="chart-legend" aria-label="Comparison chart series">
        {mode === "forecast"
          ? selected.map((icao) => (
              <li key={`obs-${icao}`}>
                <svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="20" y2="4" stroke={colors[0]} strokeWidth="2" />
                </svg>
                Station observation · {stationName(icao, stations.find((station) => station.icao === icao)?.name)}
              </li>
            ))
          : seriesNames.map((name, index) => (
              <li key={name}>
                <svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
                  <line x1="0" y1="4" x2="20" y2="4" stroke={colors[index % colors.length]} strokeWidth="2" />
                </svg>
                {seriesName(name, stations)}
              </li>
            ))}
        {mode === "forecast" && selected.map((icao, index) => (
          <li key={`fc-${icao}`}>
            <svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
              <line x1="0" y1="4" x2="20" y2="4" stroke={colors[(index + 1) % colors.length]} strokeWidth="2" strokeDasharray="6 4" />
            </svg>
            Open-Meteo · {modelName(effectiveModel)} · {stationName(icao, stations.find((station) => station.icao === icao)?.name)}
          </li>
        ))}
        {rows.length > chart.length && <li className="legend-note">Breaks in a line are periods with no stored reports; they are never filled in.</li>}
      </ul>
    </>
  );
}
