import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso, type ComparisonPoint } from "../simpleComparison";
import { formatNpt, formatNptDetailed } from "../time";
import { weatherCondition } from "../weather";
import AgreementMetric from "./ui/AgreementMetric";
import Icon from "./ui/Icon";
import WeatherIcon from "./icons/WeatherIcon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import SourceTelemetry from "./ui/SourceTelemetry";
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
  const hasBoth = point.observed_c !== null && point.forecast_c !== null;
  const diff = hasBoth ? Number((point.forecast_c! - point.observed_c!).toFixed(1)) : null;

  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(point.iso)} NPT <span>· {point.is_future ? "Open-Meteo forecast period" : "Observed / matched hour"}</span>
      </p>
      {point.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--obs-color)" }} aria-hidden="true" />Kathmandu Airport (VNKT)</span>
          <strong>{point.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {point.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--fc-color)" }} aria-hidden="true" />Open-Meteo forecast</span>
          <strong>{point.forecast_c.toFixed(1)} °C</strong>
        </div>
      )}
      {diff !== null && (
        <div className="chart-tooltip-diff">
          <span>Forecast vs airport</span>
          <strong className={diff > 0.05 ? "is-warm" : diff < -0.05 ? "is-cool" : ""}>
            {Math.abs(diff) < 0.1 ? "0.0 °C (Matched)" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)} °C (${diff > 0 ? "warmer" : "cooler"})`}
          </strong>
        </div>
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
  const activeMetric = HUB_METRICS.find((m) => m.value === metric) ?? HUB_METRICS[0];

  const renderDot = (props: { cx?: number; cy?: number; payload?: ComparisonPoint; index?: number }) => {
    const { cx, cy, payload, index } = props;
    if (typeof cx !== "number" || typeof cy !== "number" || !payload || payload.observed_c === null) return <g key={`empty-${index}`} />;
    if (payload.is_latest_obs) {
      return (
        <g key={`obs-latest-${payload.iso}`}>
          <circle cx={cx} cy={cy} r={9} fill="var(--obs-color)" fillOpacity={0.22} />
          <circle cx={cx} cy={cy} r={5} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={2.2} />
        </g>
      );
    }
    return <circle key={`obs-dot-${payload.iso}`} cx={cx} cy={cy} r={2.8} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={1.2} />;
  };

  // Determine comparison state honestly without fabricating values
  const obsAvailable = Boolean(latestObs && latestObs.temp_c !== null);
  const obsStale = Boolean(latestObs && latestObs.age_minutes > 90);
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
    if (Math.abs(deltaMin) <= 2) return "Same hour";
    return deltaMin > 0
      ? `Airport report: ${deltaMin} min earlier`
      : `Airport report: ${Math.abs(deltaMin)} min newer`;
  })();

  // Horizontal temperature scale coordinates (anchored around displayed airport & forecast temperatures)
  const scaleGeometry = useMemo(() => {
    if (!currentDiff || displayedObsTemp === null || displayedFcTemp === null) return null;
    const minVal = Math.min(displayedObsTemp, displayedFcTemp);
    const maxVal = Math.max(displayedObsTemp, displayedFcTemp);
    const pad = Math.max(2, (maxVal - minVal) * 0.45);
    const axisMin = Math.floor((minVal - pad) * 2) / 2;
    const axisMax = Math.ceil((maxVal + pad) * 2) / 2;
    const span = Math.max(1, axisMax - axisMin);
    const obsPct = ((displayedObsTemp - axisMin) / span) * 100;
    const fcPct = ((displayedFcTemp - axisMin) / span) * 100;
    return {
      axisMin,
      axisMax,
      obsPct,
      fcPct,
      leftPct: Math.min(obsPct, fcPct),
      widthPct: Math.max(1.5, Math.abs(obsPct - fcPct)),
    };
  }, [currentDiff, displayedObsTemp, displayedFcTemp]);

  return (
    <Panel
      id="weather-data-comparison"
      className="sw-comparison-panel"
      title="Airport observation vs Open-Meteo forecast"
      description="Compare Kathmandu airport's actual temperature reading directly against Open-Meteo's forecast."
      actions={
        <div className="report-actions">
          {latestObs && (
            <StatusBadge tone={latestObs.freshness.tone} title={`Observed ${formatNptDetailed(latestObs.report_time)} NPT`}>
              Airport: {formatRelativeMinutes(latestObs.age_minutes, "Just reported")}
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
      {reportRefreshError && (
        <div className="notice-gap">
          <Notice tone="warn" title="Airport report check failed">{reportRefreshError}</Notice>
        </div>
      )}

      {/* Main Comparison Showcase: Plain-Language Summary + Balanced Two-Source Cards + Visual Scale */}
      <div className={`sw-diff-showcase${obsStale || fcStale ? " has-delay" : ""}`}>
        {/* Instant takeaway banner */}
        <div className="sw-diff-headline">
          {currentDiff && displayedObsTemp !== null && displayedFcTemp !== null ? (
            <p>
              Kathmandu Airport measured{" "}
              <strong className="is-obs">{displayedObsTemp.toFixed(1)}°C</strong>, Open-Meteo forecast{" "}
              <strong className="is-fc">{displayedFcTemp.toFixed(1)}°C</strong>
              {diffDir === "equal" ? (
                <> — both match for this hour.</>
              ) : (
                <>
                  {" "}— forecast was{" "}
                  <strong className={diffDir === "warmer" ? "is-warm-delta" : "is-cool-delta"}>
                    {currentDiff.abs_diff_c.toFixed(1)}°C {diffDir}
                  </strong>.
                </>
              )}
            </p>
          ) : !obsAvailable ? (
            <p>Kathmandu Airport temperature is currently unavailable — showing Open-Meteo forecast only.</p>
          ) : !fcAvailable ? (
            <p>Open-Meteo forecast is currently unavailable — showing Kathmandu Airport observation only.</p>
          ) : (
            <p>Latest Kathmandu Airport report and Open-Meteo forecast hour are not within the ±30 minute comparison window.</p>
          )}
        </div>

        {/* Balanced Two-Source Cards + Center Difference Indicator */}
        <div className="sw-diff-duel">
          <div className="sw-duel-source is-obs">
            <div className="sw-duel-kicker">
              <span className="sw-source-pill-dot is-obs" aria-hidden="true" />
              <div>
                <span className="sw-duel-name">Kathmandu Airport (VNKT)</span>
                <small className="sw-duel-kind">Actual observation</small>
              </div>
              {obsStale && <StatusBadge tone="warn">Delayed</StatusBadge>}
            </div>
            <strong className="sw-duel-temp">
              {displayedObsTemp !== null ? `${displayedObsTemp.toFixed(1)}°C` : reportRefreshing ? "Checking…" : "Unavailable"}
            </strong>
            <span className="sw-duel-time">
              {latestObs
                ? `Observed ${formatNpt(latestObs.report_time)} NPT · ${formatRelativeMinutes(latestObs.age_minutes, "Just now")}`
                : "No recent station reading"}
            </span>
          </div>

          <div className="sw-duel-bridge" aria-label="Temperature difference between sources">
            {currentDiff ? (
              <>
                <span className={`sw-delta-badge is-${diffDir}`}>
                  {diffDir === "warmer" && <Icon name="trending-up" size={16} />}
                  {diffDir === "cooler" && <Icon name="trending-down" size={16} />}
                  <strong>
                    {diffDir === "equal" ? "0.0°C" : `${currentDiff.abs_diff_c.toFixed(1)}°C`}
                  </strong>
                  <span>
                    {diffDir === "equal" ? "Matched" : diffDir === "warmer" ? "Forecast warmer" : "Forecast cooler"}
                  </span>
                </span>
                {timeGapLabel && <span className="meta-sample-pill">{timeGapLabel}</span>}
              </>
            ) : (
              <span className="sw-delta-badge is-unavailable">
                <strong>—</strong>
                <span>{!obsAvailable || !fcAvailable ? "One source missing" : "Times not aligned"}</span>
              </span>
            )}
          </div>

          <div className="sw-duel-source is-fc">
            <div className="sw-duel-kicker">
              <span className="sw-source-pill-dot is-fc" aria-hidden="true" />
              <div>
                <span className="sw-duel-name">Open-Meteo</span>
                <small className="sw-duel-kind">Weather forecast</small>
              </div>
              {fcStale && <StatusBadge tone="warn">Delayed</StatusBadge>}
            </div>
            <strong className="sw-duel-temp">
              {displayedFcTemp !== null ? `${displayedFcTemp.toFixed(1)}°C` : "Unavailable"}
            </strong>
            <span className="sw-duel-time">
              {currentDiff
                ? `Forecast for ${formatNpt(currentDiff.forecast_time)} NPT · Pulled ${formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "just now")}`
                : forecastInfo.valid_time
                  ? `Valid ${formatNpt(forecastInfo.valid_time)} NPT · Pulled ${formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "just now")}`
                  : "Forecast timing unavailable"}
            </span>
          </div>
        </div>

        {/* Horizontal Visual Temperature Scale */}
        {scaleGeometry && currentDiff && displayedObsTemp !== null && displayedFcTemp !== null && (
          <div className="sw-temp-scale" aria-label="Horizontal temperature scale comparing airport and forecast">
            <div className="sw-scale-ends">
              <span>{scaleGeometry.axisMin.toFixed(0)}°C (cooler)</span>
              <span>{diffDir === "equal" ? "Equal temperature" : `${currentDiff.abs_diff_c.toFixed(1)}°C gap on scale`}</span>
              <span>{scaleGeometry.axisMax.toFixed(0)}°C (warmer)</span>
            </div>
            <div className="sw-scale-rail">
              <div
                className={`sw-scale-bridge is-${diffDir}`}
                style={{ left: `${scaleGeometry.leftPct}%`, width: `${scaleGeometry.widthPct}%` }}
              />
              <div
                className="sw-scale-marker is-fc"
                style={{ left: `${scaleGeometry.fcPct}%` }}
                title={`Open-Meteo forecast: ${displayedFcTemp.toFixed(1)}°C`}
              >
                <span className="sw-scale-pin" aria-hidden="true" />
                <span className="sw-scale-tag">Forecast {displayedFcTemp.toFixed(1)}°</span>
              </div>
              <div
                className="sw-scale-marker is-obs"
                style={{ left: `${scaleGeometry.obsPct}%` }}
                title={`Kathmandu Airport: ${displayedObsTemp.toFixed(1)}°C`}
              >
                <span className="sw-scale-pin" aria-hidden="true" />
                <span className="sw-scale-tag">Airport {displayedObsTemp.toFixed(1)}°</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Supporting Telemetry & Agreement Bar */}
      <div className="sw-meta-agreement-grid">
        <SourceTelemetry
          obsAgeMinutes={latestObs?.age_minutes ?? null}
          obsTimeIso={latestObs?.report_time ?? null}
          obsTone={latestObs?.freshness.tone ?? "neutral"}
          obsStatusLabel={latestObs?.freshness.label}
          receiptTimeIso={latestObs?.receipt_time ?? null}
          checkedAtIso={latestObs?.retrieved_at ?? null}
          checkedAgeMinutes={latestObs?.retrieval_age_minutes ?? null}
          checkError={reportRefreshError}
          forecastMeta={{
            validTimeIso: forecastInfo.valid_time,
            retrievedAtIso: forecastInfo.retrieved_at,
            retrievalAgeMinutes: forecastInfo.retrieval_age_minutes,
          }}
          nowMs={now}
        />

        <AgreementMetric
          within2cPct={consistency.within_2c_pct}
          typicalDiffC={consistency.mean_abs_diff_c}
          matchedCount={consistency.matched_count}
          compact
        />
      </div>

      {latestObs && latestObs.age_minutes > 90 && (
        <p className="sw-stale-callout">
          <Icon name="alert" size={15} />
          Airport report is from {formatRelativeMinutes(latestObs.age_minutes)} and may not reflect current conditions.
        </p>
      )}

      {/* Redesigned Graph Header & Unmistakable Legend */}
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
      </div>

      {/* Unified Interactive Chart */}
      {metric === "temperature_comparison" ? (
        series.length > 0 ? (
          <div className="sw-comp-chart-scroll">
            <div className="sw-comp-chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 18, right: 16, left: -4, bottom: 0 }}>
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
                    minTickGap={56}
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
          <div className="sw-comp-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={secondaryChartData} margin={{ top: 14, right: 16, left: -4, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="iso"
                  tickFormatter={(v) => formatNpt(String(v))}
                  minTickGap={56}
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

      {/* Integrated Hourly Forecast Strip with Distinct Condition Visuals */}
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
                    <WeatherIcon className="hour-icon" condition={condition.icon} size={18} label={condition.label} />
                  </span>
                  <strong>{tempLabel(weather.forecast.hourly.temperature_2m?.[index])}</strong>
                  <span className="hour-condition" data-wx-tone={condition.tone}>{condition.label}</span>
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
