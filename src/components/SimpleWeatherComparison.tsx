import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso, type ComparisonPoint } from "../simpleComparison";
import { formatNpt, formatNptDetailed } from "../time";
import { weatherCondition } from "../weather";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";

type HubMetric = "temperature_comparison" | "precipitation_probability" | "precipitation" | "wind_speed_10m";

const HUB_METRICS: Array<{ value: HubMetric; label: string; unit: string }> = [
  { value: "temperature_comparison", label: "Temperature · Sources", unit: "°C" },
  { value: "precipitation_probability", label: "Chance of rain", unit: "%" },
  { value: "precipitation", label: "Rainfall", unit: "mm" },
  { value: "wind_speed_10m", label: "Wind speed", unit: "km/h" },
];

interface SimpleWeatherComparisonProps {
  weather: NepalWeatherResponse;
  now: number;
  reportRefreshing: boolean;
  reportRefreshError: string;
  onRefreshReport: () => void;
}

const n = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const tempLabel = (value: unknown) => (n(value) === null ? "—" : `${Math.round(n(value)!)}°`);
const hourCardLabel = (value: unknown, index: number) => {
  if (typeof value !== "string") return "—";
  if (index === 0) return "Now";
  return new Date(parseNptIso(value)).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });
};

function ComparisonTooltip({ active, payload, nowMs }: { active?: boolean; payload?: Array<{ payload?: ComparisonPoint }>; nowMs: number }) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const obsAge = point.observed_iso ? Math.max(0, Math.round((nowMs - Date.parse(point.observed_iso)) / 60_000)) : null;

  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(point.iso)} NPT <span>· {point.is_future ? "Upcoming forecast" : "Recent / observed"}</span>
      </p>
      {point.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--obs-color)" }} aria-hidden="true" />Airport observation</span>
          <strong>{point.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {point.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--fc-color)" }} aria-hidden="true" />Weather forecast</span>
          <strong>{point.forecast_c.toFixed(1)} °C</strong>
        </div>
      )}
      {point.observed_c !== null && point.forecast_c !== null && (
        <p className="forecast-tooltip-meta">
          Difference: {(point.forecast_c - point.observed_c) > 0 ? "+" : ""}{(point.forecast_c - point.observed_c).toFixed(1)} °C (forecast − airport)
        </p>
      )}
      {obsAge !== null && (
        <p className="forecast-tooltip-meta">
          Observed {formatRelativeMinutes(obsAge, "just now")}
          {point.receipt_iso ? ` · Received ${formatNpt(point.receipt_iso)} NPT` : ""}
        </p>
      )}
    </div>
  );
}

const timelinePositionPct = (iso: string | null, nowMs: number, spanHours = 24): number | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const spanMs = spanHours * 3_600_000;
  const clamped = Math.max(nowMs - spanMs, Math.min(nowMs, ms));
  return ((clamped - (nowMs - spanMs)) / spanMs) * 100;
};

