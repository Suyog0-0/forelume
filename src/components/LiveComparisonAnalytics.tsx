import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCachedResponse, getNepalWeather, getStationReport, isAbortError } from "../api";
import type { LatestResponse, NepalWeatherResponse, StationReportResponse } from "../contracts";
import { buildSimpleComparison, formatRelativeMinutes, parseNptIso } from "../simpleComparison";
import { formatNpt, formatNptDetailed } from "../time";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";

interface LiveComparisonAnalyticsProps {
  latestArchive: LatestResponse | null;
}

export default function LiveComparisonAnalytics({ latestArchive }: LiveComparisonAnalyticsProps) {
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(
    () => getCachedResponse<NepalWeatherResponse>("nepal-weather:forecast")?.data ?? null,
  );
  const [report, setReport] = useState<StationReportResponse | null>(
    () => getCachedResponse<StationReportResponse>("station-report")?.data ?? null,
  );
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getNepalWeather({ includeReport: false, signal: controller.signal }),
      getStationReport(false, controller.signal),
    ])
      .then(([fc, st]) => {
        setWeather(fc);
        setReport(st);
        setError("");
      })
      .catch((reason) => {
        if (!isAbortError(reason)) setError("Live source comparison could not be loaded.");
      });
    return () => controller.abort();
  }, []);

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

  const archiveObs = latestArchive?.observation;
  const archiveAgeMin = latestArchive?.age_minutes ?? null;

  return (
    <Panel
      id="live-source-analytics"
      className="dw-analytics-panel"
      title="Live source freshness & 24h temperature alignment"
      description="Real-time comparison of NOAA AWC live VNKT METAR observations, stored database archive, and Open-Meteo hourly output."
      actions={
        combined?.latestObs && (
          <StatusBadge tone={combined.latestObs.freshness.tone}>
            Live AWC: {formatRelativeMinutes(combined.latestObs.age_minutes, "Just reported")}
          </StatusBadge>
        )
      }
    >
      {error && <Notice tone="warn" title={error} />}
      {!combined && !error && <Skeleton height={360} label="Loading live source analytics" />}

      {combined && (
        <>
          {/* Source Timestamp Separation Matrix */}
          <div className="dw-freshness-matrix">
            <article className="dw-src-tile is-obs">
              <div className="dw-src-head">
                <span className="sw-source-marker is-obs" aria-hidden="true" />
                <div>
                  <h3>Live NOAA AWC METAR (VNKT)</h3>
                  <small>{combined.latestObs?.source === "awc-live" ? "Direct aviation weather feed" : "Archive fallback"}</small>
                </div>
                {combined.latestObs && (
                  <StatusBadge tone={combined.latestObs.freshness.tone}>{combined.latestObs.freshness.label}</StatusBadge>
                )}
              </div>
              <dl className="dw-src-dl">
                <div><dt>Observed temperature</dt><dd>{combined.latestObs?.temp_c ?? "—"} °C</dd></div>
                <div><dt>Observation time</dt><dd>{combined.latestObs ? `${formatNptDetailed(combined.latestObs.report_time)} NPT` : "—"}</dd></div>
                <div><dt>AWC receipt time</dt><dd>{combined.latestObs?.receipt_time ? `${formatNptDetailed(combined.latestObs.receipt_time)} NPT` : "Unavailable"}</dd></div>
                <div><dt>Last pulled by Forelume</dt><dd>{combined.latestObs?.retrieved_at ? `${formatNptDetailed(combined.latestObs.retrieved_at)} NPT` : "—"}</dd></div>
              </dl>
            </article>

            <article className="dw-src-tile is-fc">
              <div className="dw-src-head">
                <span className="sw-source-marker is-fc" aria-hidden="true" />
                <div>
                  <h3>Open-Meteo Blended Forecast</h3>
                  <small>Hourly model output for VNKT coordinates</small>
                </div>
                <StatusBadge tone="accent">Forecast</StatusBadge>
              </div>
              <dl className="dw-src-dl">
                <div><dt>Current estimate</dt><dd>{combined.forecastInfo.temp_c !== null ? `${combined.forecastInfo.temp_c.toFixed(1)} °C` : "—"}</dd></div>
                <div><dt>Forecast valid time</dt><dd>{combined.forecastInfo.valid_time ? `${formatNptDetailed(combined.forecastInfo.valid_time)} NPT` : "—"}</dd></div>
                <div><dt>Model update timestamp</dt><dd className="muted">Not published by blended endpoint</dd></div>
                <div><dt>Last pulled by Forelume</dt><dd>{formatNptDetailed(combined.forecastInfo.retrieved_at)} NPT</dd></div>
              </dl>
            </article>

            <article className="dw-src-tile">
              <div className="dw-src-head">
                <Icon name="database" size={16} />
                <div>
                  <h3>PostgreSQL Archive (VNKT)</h3>
                  <small>Scheduled ingestion store</small>
                </div>
                <StatusBadge tone={archiveAgeMin !== null && archiveAgeMin > 90 ? "warn" : archiveObs ? "ok" : "neutral"}>
                  {archiveAgeMin !== null ? formatRelativeMinutes(archiveAgeMin) : "Unavailable"}
                </StatusBadge>
              </div>
              <dl className="dw-src-dl">
                <div><dt>Archived temperature</dt><dd>{archiveObs?.temp_c ?? "—"} °C</dd></div>
                <div><dt>Newest archived report</dt><dd>{archiveObs ? `${formatNptDetailed(archiveObs.report_time)} NPT` : "—"}</dd></div>
                <div><dt>24h aligned pairs</dt><dd>{combined.consistency.matched_count} pairs (±20 min)</dd></div>
                <div><dt>24h typical difference</dt><dd>{combined.consistency.mean_abs_diff_c !== null ? `±${combined.consistency.mean_abs_diff_c.toFixed(1)} °C` : "Insufficient pairs"}</dd></div>
              </dl>
            </article>
          </div>

          {/* Dual Analytical Charts: 1) Temperature Overlay, 2) Forecast - Observed Bias */}
          <div className="dw-dual-charts">
            <div className="dw-chart-block">
              <div className="dw-chart-header">
                <h4>24-hour temperature comparison &amp; forecast</h4>
                <span>Orange = VNKT METAR · Blue dashed = Open-Meteo (°C, NPT)</span>
              </div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={combined.series} margin={{ left: -4, right: 12, top: 8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="iso" tickFormatter={(v) => formatNpt(String(v))} minTickGap={64} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                    <YAxis width={42} unit="°C" tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} />
                    <Tooltip
                      labelFormatter={(v) => `${formatNpt(String(v))} NPT`}
                      formatter={(value, name) => [value == null ? "Unavailable" : `${Number(value).toFixed(1)} °C`, String(name)]}
                    />
                    {combined.nowMarkerIso && (
                      <ReferenceLine x={combined.nowMarkerIso} stroke="var(--border-strong)" strokeDasharray="4 4" label={{ value: "Now", position: "insideTopLeft", fill: "var(--text-3)", fontSize: 11 }} />
                    )}
                    <Line type="monotone" dataKey="forecast_c" name="Open-Meteo forecast" stroke="var(--fc-color)" strokeWidth={2} strokeDasharray="6 4" dot={false} connectNulls isAnimationActive={false} />
                    <Line type="monotone" dataKey="observed_c" name="VNKT METAR" stroke="var(--obs-color)" strokeWidth={2.25} dot={{ r: 2.2, fill: "var(--obs-color)" }} connectNulls={false} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="dw-chart-block">
              <div className="dw-chart-header">
                <h4>Aligned temperature difference (Forecast − Observed)</h4>
                <span>Matched within ±20 min · Positive = forecast warmer</span>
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
                        formatter={(value) => [`${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(1)} °C`, "Forecast − Observed"]}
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
        </>
      )}
    </Panel>
  );
}
