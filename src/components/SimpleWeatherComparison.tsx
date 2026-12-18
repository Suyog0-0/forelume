import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso, type ComparisonPoint } from "../simpleComparison";
import { formatTempPrecise } from "../weatherTruth";
import { isNight } from "../solar";
import { formatNpt, formatNptDetailed } from "../time";
import { weatherCondition } from "../weather";
import AgreementMetric from "./ui/AgreementMetric";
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

function ComparisonTooltip({ active, payload, nowMs }: { active?: boolean; payload?: Array<{ payload?: ComparisonPoint }>; nowMs: number }) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const obsAge = point.observed_iso ? Math.max(0, Math.round((nowMs - Date.parse(point.observed_iso)) / 60_000)) : null;
  const observed = point.observed_c;
  const forecast = point.forecast_c;
  const diff = observed !== null && forecast !== null ? Number((forecast - observed).toFixed(1)) : null;

  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(point.iso)} NPT <span>· {point.is_future ? "Forecast period" : "Observed window"}</span>
      </p>
      {point.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-obs-dot" aria-hidden="true" />
          <span>Kathmandu Airport</span>
          <strong>{point.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {point.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-fc-dot" aria-hidden="true" />
          <span>Open-Meteo forecast</span>
          <strong>{point.forecast_c.toFixed(1)} °C</strong>
        </div>
      )}
      {diff !== null && (
        <div className="chart-tooltip-diff">
          <span>Difference</span>
          <strong className={`${diff > 0.05 ? "is-warm" : diff < -0.05 ? "is-cool" : ""}`}>
            {Math.abs(diff) < 0.1 ? "0.0 °C (Matched)" : `${Math.abs(diff).toFixed(1)} °C (${diff > 0 ? "warmer" : "cooler"})`}
          </strong>
        </div>
      )}
      {obsAge !== null && (
        <p className="forecast-tooltip-meta">
          Observed {formatRelativeMinutes(obsAge, "just now")}
        </p>
      )}
    </div>
  );
}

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
  const activeMetric = HUB_METRICS.find((m) => m.value === metric) ?? HUB_METRICS[0];

  const renderDot = (props: { cx?: number; cy?: number; payload?: ComparisonPoint; index?: number }) => {
    const { cx, cy, payload, index } = props;
    if (typeof cx !== "number" || typeof cy !== "number" || !payload || payload.observed_c === null) return <g key={`empty-${index}`} />;
    if (payload.is_latest_obs) {
      return (
        <g key={`obs-latest-${payload.iso}`}>
          <circle cx={cx} cy={cy} r={8.5} fill="var(--obs-color)" fillOpacity={0.2} />
          <circle cx={cx} cy={cy} r={4.8} fill="var(--surface)" stroke="var(--surface)" strokeWidth={2.2} />
        </g>
      );
  }
  return <circle key={`obs-dot-${payload.iso}`} cx={cx} cy={cy} r={2.6} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={1.1} />;
  };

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
              <span className="sw-legend-dot is-obs" aria-hidden="true" />
              Kathmandu Airport (VNKT)
            </button>
            <button
              type="button"
              className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
              aria-pressed={showForecast}
              onClick={() => setShowForecast((v) => !v)}
            >
              <span className="sw-legend-dot is-fc" aria-hidden="true" />
              Open-Meteo forecast
            </button>
          </div>
        )}

        {metric !== "temperature_comparison" && (
          <div className="sw-comp-legend" role="group" aria-label="Toggle series visibility">
            <button type="button" className="sw-legend-pill" aria-pressed="true" onClick={() => {}}>
              <span className="sw-legend-dot is-obs" aria-hidden="true" /> Airport observation
            </button>
            <button type="button" className="sw-legend-pill" aria-pressed="true" onClick={() => {}}>
              <span className="sw-legend-dot is-fc" aria-hidden="true" /> Open-Meteo forecast
            </button>
          </div>
        )}
      </div>

      {metric === "temperature_comparison" ? (
        series.length > 0 ? (
          <div className="sw-comp-chart-scroll">
            <div className="sw-comp-chart-wrap" role="img" aria-label="Temperature chart: airport observations up to now, Open-Meteo forecast for the past and coming hours, Nepal time">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 18, right: 16, left: -4, bottom: 0 }} accessibilityLayer={false}>
                  <defs>
                    <linearGradient id="swForecastFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--fc-color)" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="var(--fc-color)" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  {firstIso && nowMarkerIso && <ReferenceArea x1={firstIso} x2={nowMarkerIso} fill="var(--obs-tint)" fillOpacity={1} />}
                  <XAxis
                    dataKey="iso"
                    tickFormatter={(v) => formatNpt(String(v))}
                    minTickGap={68}
                    tickMargin={8}
                    tickLine={false}
                    axisLine={{ stroke: "var(--chart-grid)" }}
                    tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                  />
                  <YAxis width={44} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }}
                    content={<ComparisonTooltip nowMs={now} />}
                  />
                  {nowMarkerIso && (
                    <ReferenceLine
                      x={nowMarkerIso}
                      stroke="var(--border-strong)"
                      strokeDasharray="4 4"
                      label={{ value: "Now · Forecast ahead", position: "insideTopRight", fill: "var(--text-3)", fontSize: 10 }}
                    />
                  )}
                  {latestObsIso && showObserved && (
                    <ReferenceLine
                      x={latestObsIso}
                      stroke="var(--obs-color)"
                      strokeDasharray="2 3"
                      strokeOpacity={0.75}
                      label={{ value: "Latest report", position: "insideTopLeft", dy: 16, fill: "var(--obs-color)", fontSize: 10 }}
                    />
                  )}
                  {showForecast && (
                    <Area
                      type="monotone"
                      dataKey="forecast_c"
                      name="Open-Meteo forecast"
                      stroke="var(--fc-color)"
                      strokeWidth={2.25}
                      strokeDasharray="6 4"
                      fill="url(#swForecastFill)"
                      dot={false}
                      activeDot={{ r: 4.5, fill: "var(--surface)", stroke: "var(--fc-color)", strokeWidth: 2.5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}
                  {showObserved && (
                    <Line
                      type="monotone"
                      dataKey="observed_c"
                      name="Kathmandu Airport (VNKT)"
                      stroke="var(--obs-color)"
                      strokeWidth={2.75}
                      dot={renderDot}
                      activeDot={{ r: 5.5, fill: "var(--obs-color)", stroke: "var(--surface)", strokeWidth: 2.2 }}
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
          <div className="sw-comp-chart-wrap" role="img" aria-label="Hourly chart of the selected measurement, Nepal time">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={secondaryChartData} margin={{ top: 14, right: 16, left: -4, bottom: 0 }} accessibilityLayer={false}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="iso"
                  tickFormatter={(v) => formatNpt(String(v))}
                  minTickGap={68}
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
                  allowEscapeViewBox={{ x: false, y: false }}
                  wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }}
                  labelFormatter={(v) => `${formatNpt(String(v))} NPT`}
                  formatter={(value) => [value === null ? "Unavailable" : `${Number(value).toFixed(1)} ${activeMetric.label}`, activeMetric.label]}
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