import { useCallback, useEffect, useMemo, useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCachedResponse, getNepalWeather, getStationReport, isAbortError } from "../api";
import type { LatestResponse, NepalWeatherResponse, StationReportResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso, type ComparisonPoint } from "../simpleComparison";
import { formatTempPrecise, pickNewestObservation } from "../weatherTruth";
import { formatNpt, formatNptDetailed } from "../time";
import AgreementMetric from "./ui/AgreementMetric";
import { MetricIcon } from "./icons/AppIcon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import SourceTelemetry from "./ui/SourceTelemetry";
import StatusBadge from "./ui/StatusBadge";

interface LiveComparisonAnalyticsProps {
  latestArchive: LatestResponse | null;
}

type AnalyticsChartView = "trend" | "difference";

function LiveChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: ComparisonPoint }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="chart-tooltip sw-comp-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(p.iso)} NPT <span>· {p.is_future ? "Forecast hour" : "Observed window"}</span>
      </p>
      {p.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-obs-dot" aria-hidden="true" />
          <span>Kathmandu Airport (VNKT)</span>
          <strong>{p.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {p.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span className="chart-tooltip-fc-dot" aria-hidden="true" />
          <span>Open-Meteo forecast</span>
          <strong>{p.forecast_c.toFixed(1)} °C</strong>
        </div>
      )}
      {p.observed_c !== null && p.forecast_c !== null && (
        <div className="chart-tooltip-diff">
          <span>Difference</span>
          <strong className={`${p.forecast_c > p.observed_c ? "is-warm" : p.forecast_c < p.observed_c ? "is-cool" : ""}`}>
            {(p.forecast_c - p.observed_c) > 0 ? "+" : ""}{(p.forecast_c - p.observed_c).toFixed(1)} °C (forecast − airport)
          </strong>
        </div>
      )}
    </div>
  );
}

