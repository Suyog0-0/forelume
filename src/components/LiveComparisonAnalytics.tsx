import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCachedResponse, getNepalWeather, getStationReport, isAbortError } from "../api";
import type { LatestResponse, NepalWeatherResponse, StationReportResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso, type ComparisonPoint } from "../simpleComparison";
import { formatNpt, formatNptDetailed } from "../time";
import AgreementMetric from "./ui/AgreementMetric";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import SourceTelemetry from "./ui/SourceTelemetry";
import StatusBadge from "./ui/StatusBadge";

interface LiveComparisonAnalyticsProps {
  latestArchive: LatestResponse | null;
}

function LiveChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: ComparisonPoint }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">
        {formatNpt(p.iso)} NPT <span>· {p.is_future ? "Forecast hour" : "Observation window"}</span>
      </p>
      {p.observed_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--obs-color)" }} aria-hidden="true" />Airport observation</span>
          <strong>{p.observed_c.toFixed(1)} °C</strong>
        </div>
      )}
      {p.forecast_c !== null && (
        <div className="chart-tooltip-row">
          <span><i style={{ background: "var(--fc-color)" }} aria-hidden="true" />Open-Meteo forecast</span>
          <strong>{p.forecast_c.toFixed(1)} °C</strong>
        </div>
      )}
      {p.observed_c !== null && p.forecast_c !== null && (
        <p className="forecast-tooltip-meta">
          Difference: {(p.forecast_c - p.observed_c) > 0 ? "+" : ""}{(p.forecast_c - p.observed_c).toFixed(1)} °C (forecast − airport)
        </p>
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
  const [showObserved, setShowObserved] = useState(true);
  const [showForecast, setShowForecast] = useState(true);
  const [now, setNow] = useState(() => Date.now());

  const loadLiveSources = useCallback(async (force = false, signal?: AbortSignal) => {
    setRefreshing(true);
    setLastAttemptAt(new Date().toISOString());
    try {
      const [fc, st] = await Promise.all([
        getNepalWeather({ includeReport: false, signal }),
        getStationReport(force, signal),
      ]);
      setWeather(fc);
      setReport(st);
      setError("");
      setNow(Date.now());
    } catch (reason) {
      if (!isAbortError(reason)) setError("Live source comparison check failed. Showing last loaded values.");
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
    const merged: NepalWeatherResponse = { ...weather, station_report: { ...report } };
    return buildSimpleComparison(merged, now);
  }, [weather, report, now]);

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

  const fluctuation = useMemo(() => {
    if (!combined) return null;
    const obsTemps = combined.series.map((p) => p.observed_c).filter((v): v is number => v !== null);
    const fcPastTemps = combined.series.filter((p) => !p.is_future).map((p) => p.forecast_c).filter((v): v is number => v !== null);
    const obsSwing = obsTemps.length >= 2 ? Math.max(...obsTemps) - Math.min(...obsTemps) : null;
    const fcSwing = fcPastTemps.length >= 2 ? Math.max(...fcPastTemps) - Math.min(...fcPastTemps) : null;

    let diffTrend: "Widening" | "Narrowing" | "Steady" | null = null;
    if (diffBars.length >= 4) {
      const mid = Math.floor(diffBars.length / 2);
      const earlyAvg = diffBars.slice(0, mid).reduce((s, r) => s + Math.abs(r.diff), 0) / mid;
      const recentAvg = diffBars.slice(mid).reduce((s, r) => s + Math.abs(r.diff), 0) / (diffBars.length - mid);
      const delta = recentAvg - earlyAvg;
      diffTrend = delta > 0.35 ? "Widening" : delta < -0.35 ? "Narrowing" : "Steady";
    }
    return {
      obsMin: obsTemps.length ? Math.min(...obsTemps) : null,
      obsMax: obsTemps.length ? Math.max(...obsTemps) : null,
      obsSwing,
      fcSwing,
      diffTrend,
    };
  }, [combined, diffBars]);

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

  const timeDeltaMin = currentDiff
    ? Math.round((Date.parse(currentDiff.forecast_time) - Date.parse(currentDiff.obs_time)) / 60_000)
    : null;

  return (
    <Panel
      id="live-source-analytics"
      className="dw-analytics-panel"
      title="Airport observation vs forecast"
      description="Live Kathmandu Airport (VNKT) temperature alongside Open-Meteo model alignment and 24-hour fluctuation."
      actions={
        <div className="report-actions">
          {combined?.latestObs && (
            <StatusBadge tone={combined.latestObs.freshness.tone}>
              Live feed: {formatRelativeMinutes(combined.latestObs.age_minutes, "Just reported")}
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
      {!combined && !error && <Skeleton height={360} label="Loading live source analytics" />}

      {combined && (
        <>
          {/* Tier 1: Grouped Source Telemetry Strip (Observation vs Forecast Valid vs Retrieval) */}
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

          {/* Tier 2: Visual Comparison Bridge (Airport Temp vs Forecast Temp + Delta + Agreement + Fluctuation) */}
          <div className="dw-compare-bridge">
            <div className="dw-bridge-sources">
              <div className="dw-bridge-value is-obs">
                <span className="dw-bridge-label"><i aria-hidden="true" />Kathmandu Airport (VNKT)</span>
                <strong>{combined.latestObs?.temp_c != null ? `${combined.latestObs.temp_c.toFixed(1)} °C` : "—"}</strong>
                <small>{combined.latestObs?.source === "awc-live" ? "Direct METAR" : "Archive fallback"}</small>
              </div>

              <div className="dw-bridge-delta">
                <span className="dw-bridge-delta-kicker">Source difference</span>
                {currentDiff ? (
                  <>
                    <strong className={currentDiff.diff_c > 0.05 ? "is-warm" : currentDiff.diff_c < -0.05 ? "is-cool" : ""}>
                      {currentDiff.diff_c > 0.05 && <Icon name="trending-up" size={16} />}
                      {currentDiff.diff_c < -0.05 && <Icon name="trending-down" size={16} />}
                      <span>
                        {Math.abs(currentDiff.diff_c) < 0.1
                          ? "0.0 °C"
                          : `${currentDiff.diff_c > 0 ? "+" : "−"}${currentDiff.abs_diff_c.toFixed(1)} °C`}
                      </span>
                    </strong>
                    <span className="dw-bridge-dir">{diffDirection}</span>
                    {timeDeltaMin !== null && (
                      <span className="meta-sample-pill">
                        {Math.abs(timeDeltaMin) <= 2
                          ? "Aligned timestamps"
                          : timeDeltaMin > 0
                            ? `Report ${timeDeltaMin} min earlier`
                            : `Report ${Math.abs(timeDeltaMin)} min newer`}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="dw-bridge-unavailable">Needs aligned timestamp</span>
                )}
              </div>

              <div className="dw-bridge-value is-fc">
                <span className="dw-bridge-label"><i aria-hidden="true" />Open-Meteo Forecast</span>
                <strong>
                  {currentDiff
                    ? `${currentDiff.forecast_temp_c.toFixed(1)} °C`
                    : combined.forecastInfo.temp_c !== null
                      ? `${combined.forecastInfo.temp_c.toFixed(1)} °C`
                      : "—"}
                </strong>
                <small>
                  Hourly {currentDiff
                    ? `${formatNpt(currentDiff.forecast_time)} NPT`
                    : combined.forecastInfo.valid_time
                      ? `${formatNpt(combined.forecastInfo.valid_time)} NPT`
                      : "—"}
                </small>
              </div>
            </div>

            <div className="dw-bridge-analytics">
              <div className="fluctuation-card">
                <div className="agreement-head">
                  <span className="agreement-kicker">24h fluctuation &amp; trend</span>
                  {fluctuation?.diffTrend && <span className="meta-sample-pill">Gap {fluctuation.diffTrend.toLowerCase()}</span>}
                </div>
                {fluctuation && fluctuation.obsMin !== null && fluctuation.obsMax !== null ? (
                  <>
                    <strong className="fluctuation-range">
                      {fluctuation.obsMin.toFixed(0)}° – {fluctuation.obsMax.toFixed(0)}°C
                      <span>{fluctuation.obsSwing?.toFixed(1)}°C swing</span>
                    </strong>
                    <p className="fluctuation-sub">
                      Airport observed range vs {fluctuation.fcSwing !== null ? `${fluctuation.fcSwing.toFixed(1)}°C` : "—"} forecast range
                    </p>
                  </>
                ) : (
                  <p className="agreement-empty-note">Insufficient 24-hour airport history to measure swing.</p>
                )}
              </div>

              <AgreementMetric
                within2cPct={combined.consistency.within_2c_pct}
                typicalDiffC={combined.consistency.mean_abs_diff_c}
                matchedCount={combined.consistency.matched_count}
              />
            </div>
          </div>

          {/* Tier 3: Synchronized Interactive Charts */}
          <div className="dw-dual-charts">
            <div className="dw-chart-block">
              <div className="dw-chart-header">
                <h4>24-hour temperature &amp; fluctuation</h4>
                <div className="sw-comp-legend" role="group" aria-label="Toggle series">
                  <button
                    type="button"
                    className={`sw-legend-pill${showObserved ? " is-active is-obs" : ""}`}
                    aria-pressed={showObserved}
                    onClick={() => setShowObserved((v) => !v)}
                  >
                    <span className="sw-legend-dot is-obs" aria-hidden="true" />
                    Airport (VNKT)
                  </button>
                  <button
                    type="button"
                    className={`sw-legend-pill${showForecast ? " is-active is-fc" : ""}`}
                    aria-pressed={showForecast}
                    onClick={() => setShowForecast((v) => !v)}
                  >
                    <span className="sw-legend-dash is-fc" aria-hidden="true" />
                    Open-Meteo
                  </button>
                </div>
              </div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={combined.series} margin={{ left: -4, right: 12, top: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                    {firstIso && combined.nowMarkerIso && <ReferenceArea x1={firstIso} x2={combined.nowMarkerIso} fill="var(--obs-tint)" fillOpacity={1} />}
                    <XAxis dataKey="iso" tickFormatter={(v) => formatNpt(String(v))} minTickGap={64} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                    <YAxis width={42} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} />
                    <Tooltip content={<LiveChartTooltip />} />
                    {combined.nowMarkerIso && (
                      <ReferenceLine x={combined.nowMarkerIso} stroke="var(--border-strong)" strokeDasharray="4 4" label={{ value: "Now", position: "insideTopLeft", fill: "var(--text-3)", fontSize: 11 }} />
                    )}
                    {showForecast && (
                      <Line type="monotone" dataKey="forecast_c" name="Open-Meteo forecast" stroke="var(--fc-color)" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                    )}
                    {showObserved && (
                      <Line type="monotone" dataKey="observed_c" name="VNKT METAR" stroke="var(--obs-color)" strokeWidth={2.25} dot={{ r: 2.2, fill: "var(--obs-color)" }} connectNulls={false} isAnimationActive={false} />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="dw-chart-block">
              <div className="dw-chart-header">
                <h4>Aligned difference (Forecast − Airport)</h4>
                <span>±20 min pairs · Warm = forecast warmer</span>
              </div>
              {diffBars.length > 0 ? (
                <div className="chart-wrap compact">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={diffBars} margin={{ left: -4, right: 12, top: 8, bottom: 0 }}>
                      <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="iso" tickFormatter={(v) => formatNpt(String(v))} minTickGap={56} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                      <YAxis width={42} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                      <ReferenceLine y={0} stroke="var(--border-strong)" />
                      <Tooltip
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
            </div>
          </div>

          {/* Tier 4: Progressive Disclosure for Raw Archive & Timestamp Metadata */}
          <details className="sw-more-details">
            <summary>Source timing &amp; PostgreSQL archive status</summary>
            <dl className="sw-details-strip">
              <div>
                <dt>AWC source receipt</dt>
                <dd>{combined.latestObs?.receipt_time ? `${formatNptDetailed(combined.latestObs.receipt_time)} NPT` : "Unavailable"}</dd>
              </div>
              <div>
                <dt>Open-Meteo model clock</dt>
                <dd>Not published by blended endpoint</dd>
              </div>
              <div>
                <dt>PostgreSQL archive (VNKT)</dt>
                <dd>{archiveObs ? `${archiveObs.temp_c ?? "—"} °C · ${archiveAgeMin !== null ? formatRelativeMinutes(archiveAgeMin) : "—"}` : "Unavailable"}</dd>
              </div>
              <div>
                <dt>Comparison method</dt>
                <dd>Historical matched hours only (±20 min)</dd>
              </div>
            </dl>
          </details>
        </>
      )}
    </Panel>
  );
}
