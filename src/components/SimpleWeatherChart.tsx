import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type SimpleWeatherMetric = "temperature_2m" | "precipitation_probability" | "precipitation" | "wind_speed_10m";

export interface SimpleWeatherChartPoint {
  time: string;
  value: number | null;
}

interface SimpleWeatherChartProps {
  data: SimpleWeatherChartPoint[];
  metric: SimpleWeatherMetric;
  label: string;
  unit: string;
  hourLabel: (value: unknown) => string;
}

export default function SimpleWeatherChart({ data, metric, label, unit, hourLabel }: SimpleWeatherChartProps) {
  return (
    <div className="simple-trend">
      <div className="trend-label">{label} · {unit}</div>
      <div className="simple-chart-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="time" tickFormatter={hourLabel} minTickGap={40} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
            <YAxis
              width={46}
              unit={unit}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
              domain={metric === "precipitation_probability" ? [0, 100] : metric === "temperature_2m" ? ["auto", "auto"] : [0, "auto"]}
            />
            <Tooltip
              labelFormatter={(time) => `${hourLabel(time)} Nepal time`}
              formatter={(value) => [value === null ? "Unavailable" : `${Number(value).toFixed(1)} ${unit}`, label]}
            />
            <ReferenceLine y={0} stroke="var(--chart-grid)" />
            {metric === "precipitation" ? (
              <Area
                dataKey="value"
                name="Rainfall"
                type="monotone"
                stroke="var(--series-1)"
                strokeWidth={2}
                fill="var(--series-1)"
                fillOpacity={0.16}
                activeDot={{ r: 3.5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ) : (
              <Line
                dataKey="value"
                name={label}
                stroke="var(--series-1)"
                strokeWidth={2.25}
                dot={false}
                activeDot={{ r: 3.5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