export default function LiveComparisonAnalytics({ latestArchive }: LiveComparisonAnalyticsProps) {
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(
    () => getCachedResponse<NepalWeatherResponse>("nepal-weather:forecast")?.data ?? null,
  );
  const [report, setReport] = useState<StationReportResponse | null>(
    () => getCachedResponse<StationReportResponse>("station-report")?.data ?? null,
  );
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const [chartView, setChartView] = useState<AnalyticsChartView>("trend");
  const [showObserved, setShowObserved] = useState(true);
  const [showForecast, setShowForecast] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  const loadLiveSources = useCallback(async (force = false, signal?: AbortSignal) => {
    setRefreshing(true);
    setLastAttemptAt(new Date().toISOString());
    try {
      const [fc, st] = await Promise.all([
        getNepalWeather({ includeReport: false, fresh: force, signal }),
        getStationReport(force, signal),
      ]);
      setWeather(fc);
      setReport((prev) => {
        if (!st.observation && prev?.observation) {
          return { ...prev, status: "unavailable", attempted_at: st.attempted_at, error: st.error };
        }
        return st;
      });
      setError("");
      setNow(Date.now());
    } catch (reason) {
      if (!isAbortError(reason)) setError("Live source comparison check failed. Retaining last loaded values.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadLiveSources(false, controller.signal);
    return () => controller.abort();
  }, [loadLiveSources]);

  const combined = useMemo(() => {
    if (!weather || !report) return null;
    const canonicalObs = pickNewestObservation(report.observation, latestArchive?.observation);
    const mergedReport: StationReportResponse = canonicalObs && canonicalObs !== report.observation
      ? { ...report, observation: canonicalObs, age_minutes: latestArchive?.age_minutes ?? report.age_minutes }
      : report;
    const merged: NepalWeatherResponse = { ...weather, station_report: { ...mergedReport } };
    return buildSimpleComparison(merged, now);
  }, [weather, report, latestArchive, now]);

  const diffBars = useMemo(() => {
    if (!combined || !report?.history?.length || !weather) return [];
    const omTimes = weather.forecast.hourly.time ?? [];
    const omTemps = weather.forecast.hourly.temperature_2m ?? [];
    const obsList = report.history
      .map((item) => ({ ms: parseNptIso(item.report_time), temp: item.temp_c }))
      .filter((item): item is { ms: number; temp: number } => Number.isFinite(item.ms) && typeof item.temp === "number");

    const rows: Array<{ iso: string; label: string; diff: number; obs: number; fc: number }> = [];
    for (let i = 0; i < omTimes.length; i++) {
      const fcMs = typeof omTimes[i] === "string" ? parseNptIso(String(omTimes[i])) : Number.NaN;
      const rawFc = omTemps[i];
      const fcTemp = typeof rawFc === "number" && Number.isFinite(rawFc) ? rawFc : null;
      if (!Number.isFinite(fcMs) || fcTemp === null || fcMs > now + 15 * 60_000 || fcMs < now - 24 * 3_600_000) continue;
      let best: { ms: number; temp: number; gap: number } | null = null;
      for (const obs of obsList) {
        const gap = Math.abs(obs.ms - fcMs);
        if (gap <= 20 * 60_000 && (!best || gap < best.gap)) best = { ...obs, gap };
      }
      if (best) {
        const iso = new Date(fcMs).toISOString();
        rows.push({
          iso,
          label: formatNpt(iso),
          diff: Number((fcTemp - best.temp).toFixed(1)),
          obs: best.temp,
          fc: fcTemp,
        });
      }
    }
    return rows;
  }, [combined, report, weather, now]);

  const archiveObs = latestArchive?.observation;
  const archiveAgeMin = latestArchive?.age_minutes ?? null;
  const firstIso = combined?.series[0]?.iso;

  const currentDiff = combined?.currentDiff;
  const diffDirection = !currentDiff
    ? null
    : Math.abs(currentDiff.diff_c) < 0.1
      ? "Matches airport"
      : currentDiff.diff_c > 0
        ? "Forecast warmer"
        : "Forecast cooler";

  return (
    <Panel
      id="live-source-analytics"
      className="dw-analytics-panel"
      title="Airport observation vs Open-Meteo"
      actions={
        <div className="report-actions">
          {combined?.latestObs && (
            <StatusBadge tone={combined.latestObs.freshness.tone}>
              Airport: {formatRelativeMinutes(combined.latestObs.age_minutes, "Just reported")}
            </StatusBadge>
          )}
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadLiveSources(true)}
            lastUpdatedAt={combined?.latestObs?.retrieved_at ?? combined?.forecastInfo.retrieved_at}
            error={error}
            compact
          />
        </div>
      }
    >
      {error && <div className="notice-gap"><Notice tone="warn" title={error} /></div>}
      {!combined && !error && <Skeleton height={320} label="Loading live source analytics" />}

      {combined && (
        <>
          {/* Primary Balanced Source Comparison */}
          <div className="sw-calm-grid dw-live-duel">
            <div className="sw-source-btn is-static is-obs">
              <div className="sw-source-btn-head">
                <span className="sw-source-pill-dot is-obs" aria-hidden="true" />
                <span className="sw-source-btn-title">Kathmandu Airport (VNKT)</span>
              </div>
              <strong className="sw-source-btn-temp">
                {combined.latestObs?.temp_c != null ? formatTempPrecise(combined.latestObs.temp_c) : "—"}
              </strong>
              <span className="sw-source-btn-sub">
                {combined.latestObs ? `Actual observation · ${formatRelativeMinutes(combined.latestObs.age_minutes, "Just now")}` : "Unavailable"}
              </span>
            </div>

            <div className="sw-calm-delta">
              {currentDiff ? (
                <div className={`sw-calm-delta-pill ${currentDiff.diff_c > 0.05 ? "is-warmer" : currentDiff.diff_c < -0.05 ? "is-cooler" : "is-equal"}`}>
                  {currentDiff.diff_c > 0.05 && <MetricIcon name="trending-up" size={16} />}
                  {currentDiff.diff_c < -0.05 && <MetricIcon name="trending-down" size={16} />}
                  <div className="sw-calm-delta-copy">
                    <strong>{Math.abs(currentDiff.diff_c) < 0.1 ? "0.0 °C difference" : `${currentDiff.abs_diff_c.toFixed(1)} °C difference`}</strong>
                    <span>{diffDirection}</span>
                  </div>
                </div>
              ) : (
                <div className="sw-calm-delta-pill is-unavailable">
                  <strong>—</strong>
                  <span>Needs aligned hours</span>
                </div>
              )}
            </div>

            <div className="sw-source-btn is-static is-fc">
              <div className="sw-source-btn-head">
                <span className="sw-source-pill-dot is-fc" aria-hidden="true" />
                <span className="sw-source-btn-title">Open-Meteo</span>
              </div>
              <strong className="sw-source-btn-temp">
                {currentDiff
                  ? formatTempPrecise(currentDiff.forecast_temp_c)
                  : combined.forecastInfo.temp_c !== null
                    ? formatTempPrecise(combined.forecastInfo.temp_c)
                    : "—"}
              </strong>
              <span className="sw-source-btn-sub">
                Hourly forecast · {currentDiff ? `${formatNpt(currentDiff.forecast_time)} NPT` : "Available"}
              </span>
            </div>
          </div>

          {/* Interactive Chart Mode + Series Legend */}
          <div className="dw-chart-header dw-live-chart-controls">
            <div className="simple-chart-controls" role="group" aria-label="Comparison chart view">
              <button type="button" aria-pressed={chartView === "trend"} onClick={() => setChartView("trend")}>
                24h temperature trend
              </button>
              <button type="button" aria-pressed={chartView === "difference"} onClick={() => setChartView("difference")}>
                Aligned difference bars
              </button>
            </div>

            {chartView === "trend" && (
              <div className="sw-comp-legend" role="group" aria-label="Toggle series">
                <button
                  type="button"
                  className={`sw-legend-pill${showObserved ? " is-active is-obs" : ""}`}
                  aria-pressed={showObserved}
                  onClick={() => setShowObserved((v) => !v)}
                >
                  <span className="sw-legend-dot is-obs" aria-hidden="true" />
                  Kathmandu Airport
                </button>
                <button
                  type="button"
                  className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
                  aria-pressed={showForecast}
                  onClick={() => setShowForecast((v) => !v)}
                >
                  <span className="sw-legend-dot is-fc" aria-hidden="true" />
                  Open-Meteo
                </button>
              </div>
            )}
          </div>

          {/* Primary Concise Chart */}
          {chartView === "trend" ? (
            <div className="chart-wrap" role="img" aria-label="Line chart of airport observed temperature against the Open-Meteo forecast over the last 24 hours, Nepal time">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={combined.series} margin={{ left: -4, right: 12, top: 8, bottom: 0 }} accessibilityLayer={false}>
                  <defs>
                    <linearGradient id="dwFcArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--fc-color)" stopOpacity={0.16} />
                      <stop offset="95%" stopColor="var(--fc-color)" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  {firstIso && combined.nowMarkerIso && <ReferenceArea x1={firstIso} x2={combined.nowMarkerIso} fill="var(--obs-tint)" fillOpacity={1} />}
                  <XAxis dataKey="iso" tickFormatter={(v) => formatNpt(String(v))} minTickGap={68} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                  <YAxis width={42} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }}
                    content={<LiveChartTooltip />}
                  />
                  {combined.nowMarkerIso && (
                    <ReferenceLine x={combined.nowMarkerIso} stroke="var(--border-strong)" strokeDasharray="4 4" label={{ value: "Now", position: "insideTopLeft", fill: "var(--text-3)", fontSize: 11 }} />
                  )}
                  {showForecast && (
                    <Area type="monotone" dataKey="forecast_c" name="Open-Meteo forecast" stroke="var(--fc-color)" strokeWidth={2} strokeDasharray="6 4" fill="url(#dwFcArea)" dot={false} connectNulls isAnimationActive={false} />
                  )}
                  {showObserved && (
                    <Line type="monotone" dataKey="observed_c" name="Kathmandu Airport (VNKT)" stroke="var(--obs-color)" strokeWidth={2.5} dot={{ r: 2.2, fill: "var(--obs-color)" }} connectNulls={false} isAnimationActive={false} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : diffBars.length > 0 ? (
            <div className="chart-wrap" role="img" aria-label="Bar chart of the hourly difference between observed and forecast temperature">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={diffBars} margin={{ left: -4, right: 12, top: 8, bottom: 0 }} accessibilityLayer={false}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="iso" tickFormatter={(v) => formatNpt(String(v))} minTickGap={68} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                  <YAxis width={42} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="var(--border-strong)" />
                  <Tooltip
                    allowEscapeViewBox={{ x: false, y: false }}
                    wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }}
                    labelFormatter={(v) => `${formatNpt(String(v))} NPT`}
                    formatter={(value) => [`${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(1)} °C`, "Forecast − Airport"]}
                  />
                  <Bar dataKey="diff" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                    {diffBars.map((entry) => (
                      <Cell key={entry.iso} fill={entry.diff >= 0 ? "var(--obs-color)" : "var(--fc-color)"} fillOpacity={0.85} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Notice title="No aligned pairs">Not enough recent observations within ±20 minutes of forecast hours to plot differences.</Notice>
          )}

          {/* Progressive Disclosure for Detailed Timestamps, Agreement & Archive Status */}
          <details className="sw-more-details">
            <summary>Timestamps, 24h agreement &amp; archive alignment</summary>
            <div className="live-disclosure-body">
              <SourceTelemetry
                obsAgeMinutes={combined.latestObs?.age_minutes ?? null}
                obsTimeIso={combined.latestObs?.report_time ?? null}
                obsTone={combined.latestObs?.freshness.tone ?? "neutral"}
                obsStatusLabel={combined.latestObs?.freshness.label}
                receiptTimeIso={combined.latestObs?.receipt_time ?? null}
                checkedAtIso={combined.latestObs?.retrieved_at ?? null}
                checkedAgeMinutes={combined.latestObs?.retrieval_age_minutes ?? null}
                lastAttemptAtIso={lastAttemptAt}
                checkError={error}
                forecastMeta={{
                  validTimeIso: combined.forecastInfo.valid_time,
                  retrievedAtIso: combined.forecastInfo.retrieved_at,
                  retrievalAgeMinutes: combined.forecastInfo.retrieval_age_minutes,
                }}
                nowMs={now}
              />
              <div className="dw-disclosure-bottom">
                <AgreementMetric
                  within2cPct={combined.consistency.within_2c_pct}
                  typicalDiffC={combined.consistency.mean_abs_diff_c}
                  matchedCount={combined.consistency.matched_count}
                  compact
                />
                <dl className="sw-details-strip">
                  <div>
                    <dt>AWC source receipt</dt>
                    <dd>{combined.latestObs?.receipt_time ? `${formatNptDetailed(combined.latestObs.receipt_time)} NPT` : "Unavailable"}</dd>
                  </div>
                  <div>
                    <dt>PostgreSQL archive (VNKT)</dt>
                    <dd>{archiveObs ? `${archiveObs.temp_c ?? "—"} °C · ${archiveAgeMin !== null ? formatRelativeMinutes(archiveAgeMin) : "—"}` : "Unavailable"}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}