export default function SimpleWeatherComparison({
  weather,
  now,
  reportRefreshing,
  reportRefreshError,
  onRefreshReport,
}: SimpleWeatherComparisonProps) {
  const [metric, setMetric] = useState<HubMetric>("temperature_comparison");
  const [showObserved, setShowObserved] = useState(true);
  const [showForecast, setShowForecast] = useState(true);

  const comparison = useMemo(() => buildSimpleComparison(weather, now), [weather, now]);
  const { series, latestObs, forecastInfo, currentDiff, consistency, latestObsIso, nowMarkerIso } = comparison;

  const forecastHours = useMemo(() => {
    const times = weather.forecast.hourly.time ?? [];
    const currentMs = typeof weather.forecast.current.time === "string" ? parseNptIso(weather.forecast.current.time) : Number.NaN;
    return times
      .map((time, index) => ({ time: String(time), ms: parseNptIso(String(time)), index }))
      .filter(({ ms }) => Number.isFinite(ms) && (!Number.isFinite(currentMs) || ms >= currentMs))
      .slice(0, 24);
  }, [weather]);

  const secondaryChartData = useMemo(() => {
    if (metric === "temperature_comparison") return [];
    const values = weather.forecast.hourly[metric] ?? [];
    return forecastHours.map(({ time, ms, index }) => ({
      iso: new Date(ms).toISOString(),
      time,
      value: n(values[index]),
    }));
  }, [weather, metric, forecastHours]);

  const firstIso = series[0]?.iso;
  const obsPosPct = timelinePositionPct(latestObs?.report_time ?? null, now);
  const obsRetrievedPct = timelinePositionPct(latestObs?.retrieved_at ?? null, now);
  const fcRetrievedPct = timelinePositionPct(forecastInfo.retrieved_at, now);
  const activeMetric = HUB_METRICS.find((m) => m.value === metric) ?? HUB_METRICS[0];

  const renderDot = (props: { cx?: number; cy?: number; payload?: ComparisonPoint; index?: number }) => {
    const { cx, cy, payload, index } = props;
    if (typeof cx !== "number" || typeof cy !== "number" || !payload || payload.observed_c === null) return <g key={`empty-${index}`} />;
    if (payload.is_latest_obs) {
      return (
        <g key={`obs-latest-${payload.iso}`}>
          <circle cx={cx} cy={cy} r={8} fill="var(--obs-color)" fillOpacity={0.2} />
          <circle cx={cx} cy={cy} r={4.5} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={2} />
        </g>
      );
    }
    return <circle key={`obs-dot-${payload.iso}`} cx={cx} cy={cy} r={2.4} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={1} />;
  };

  const diffShort = currentDiff
    ? Math.abs(currentDiff.diff_c) < 0.1
      ? "Matches airport"
      : `${currentDiff.abs_diff_c.toFixed(1)}°C ${currentDiff.diff_c > 0 ? "warmer" : "cooler"} in forecast`
    : null;

  const timeGapNote = (() => {
    if (!currentDiff) return null;
    const deltaMin = Math.round((Date.parse(currentDiff.forecast_time) - Date.parse(currentDiff.obs_time)) / 60_000);
    if (Math.abs(deltaMin) <= 2) return "Aligned timestamps";
    return deltaMin > 0
      ? `Airport report is ${deltaMin} min earlier than forecast hour`
      : `Airport report is ${Math.abs(deltaMin)} min newer than forecast hour`;
  })();

  return (
    <Panel
      id="weather-data-comparison"
      className="sw-comparison-panel"
      title="Hourly forecast & source comparison"
      description="Live Kathmandu Airport observations alongside upcoming forecast hours."
      actions={
        <div className="report-actions">
          {latestObs && (
            <StatusBadge tone={latestObs.freshness.tone} title={`Observed ${formatNptDetailed(latestObs.report_time)} NPT`}>
              Airport: {formatRelativeMinutes(latestObs.age_minutes, "Just reported")}
            </StatusBadge>
          )}
          <button
            type="button"
            className="refresh-button"
            onClick={onRefreshReport}
            disabled={reportRefreshing}
            aria-label="Refresh airport report"
          >
            <Icon name="refresh" size={14} />
            {reportRefreshing ? "Checking…" : "Refresh"}
          </button>
        </div>
      }
    >
      {reportRefreshError && (
        <div className="notice-gap">
          <Notice tone="warn" title="Airport report check failed">{reportRefreshError}</Notice>
        </div>
      )}

      {/* Compact Unified Source Freshness & Agreement Strip */}
      <div className="sw-hub-strip">
        <div className="sw-hub-source is-obs" title={latestObs ? `Observed ${formatNptDetailed(latestObs.report_time)} NPT · Last checked ${latestObs.retrieved_at ? formatNptDetailed(latestObs.retrieved_at) : "—"} NPT` : undefined}>
          <span className="sw-hub-dot is-obs" aria-hidden="true" />
          <div className="sw-hub-copy">
            <span className="sw-hub-label">Airport station</span>
            <strong>{latestObs && latestObs.temp_c !== null ? `${latestObs.temp_c}°C` : "—"}</strong>
            <small>
              {latestObs
                ? `${formatRelativeMinutes(latestObs.age_minutes, "Just reported")} · Checked ${formatRelativeMinutes(latestObs.retrieval_age_minutes, "just now")}`
                : reportRefreshing ? "Checking station…" : "Unavailable"}
            </small>
          </div>
        </div>

        <div className="sw-hub-source is-fc" title={`Forecast for ${forecastInfo.valid_time ? formatNptDetailed(forecastInfo.valid_time) : "—"} NPT · Retrieved ${formatNptDetailed(forecastInfo.retrieved_at)} NPT (blended feed omits model-run timestamp)`}>
          <span className="sw-hub-dot is-fc" aria-hidden="true" />
          <div className="sw-hub-copy">
            <span className="sw-hub-label">Open-Meteo</span>
            <strong>{forecastInfo.temp_c !== null ? `${Math.round(forecastInfo.temp_c)}°C` : "—"}</strong>
            <small>
              {forecastInfo.valid_time ? `${formatNpt(forecastInfo.valid_time)} NPT` : "Forecast"} · Retrieved {formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "just now")}
            </small>
          </div>
        </div>

        <div className="sw-hub-summary">
          <div className="sw-hub-metric">
            <span>Difference</span>
            <strong>{diffShort ?? "Not comparable yet"}</strong>
            <small>{timeGapNote ?? "Needs aligned observation & forecast"}</small>
          </div>
          {consistency.mean_abs_diff_c !== null && (
            <div className="sw-hub-metric">
              <span>24h agreement</span>
              <strong>±{consistency.mean_abs_diff_c.toFixed(1)}°C typical</strong>
              <small>
                {consistency.within_2c_pct !== null ? `${consistency.within_2c_pct}% within 2°C · ` : ""}
                {consistency.matched_count} matched hrs
              </small>
            </div>
          )}
        </div>
      </div>

      {/* Compact Visual Freshness Timeline */}
      <div className="sw-hub-timeline" aria-label="Source recency over the last 24 hours">
        <div className="sw-hub-tl-row">
          <span className="sw-hub-tl-name">Airport report</span>
          <div className="sw-timeline-bar" title={latestObs ? `Observed ${formatNptDetailed(latestObs.report_time)} NPT` : "Unavailable"}>
            {obsPosPct !== null && (
              <>
                <span className="sw-timeline-span is-obs" style={{ left: `${obsPosPct}%`, width: `${Math.max(1, 100 - obsPosPct)}%` }} />
                <span className="sw-timeline-dot is-obs" style={{ left: `${obsPosPct}%` }} />
              </>
            )}
            {obsRetrievedPct !== null && <span className="sw-timeline-tick" style={{ left: `${obsRetrievedPct}%` }} />}
            <span className="sw-timeline-now" />
          </div>
          <span className="sw-hub-tl-age">{latestObs ? formatRelativeMinutes(latestObs.age_minutes, "Now") : "—"}</span>
        </div>
        <div className="sw-hub-tl-row">
          <span className="sw-hub-tl-name">Last checked</span>
          <div className="sw-timeline-bar" title={`Forecast retrieved ${formatNptDetailed(forecastInfo.retrieved_at)} NPT (model update time not published by blended feed)`}>
            {fcRetrievedPct !== null && (
              <>
                <span className="sw-timeline-span is-fc" style={{ left: `${fcRetrievedPct}%`, width: `${Math.max(1, 100 - fcRetrievedPct)}%` }} />
                <span className="sw-timeline-dot is-fc" style={{ left: `${fcRetrievedPct}%` }} />
              </>
            )}
            <span className="sw-timeline-now" />
          </div>
          <span className="sw-hub-tl-age">{formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "Now")}</span>
        </div>
      </div>

      {latestObs && latestObs.age_minutes > 90 && (
        <p className="sw-stale-callout">
          <Icon name="alert" size={15} />
          Airport report is from {formatRelativeMinutes(latestObs.age_minutes)} and may not reflect current conditions.
        </p>
      )}

      {/* Unified Graph Controls */}
      <div className="sw-comp-chart-head">
        <div className="simple-chart-controls" role="group" aria-label="Chart view">
          {HUB_METRICS.map((item) => (
            <button key={item.value} type="button" aria-pressed={metric === item.value} onClick={() => setMetric(item.value)}>
              {item.label}
            </button>
          ))}
        </div>

        {metric === "temperature_comparison" && (
          <div className="sw-comp-legend" role="group" aria-label="Toggle sources on graph">
            <button
              type="button"
              className={`sw-legend-pill${showObserved ? " is-active is-obs" : ""}`}
              aria-pressed={showObserved}
              onClick={() => setShowObserved((v) => !v)}
            >
              <span className="sw-legend-dot is-obs" aria-hidden="true" />
              Airport observation
            </button>
            <button
              type="button"
              className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
              aria-pressed={showForecast}
              onClick={() => setShowForecast((v) => !v)}
            >
              <span className="sw-legend-dash is-fc" aria-hidden="true" />
              Weather forecast
            </button>
          </div>
        )}
      </div>

      {/* Unified Interactive Chart */}
      {metric === "temperature_comparison" ? (
        series.length > 0 ? (
          <div className="sw-comp-chart-scroll">
            <div className="sw-comp-chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 14, right: 16, left: -4, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  {firstIso && nowMarkerIso && <ReferenceArea x1={firstIso} x2={nowMarkerIso} fill="var(--obs-tint)" fillOpacity={1} />}
                  <XAxis
                    dataKey="iso"
                    tickFormatter={(v) => formatNpt(String(v))}
                    minTickGap={64}
                    tickMargin={8}
                    tickLine={false}
                    axisLine={{ stroke: "var(--chart-grid)" }}
                    tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                  />
                  <YAxis width={44} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} />
                  <Tooltip content={<ComparisonTooltip nowMs={now} />} />
                  {nowMarkerIso && (
                    <ReferenceLine
                      x={nowMarkerIso}
                      stroke="var(--border-strong)"
                      strokeDasharray="4 4"
                      label={{ value: "Now", position: "insideTopLeft", fill: "var(--text-3)", fontSize: 11 }}
                    />
                  )}
                  {latestObsIso && showObserved && (
                    <ReferenceLine x={latestObsIso} stroke="var(--obs-color)" strokeDasharray="2 3" strokeOpacity={0.7} />
                  )}
                  {showForecast && (
                    <Line
                      type="monotone"
                      dataKey="forecast_c"
                      name="Weather forecast"
                      stroke="var(--fc-color)"
                      strokeWidth={2.25}
                      strokeDasharray="6 4"
                      dot={false}
                      activeDot={{ r: 4, fill: "var(--fc-color)", stroke: "var(--surface)", strokeWidth: 2 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}
                  {showObserved && (
                    <Line
                      type="monotone"
                      dataKey="observed_c"
                      name="Airport observation"
                      stroke="var(--obs-color)"
                      strokeWidth={2.5}
                      dot={renderDot}
                      activeDot={{ r: 5, fill: "var(--obs-color)", stroke: "var(--surface)", strokeWidth: 2 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <Skeleton height={270} label="Loading temperature comparison graph" />
        )
      ) : (
        <div className="sw-comp-chart-scroll">
          <div className="sw-comp-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={secondaryChartData} margin={{ top: 14, right: 16, left: -4, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="iso"
                  tickFormatter={(v) => formatNpt(String(v))}
                  minTickGap={64}
                  tickMargin={8}
                  tickLine={false}
                  axisLine={{ stroke: "var(--chart-grid)" }}
                  tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                />
                <YAxis
                  width={46}
                  unit={activeMetric.unit}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                  domain={metric === "precipitation_probability" ? [0, 100] : [0, "auto"]}
                />
                <Tooltip
                  labelFormatter={(v) => `${formatNpt(String(v))} NPT`}
                  formatter={(value) => [value === null ? "Unavailable" : `${Number(value).toFixed(1)} ${activeMetric.unit}`, activeMetric.label]}
                />
                {metric === "precipitation" ? (
                  <Area
                    dataKey="value"
                    name={activeMetric.label}
                    type="monotone"
                    stroke="var(--fc-color)"
                    strokeWidth={2}
                    fill="var(--fc-color)"
                    fillOpacity={0.18}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ) : (
                  <Line
                    dataKey="value"
                    name={activeMetric.label}
                    type="monotone"
                    stroke="var(--fc-color)"
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{ r: 4, fill: "var(--fc-color)", stroke: "var(--surface)", strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Integrated Hourly Forecast Strip */}
      {forecastHours.length > 0 && (
        <div className="sw-hub-hours-wrap">
          <div className="simple-hours" aria-label="Next 24 hours forecast">
            {forecastHours.map(({ time, index }, idx) => {
              const condition = weatherCondition(weather.forecast.hourly.weather_code?.[index]);
              const chance = n(weather.forecast.hourly.precipitation_probability?.[index]);
              return (
                <article className={`simple-hour${idx === 0 ? " is-now" : ""}`} key={time}>
                  <time dateTime={time}>{hourCardLabel(time, idx)}</time>
                  <Icon className="hour-icon" name={condition.icon} size={22} label={condition.label} />
                  <strong>{tempLabel(weather.forecast.hourly.temperature_2m?.[index])}</strong>
                  <span className="hour-condition">{condition.label}</span>
                  {chance !== null && (
                    <span className="hour-rain">
                      <Icon name="droplet" size={11} />
                      {Math.round(chance)}%
                    </span>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </Panel>
  );
}
