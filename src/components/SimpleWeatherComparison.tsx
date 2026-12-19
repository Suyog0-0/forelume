import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso } from "../simpleComparison";
import { formatTempPrecise } from "../weatherTruth";
import { isNight } from "../solar";
import { formatNpt, formatNptDetailed } from "../time";
import { weatherCondition } from "../weather";
import AgreementMetric from "./ui/AgreementMetric";
import ObsForecastChart from "./charts/ObsForecastChart";
import LegendSwatch from "./charts/LegendSwatch";
import ChartFrame from "./ui/ChartFrame";
import { AXIS_LINE, AXIS_TICK, GRID, TOOLTIP } from "./charts/chartStyle";
import { formatTimeTick, nptHourTicks, tickStepHours } from "../chartTime";
import { MetricIcon, StatusIcon } from "./icons/AppIcon";
import WeatherIcon from "./icons/WeatherIcon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";

type HubMetric = "temperature_comparison" | "precipitation_probability" | "precipitation" | "wind_speed_10m";
type InspectSource = "obs" | "fc" | "all" | null;

const HUB_METRICS: Array<{ value: HubMetric; label: string; unit: string }> = [
  { value: "temperature_comparison", label: "Temperature", unit: "°C" },
  { value: "precipitation_probability", label: "Rain chance", unit: "%" },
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
  return new Date(parseNptIso(value)).toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu",
    hour: "2-digit",
    minute: "2-digit",
  });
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
  const [expanded, setExpanded] = useState<InspectSource>(null);

  const comparison = useMemo(() => buildSimpleComparison(weather, now), [weather, now]);
  const { series, latestObs, forecastInfo, currentDiff, consistency, latestObsIso } = comparison;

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
      timeMs: ms,
      time,
      value: n(values[index]),
    }));
  }, [weather, metric, forecastHours]);

  const secondaryRange = useMemo(() => {
    const start = secondaryChartData[0]?.timeMs ?? 0;
    const end = secondaryChartData.at(-1)?.timeMs ?? 0;
    const step = tickStepHours(end - start);
    return { start, end, step, ticks: nptHourTicks(start, end, step) };
  }, [secondaryChartData]);
  const activeMetric = HUB_METRICS.find((m) => m.value === metric) ?? HUB_METRICS[0];

  const obsAvailable = Boolean(latestObs && latestObs.temp_c !== null);
  const obsStale = Boolean(latestObs && latestObs.age_minutes > 90);
  const obsTemporarilyUnavailable = weather.station_report.status === "unavailable" && obsAvailable;
  const fcAvailable = currentDiff ? true : forecastInfo.temp_c !== null;
  const fcStale = forecastInfo.retrieval_age_minutes > 240;

  const displayedObsTemp = currentDiff ? currentDiff.obs_temp_c : latestObs?.temp_c ?? null;
  const displayedFcTemp = currentDiff ? currentDiff.forecast_temp_c : forecastInfo.temp_c;
  const diffDir: "warmer" | "cooler" | "equal" | "unavailable" = !currentDiff
    ? "unavailable"
    : Math.abs(currentDiff.diff_c) < 0.1
      ? "equal"
      : currentDiff.diff_c > 0
        ? "warmer"
        : "cooler";

  const timeGapLabel = (() => {
    if (!currentDiff) return null;
    const deltaMin = Math.round((Date.parse(currentDiff.forecast_time) - Date.parse(currentDiff.obs_time)) / 60_000);
    if (Math.abs(deltaMin) <= 2) return "Timestamps aligned";
    return deltaMin > 0
      ? `Observation was ${deltaMin} min earlier than forecast hour`
      : `Observation is ${Math.abs(deltaMin)} min newer than forecast hour`;
  })();

  const toggleSource = (source: "obs" | "fc" | "all") => {
    setExpanded((cur) => (cur === source ? null : source));
  };

  return (
    <Panel
      id="weather-data-comparison"
      className="sw-comparison-panel"
      title="Airport vs Open-Meteo"
      actions={
        <div className="report-actions">
          {latestObs && (
            <StatusBadge tone={obsTemporarilyUnavailable ? "warn" : latestObs.freshness.tone} title={`Observed ${formatNptDetailed(latestObs.report_time)} NPT`}>
              {obsTemporarilyUnavailable ? "Last reading retained" : `Airport: ${formatRelativeMinutes(latestObs.age_minutes, "Just reported")}`}
            </StatusBadge>
          )}
          <RefreshControl
            refreshing={reportRefreshing}
            onRefresh={onRefreshReport}
            lastUpdatedAt={latestObs?.retrieved_at ?? forecastInfo.retrieved_at}
            error={reportRefreshError}
            compact
          />
        </div>
      }
    >
      {/* Source Comparison Cards */}
      <div className="sw-calm-compare">
        <div className="sw-calm-grid">
          <button
            type="button"
            className={`sw-source-btn is-obs${expanded === "obs" ? " is-expanded" : ""}`}
            aria-expanded={expanded === "obs"}
            onClick={() => toggleSource("obs")}
          >
            <div className="sw-source-btn-head">
              <span className="sw-source-pill-dot is-obs" aria-hidden="true" />
              <span className="sw-source-btn-title">Kathmandu Airport</span>
              <MetricIcon name="chevron-down" size={14} className="sw-disclosure-chevron" />
            </div>
            <strong className="sw-source-btn-temp">
              {displayedObsTemp !== null ? formatTempPrecise(displayedObsTemp) : reportRefreshing ? "…" : "Unavailable"}
            </strong>
            <span className="sw-source-btn-sub">
              {obsAvailable ? `Actual observation · ${formatRelativeMinutes(latestObs!.age_minutes, "Just now")}` : "No recent station reading"}
            </span>
          </button>

          <div className="sw-calm-delta" aria-live="polite">
            {currentDiff ? (
              <div className={`sw-calm-delta-pill is-${diffDir}`}>
                {diffDir === "warmer" && <MetricIcon name="trending-up" size={16} />}
                {diffDir === "cooler" && <MetricIcon name="trending-down" size={16} />}
                <div className="sw-calm-delta-copy">
                  <strong>
                    {diffDir === "equal" ? "0.0°C difference" : `${currentDiff.abs_diff_c.toFixed(1)}°C difference`}
                  </strong>
                  <span>
                    {diffDir === "equal" ? "Sources match" : diffDir === "warmer" ? "Forecast warmer" : "Forecast cooler"}
                  </span>
                </div>
              </div>
            ) : (
              <div className="sw-calm-delta-pill is-unavailable">
                <strong>—</strong>
                <span>{!obsAvailable || !fcAvailable ? "Waiting for source" : "Not time-aligned"}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`sw-source-btn is-fc${expanded === "fc" ? " is-expanded" : ""}`}
            aria-expanded={expanded === "fc"}
            onClick={() => toggleSource("fc")}
          >
            <div className="sw-source-btn-head">
              <span className="sw-source-pill-dot is-fc" aria-hidden="true" />
              <span className="sw-source-btn-title">Open-Meteo</span>
              <MetricIcon name="chevron-down" size={14} className="sw-disclosure-chevron" />
            </div>
            <strong className="sw-source-btn-temp">
              {displayedFcTemp !== null ? formatTempPrecise(displayedFcTemp) : "Unavailable"}
            </strong>
            <span className="sw-source-btn-sub">
              {fcAvailable ? (fcStale ? "Forecast · Delayed" : "Forecast · Available") : "Forecast unavailable"}
            </span>
          </button>
        </div>

        <div className="sw-calm-foot">
          <span className="sw-calm-meta-line">
            {consistency.within_2c_pct !== null
              ? `24h agreement: ${consistency.within_2c_pct}% within ±2°C (${consistency.matched_count} matched hrs)`
              : "Tap either source to inspect timestamps and freshness."}
          </span>
          <button
            type="button"
            className="sw-details-toggle"
            aria-expanded={expanded !== null}
            onClick={() => toggleSource(expanded ? expanded : "all")}
          >
            <span>{expanded ? "Hide details" : "Inspect timestamps"}</span>
            <MetricIcon name="chevron-down" size={13} className={expanded ? "is-rotated" : undefined} />
          </button>
        </div>
      </div>

      {/* Expanded source details drawer */}
      {expanded !== null && (
        <div className="sw-source-drawer" role="region" aria-label="Source timestamp and freshness details">
          <div className="sw-drawer-grid">
            {(expanded === "obs" || expanded === "all") && (
              <div className="sw-drawer-block">
                <div className="sw-drawer-title">
                  <span className="sw-source-pill-dot is-obs" aria-hidden="true" />
                  <strong>Kathmandu Airport (VNKT)</strong>
                  <StatusBadge tone={latestObs?.freshness.tone ?? "neutral"}>
                    {latestObs?.freshness.label ?? "Unavailable"}
                  </StatusBadge>
                </div>
                <dl className="sw-drawer-dl">
                  <div>
                    <dt>Observation time</dt>
                    <dd>{latestObs ? `${formatNptDetailed(latestObs.report_time)} NPT` : "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>Classification</dt>
                    <dd>{latestObs?.source === "awc-live" ? "Direct METAR report" : "Archive station report"}</dd>
                  </div>
                  <div>
                    <dt>Retrieved by Forelume</dt>
                    <dd>{latestObs?.retrieved_at ? `${formatNptDetailed(latestObs.retrieved_at)} NPT` : "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>Timezone</dt>
                    <dd>Asia/Kathmandu (NPT)</dd>
                  </div>
                </dl>
              </div>
            )}

            {(expanded === "fc" || expanded === "all") && (
              <div className="sw-drawer-block">
                <div className="sw-drawer-title">
                  <span className="sw-source-pill-dot is-fc" aria-hidden="true" />
                  <strong>Open-Meteo Forecast</strong>
                  <StatusBadge tone={fcStale ? "warn" : "accent"}>fcStale ? "Delayed" : "Available"</StatusBadge>
                </div>
                <dl className="sw-drawer-dl">
                  <div>
                    <dt>Forecast valid time</dt>
                    <dd>
                      {currentDiff
                        ? `${formatNptDetailed(currentDiff.forecast_time)} NPT`
                        : forecastInfo.valid_time
                            ? `${formatNptDetailed(forecastInfo.valid_time)} NPT`
                            : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt>Classification</dt>
                    <dd>Hourly weather model blend</dd>
                  </div>
                  <div>
                    <dt>Retrieved by Forelume</dt>
                    <dd>{formatNptDetailed(forecastInfo.retrieved_at)} NPT</dd>
                  </div>
                  <div>
                    <dt>Model update clock</dt>
                    <dd>Omitted by blended feed</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <div className="sw-drawer-bottom">
            <div className="sw-drawer-note">
              <StatusIcon name="info" size={14} />
              <span>{timeGapLabel ?? "Forecast valid time and station observation time are tracked separately."}</span>
            </div>
            <AgreementMetric
              within2cPct={consistency.within_2c_pct}
              typicalDiffC={consistency.mean_abs_diff_c}
              matchedCount={consistency.matched_count}
              compact
            />
          </div>
        </div>
      )}

      {obsStale && latestObs && (
        <p className="sw-stale-callout">
          <StatusIcon name="alert" size={15} />
          Airport report is from {formatRelativeMinutes(latestObs.age_minutes)} and may not reflect current conditions.
        </p>
      )}

      {/* Hourly Forecast & Comparison Chart */}
      <div className="sw-comp-chart-head">
        <div className="simple-chart-controls" role="group" aria-label="Chart metric">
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
              <LegendSwatch kind="obs" />
              Kathmandu Airport
            </button>
            <button
              type="button"
              className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
              aria-pressed={showForecast}
              onClick={() => setShowForecast((v) => !v)}
            >
              <LegendSwatch kind="fc" />
              Open-Meteo model
            </button>
          </div>
        )}

        {metric !== "temperature_comparison" && (
          <p className="sw-comp-legend-note">
            <LegendSwatch kind="fc" /> Open-Meteo model only · the airport report has no hourly {activeMetric.label.toLowerCase()} series here
          </p>
        )}
      </div>

      {metric === "temperature_comparison" ? (
        series.length > 0 ? (
          <ObsForecastChart
            series={series}
            nowMs={now}
            latestObsIso={latestObsIso}
            showObserved={showObserved}
            showForecast={showForecast}
            className="sw-comp-chart-wrap"
            revealId="simple-temperature"
            label="Temperature chart: Kathmandu Airport reports up to now as dots, and the Open-Meteo model as a dashed line for the past and coming hours, Nepal time. Breaks in the airport line are missing reports."
          />
        ) : (
          <Skeleton height={270} label="Loading temperature comparison graph" />
        )
      ) : (
        secondaryChartData.length > 0 ? (
          <ChartFrame
            className="sw-comp-chart-wrap"
            motionKey={metric}
            revealId="simple-hourly"
            label={`${activeMetric.label} for the next ${secondaryChartData.length} hours from the Open-Meteo model, Nepal time${metric === "precipitation" ? ", one bar per hour" : ""}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={secondaryChartData} margin={{ top: 14, right: 14, left: -4, bottom: 0 }} accessibilityLayer={false}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="timeMs" type="number" scale="time" domain={[secondaryRange.start, secondaryRange.end]} ticks={secondaryRange.ticks}
                  tickFormatter={(ms: number) => formatTimeTick(ms, secondaryRange.step)} minTickGap={24} tickMargin={8} tickLine={false} axisLine={AXIS_LINE} tick={AXIS_TICK}
                  padding={metric === "precipitation" ? { left: 12, right: 12 } : undefined} />
                <YAxis width={46} unit={activeMetric.unit === "%" ? "%" : ` ${activeMetric.unit}`} tickLine={false} axisLine={false} tick={AXIS_TICK}
                  domain={metric === "precipitation_probability" ? [0, 100] : [0, "auto"]} />
                <Tooltip {...TOOLTIP} cursor={metric === "precipitation" ? { fill: "var(--surface-2)" } : TOOLTIP.cursor}
                  labelFormatter={(ms) => `${formatNpt(new Date(Number(ms)).toISOString())} NPT · model`}
                  formatter={(value) => [value === null || value === undefined ? "Unavailable" : `${Number(value).toFixed(metric === "precipitation" ? 1 : 0)} ${activeMetric.unit}`, activeMetric.label]} />
                {metric === "precipitation" ? (
                  // Rainfall is an hourly total, so each hour is a bar rather than a smoothed curve.
                  <Bar dataKey="value" name={activeMetric.label} fill="var(--fc-color)" fillOpacity={0.75} radius={[2, 2, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                ) : (
                  <Line dataKey="value" name={activeMetric.label} type="monotone" stroke="var(--fc-color)" strokeWidth={2} strokeDasharray="6 4" dot={false}
                    activeDot={{ r: 4, fill: "var(--surface)", stroke: "var(--fc-color)", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </ChartFrame>
        ) : (
          <Notice title="No hourly model data">Open-Meteo did not return this measurement for the coming hours.</Notice>
        )
      )}

      {/* Compact Hourly Strip */}
      {forecastHours.length > 0 && (
        <div className="sw-hub-hours-wrap">
          <div className="simple-hours" aria-label="Next 24 hours forecast">
            {forecastHours.map(({ time, index }, idx) => {
              const condition = weatherCondition(weather.forecast.hourly.weather_code?.[index]);
              const chance = n(weather.forecast.hourly.precipitation_probability?.[index]);
              return (
                <article className={`simple-hour${idx === 0 ? " is-now" : ""}`} key={time}>
                  <time dateTime={time}>{hourCardLabel(time, idx)}</time>
                  <span className="wx-mini-badge" data-wx-tone={condition.tone}>
                    <WeatherIcon condition={condition.icon} size={18} label={condition.label} night={isNight(new Date(parseNptIso(time)), weather.location.latitude, weather.location.longitude)} />
                  </span>
                  <strong>{tempLabel(weather.forecast.hourly.temperature_2m?.[index])}</strong>
                  <span className="hour-condition" data-wx-tone={condition.tone}>{condition.label}</span>
                  {chance !== null && (
                    <span className="hour-rain">
                      <MetricIcon name="droplet" size={11} />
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