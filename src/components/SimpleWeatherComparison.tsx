import { useMemo, useState } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, type ComparisonPoint } from "../simpleComparison";
import { formatNpt, formatNptDetailed } from "../time";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";

interface SimpleWeatherComparisonProps {
  weather: NepalWeatherResponse;
  now: number;
  reportRefreshing: boolean;
  reportRefreshError: string;
  onRefreshReport: () => void;
}

interface ComparisonTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ComparisonPoint }>;
  nowMs: number;
}

function ComparisonTooltip({ active, payload, nowMs }: ComparisonTooltipProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const obsAge = point.observed_iso ? Math.max(0, Math.round((nowMs - Date.parse(point.observed_iso)) / 60_000)) : null;

  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(point.iso)} NPT <span>· {point.is_future ? "Upcoming forecast" : "Observed / recent"}</span>
      </p>
      {point.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--obs-color)" }} aria-hidden="true" />Kathmandu Airport</span>
          <strong>{point.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {point.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--fc-color)" }} aria-hidden="true" />Weather Forecast</span>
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
          {point.receipt_iso ? ` · Archive received ${formatNpt(point.receipt_iso)} NPT` : ""}
        </p>
      )}
      {point.observed_c === null && point.forecast_c !== null && (
        <p className="forecast-tooltip-meta">
          {point.is_future ? "Forecast valid time" : "No airport report at this exact minute"}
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
  const [showObserved, setShowObserved] = useState(true);
  const [showForecast, setShowForecast] = useState(true);

  const comparison = useMemo(() => buildSimpleComparison(weather, now), [weather, now]);
  const { series, latestObs, forecastInfo, currentDiff, consistency, latestObsIso, nowMarkerIso } = comparison;

  const firstIso = series[0]?.iso;
  const obsPosPct = timelinePositionPct(latestObs?.report_time ?? null, now);
  const obsRetrievedPct = timelinePositionPct(latestObs?.retrieved_at ?? null, now);
  const fcRetrievedPct = timelinePositionPct(forecastInfo.retrieved_at, now);

  const renderDot = (props: { cx?: number; cy?: number; payload?: ComparisonPoint; index?: number }) => {
    const { cx, cy, payload, index } = props;
    if (typeof cx !== "number" || typeof cy !== "number" || !payload || payload.observed_c === null) return <g key={`empty-${index}`} />;
    if (payload.is_latest_obs) {
      return (
        <g key={`obs-latest-${payload.iso}`}>
          <circle cx={cx} cy={cy} r={8} fill="var(--obs-color)" fillOpacity={0.18} />
          <circle cx={cx} cy={cy} r={4.5} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={2} />
        </g>
      );
    }
    return <circle key={`obs-dot-${payload.iso}`} cx={cx} cy={cy} r={2.4} fill="var(--obs-color)" stroke="var(--surface)" strokeWidth={1} />;
  };

  const diffDescription = (() => {
    if (!currentDiff) return null;
    if (Math.abs(currentDiff.diff_c) < 0.1) return "The forecast and airport temperature match.";
    return `${currentDiff.abs_diff_c.toFixed(1)}°C ${currentDiff.diff_c > 0 ? "warmer" : "cooler"} in the forecast`;
  })();

  const timeRelationText = (() => {
    if (!latestObs || !currentDiff) return null;
    const obsMs = Date.parse(currentDiff.obs_time);
    const fcMs = Date.parse(currentDiff.forecast_time);
    const deltaMin = Math.round((fcMs - obsMs) / 60_000);
    if (Math.abs(deltaMin) <= 2) return `Both refer to ${formatNpt(currentDiff.obs_time)} NPT.`;
    if (deltaMin > 0) {
      return `The airport report describes conditions observed ${deltaMin} minutes before the closest forecast hour (${formatNpt(currentDiff.forecast_time)} NPT).`;
    }
    return `The airport report describes conditions observed ${Math.abs(deltaMin)} minutes after the ${formatNpt(currentDiff.forecast_time)} NPT forecast hour.`;
  })();

  return (
    <Panel
      id="weather-data-comparison"
      className="sw-comparison-panel"
      title="Weather Data Comparison"
      description="See how recent the latest airport weather report is compared with the latest weather forecast."
      actions={
        <div className="report-actions">
          {latestObs && (
            <StatusBadge tone={latestObs.freshness.tone}>
              {latestObs.freshness.label} · {formatRelativeMinutes(latestObs.age_minutes, "Just reported")}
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

      {/* Interactive Comparison Graph */}
      <div className="sw-comp-chart-head">
        <div className="sw-comp-legend" role="group" aria-label="Toggle weather sources on graph">
          <button
            type="button"
            className={`sw-legend-pill${showObserved ? " is-active is-obs" : ""}`}
            aria-pressed={showObserved}
            onClick={() => setShowObserved((v) => !v)}
          >
            <span className="sw-legend-dot is-obs" aria-hidden="true" />
            Kathmandu Airport Observation
          </button>
          <button
            type="button"
            className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
            aria-pressed={showForecast}
            onClick={() => setShowForecast((v) => !v)}
          >
            <span className="sw-legend-dash is-fc" aria-hidden="true" />
            Weather Forecast
          </button>
        </div>
        <span className="sw-comp-axis-note">Past 24 hours &amp; next 24 hours · Nepal time (NPT)</span>
      </div>

      {series.length > 0 ? (
        <div className="sw-comp-chart-scroll">
          <div className="sw-comp-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 14, right: 16, left: -4, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                {firstIso && nowMarkerIso && (
                  <ReferenceArea x1={firstIso} x2={nowMarkerIso} fill="var(--obs-tint)" fillOpacity={1} />
                )}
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
                  width={44}
                  unit="°C"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
                  domain={["auto", "auto"]}
                />
                <Tooltip content={<ComparisonTooltip nowMs={now} />} />
                {nowMarkerIso && (
                  <ReferenceLine
                    x={nowMarkerIso}
                    stroke="var(--border-strong)"
                    strokeDasharray="4 4"
                    label={{ value: "Now", position: "top", fill: "var(--text-3)", fontSize: 11 }}
                  />
                )}
                {latestObsIso && showObserved && (
                  <ReferenceLine
                    x={latestObsIso}
                    stroke="var(--obs-color)"
                    strokeDasharray="2 3"
                    strokeOpacity={0.75}
                  />
                )}
                {showForecast && (
                  <Line
                    type="monotone"
                    dataKey="forecast_c"
                    name="Weather Forecast"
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
                    name="Kathmandu Airport Observation"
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
        <Skeleton height={270} label="Loading weather comparison graph" />
      )}

      {/* Source Freshness Comparison */}
      <div className="sw-comp-grid">
        <article className={`sw-source-card is-obs${latestObs && (latestObs.freshness.tone === "warn" || latestObs.freshness.tone === "danger") ? " is-aging" : ""}`}>
          <div className="sw-source-card-head">
            <div className="sw-source-title">
              <span className="sw-source-marker is-obs" aria-hidden="true" />
              <div>
                <h3>Kathmandu Airport Observation</h3>
                <p>How old the airport report is</p>
              </div>
            </div>
            {latestObs ? (
              <StatusBadge tone={latestObs.freshness.tone}>{latestObs.freshness.label}</StatusBadge>
            ) : (
              <StatusBadge tone="neutral">{reportRefreshing ? "Checking…" : "Unavailable"}</StatusBadge>
            )}
          </div>
          {latestObs ? (
            <>
              <div className="sw-source-metrics">
                <div>
                  <span>Reported temperature</span>
                  <strong>{latestObs.temp_c === null ? "—" : `${latestObs.temp_c}°C`}</strong>
                </div>
                <div>
                  <span>Observed</span>
                  <strong>{formatRelativeMinutes(latestObs.age_minutes, "Just reported")}</strong>
                  <small>{formatNptDetailed(latestObs.report_time)} NPT</small>
                </div>
                <div>
                  <span>Last retrieved</span>
                  <strong>
                    {latestObs.retrieval_age_minutes !== null
                      ? formatRelativeMinutes(latestObs.retrieval_age_minutes, "Just retrieved")
                      : "Unavailable"}
                  </strong>
                  <small>{latestObs.retrieved_at ? `${formatNptDetailed(latestObs.retrieved_at)} NPT` : "—"}</small>
                </div>
              </div>
              {latestObs.age_minutes > 90 && (
                <p className="sw-stale-callout">
                  <Icon name="alert" size={15} />
                  This report describes conditions from {formatRelativeMinutes(latestObs.age_minutes)} and may not reflect the current weather.
                </p>
              )}
            </>
          ) : (
            <p className="sw-source-empty">
              {reportRefreshing ? "Checking live Kathmandu Airport observations…" : "No recent airport observation could be loaded."}
            </p>
          )}
        </article>

        <article className="sw-source-card is-fc">
          <div className="sw-source-card-head">
            <div className="sw-source-title">
              <span className="sw-source-marker is-fc" aria-hidden="true" />
              <div>
                <h3>Weather Forecast</h3>
                <p>How recently the forecast was retrieved</p>
              </div>
            </div>
            <StatusBadge tone="accent">Forecast</StatusBadge>
          </div>
          <div className="sw-source-metrics">
            <div>
              <span>Forecast temperature</span>
              <strong>{forecastInfo.temp_c === null ? "—" : `${Math.round(forecastInfo.temp_c)}°C`}</strong>
            </div>
            <div>
              <span>Forecast for</span>
              <strong>{forecastInfo.valid_time ? `${formatNpt(forecastInfo.valid_time)} NPT` : "Unavailable"}</strong>
              <small>Selected forecast time</small>
            </div>
            <div>
              <span>Last retrieved by Forelume</span>
              <strong>{formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "Just retrieved")}</strong>
              <small>{formatNptDetailed(forecastInfo.retrieved_at)} NPT</small>
            </div>
          </div>
          <p className="sw-source-footnote">
            <Icon name="clock" size={13} />
            This blended forecast does not publish a separate model-update timestamp; shown time is when Forelume last retrieved it.
          </p>
        </article>
      </div>

      {/* Visual Time-Delay Timeline */}
      <section className="sw-timeline" aria-label="How recent is each source">
        <div className="sw-timeline-head">
          <h3>How recent is each source?</h3>
          <span>24 hours ago → Now ({formatNpt(new Date(now).toISOString())} NPT)</span>
        </div>
        <div className="sw-timeline-tracks">
          <div className="sw-timeline-row">
            <div className="sw-timeline-label">
              <strong>Kathmandu Airport Observation</strong>
              <small>
                {latestObs
                  ? `Observed ${formatRelativeMinutes(latestObs.age_minutes, "just now")}${latestObs.retrieval_age_minutes !== null ? ` · Retrieved ${formatRelativeMinutes(latestObs.retrieval_age_minutes, "just now")}` : ""}`
                  : "Observation time unavailable"}
              </small>
            </div>
            <div className="sw-timeline-bar" aria-hidden="true">
              {obsPosPct !== null && (
                <>
                  <span className="sw-timeline-span is-obs" style={{ left: `${obsPosPct}%`, width: `${Math.max(1, 100 - obsPosPct)}%` }} />
                  <span className="sw-timeline-dot is-obs" style={{ left: `${obsPosPct}%` }} title={`Observed ${formatNptDetailed(latestObs!.report_time)} NPT`} />
                </>
              )}
              {obsRetrievedPct !== null && (
                <span className="sw-timeline-tick" style={{ left: `${obsRetrievedPct}%` }} title="Last retrieved by Forelume" />
              )}
              <span className="sw-timeline-now" />
            </div>
          </div>

          <div className="sw-timeline-row">
            <div className="sw-timeline-label">
              <strong>Weather Forecast</strong>
              <small>
                Last retrieved {formatRelativeMinutes(forecastInfo.retrieval_age_minutes, "just now")} · Model update time not published
              </small>
            </div>
            <div className="sw-timeline-bar" aria-hidden="true">
              {fcRetrievedPct !== null && (
                <>
                  <span className="sw-timeline-span is-fc" style={{ left: `${fcRetrievedPct}%`, width: `${Math.max(1, 100 - fcRetrievedPct)}%` }} />
                  <span className="sw-timeline-dot is-fc" style={{ left: `${fcRetrievedPct}%` }} title={`Retrieved ${formatNptDetailed(forecastInfo.retrieved_at)} NPT`} />
                </>
              )}
              <span className="sw-timeline-now" />
            </div>
          </div>
        </div>
        {timeRelationText && <p className="sw-timeline-summary">{timeRelationText}</p>}
      </section>

      {/* Temperature Difference & 24h Weather Agreement */}
      <div className="sw-agreement-grid">
        <section className="sw-diff-card" aria-label="Temperature difference">
          <h3>Temperature Difference</h3>
          {currentDiff ? (
            <>
              <div className="sw-diff-values">
                <div>
                  <span>Kathmandu Airport</span>
                  <strong>{currentDiff.obs_temp_c}°C</strong>
                  <small>{formatNpt(currentDiff.obs_time)} NPT</small>
                </div>
                <span className="sw-diff-vs" aria-hidden="true">vs</span>
                <div>
                  <span>Weather Forecast</span>
                  <strong>{currentDiff.forecast_temp_c.toFixed(1)}°C</strong>
                  <small>{formatNpt(currentDiff.forecast_time)} NPT</small>
                </div>
                <div className="sw-diff-delta">
                  <span>Difference</span>
                  <strong className={currentDiff.diff_c > 0 ? "is-warm" : currentDiff.diff_c < 0 ? "is-cool" : ""}>
                    {currentDiff.diff_c > 0 ? "+" : ""}{currentDiff.diff_c.toFixed(1)}°C
                  </strong>
                  <small>{diffDescription}</small>
                </div>
              </div>
              {currentDiff.time_gap_minutes > 0 && (
                <p className="sw-diff-note">
                  Compared against the nearest forecast hour ({currentDiff.time_gap_minutes} min apart).
                </p>
              )}
            </>
          ) : (
            <p className="sw-source-empty">
              A comparable airport observation and forecast hour within 30 minutes is not available right now.
            </p>
          )}
        </section>

        <section className="sw-consistency-card" aria-label="Weather agreement">
          <h3>How closely does the forecast match actual weather?</h3>
          {consistency.mean_abs_diff_c !== null ? (
            <>
              <p className="sw-consistency-lead">
                Over the last {consistency.period_hours} hours, forecast temperatures were typically{" "}
                <strong>{consistency.mean_abs_diff_c.toFixed(1)}°C</strong> different from actual airport observations.
              </p>
              <div className="sw-consistency-stats">
                <div>
                  <span>Typical difference</span>
                  <strong>±{consistency.mean_abs_diff_c.toFixed(1)}°C</strong>
                </div>
                {consistency.within_2c_pct !== null && (
                  <div>
                    <span>Within 2°C</span>
                    <strong>{consistency.within_2c_pct}%</strong>
                  </div>
                )}
                <div>
                  <span>Matched hours</span>
                  <strong>{consistency.matched_count}</strong>
                </div>
              </div>
              <p className="sw-diff-note">
                Based on {consistency.matched_count} airport reports matched within 20 minutes of hourly forecast times over the past {consistency.period_hours} hours.
              </p>
            </>
          ) : (
            <p className="sw-source-empty">
              {reportRefreshing
                ? "Comparing recent airport observations against forecast hours…"
                : "Not enough time-aligned airport reports over the last 24 hours to measure agreement."}
            </p>
          )}
        </section>
      </div>
    </Panel>
  );
}
