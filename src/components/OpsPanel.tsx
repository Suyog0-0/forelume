import { useEffect, useMemo, useState } from "react";
import { getHealth, isAbortError } from "../api";
import type { HealthResponse, LatestResponse, NepalWeatherResponse, OpsResponse, StationReportResponse } from "../contracts";
import { classifyReportFreshness, formatRelativeMinutes } from "../simpleComparison";
import { pickNewestObservation } from "../weatherTruth";
import { ageText, formatNpt } from "../time";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { useWorldData, type OpsData, type OpsNode } from "./world/worldData";
import { operationName, readableName, statusName } from "../displayNames";

type Tone = "ok" | "danger" | "warn" | "neutral";
const statusTone = (status: string): Tone => (status === "ok" ? "ok" : status === "failed" ? "danger" : "warn");
const number = (value: number) => value.toLocaleString("en-US");

function ageSinceIso(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.max(0, Math.round((nowMs - ms) / 60_000)) : null;
}

/** Hands the panel's own verdicts to the 3D view, so the two can never disagree. */
function OpsScene({ data }: { data: OpsData }) {
  const key = JSON.stringify(data);
  useWorldData("operations", useMemo(() => JSON.parse(key) as OpsData, [key]));
  return null;
}

export default function OpsPanel({
  ops,
  latest,
  stationReport,
  weather,
}: {
  ops: OpsResponse | null;
  latest?: LatestResponse | null;
  stationReport?: StationReportResponse | null;
  weather?: NepalWeatherResponse | null;
}) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then((result) => { setHealth(result); setHealthError(""); })
      .catch((reason) => { if (!isAbortError(reason)) setHealthError(reason instanceof Error ? reason.message : "Health check failed"); });
    return () => controller.abort();
  }, []);

  const header = {
    id: "operations",
    title: "System layers",
    description: "Each layer can fail on its own: the app, its database, the outside weather sources, the collection jobs, and how recent the data is.",
  };
  if (!ops && !latest && !stationReport) {
    return <Panel {...header}><Skeleton height={150} label="Loading data reliability" /></Panel>;
  }

  const nowMs = Date.now();
  const canonicalObs = pickNewestObservation(stationReport?.observation, latest?.observation);
  const liveObsAge = ageSinceIso(canonicalObs?.report_time, nowMs) ?? latest?.age_minutes ?? ops?.obs_age_minutes ?? null;
  const liveFreshness = classifyReportFreshness(liveObsAge);

  const airportStatus: { badge: string; tone: Tone; value: string; detail: string } = !canonicalObs
    ? {
        badge: stationReport?.status === "unavailable" ? "Temporarily unavailable" : "Unavailable",
        tone: "warn",
        value: "No live report",
        detail: "Waiting for next Kathmandu Airport (VNKT) report",
      }
    : liveObsAge !== null && liveObsAge > 180
      ? {
          badge: "Stale",
          tone: "danger",
          value: `Reported ${formatRelativeMinutes(liveObsAge, "just now")}`,
          detail: "Airport report is older than 3 hours",
        }
      : liveObsAge !== null && liveObsAge > 60
        ? {
            badge: "Delayed",
            tone: "warn",
            value: `Reported ${formatRelativeMinutes(liveObsAge, "just now")}`,
            detail: "Kathmandu Airport (VNKT) · slower than normal",
          }
        : {
            badge: "Available",
            tone: liveFreshness.tone === "danger" ? "warn" : "ok",
            value: liveObsAge !== null ? formatRelativeMinutes(liveObsAge, "Just reported") : "Report received",
            detail: "Kathmandu Airport (VNKT) · on schedule",
          };

  const hasLiveForecast = Boolean(weather?.forecast?.hourly?.temperature_2m?.length);
  const fcRetrievedAge = ageSinceIso(weather?.forecast_retrieved_at, nowMs);
  const forecastStatus: { badge: string; tone: Tone; value: string; detail: string } = hasLiveForecast
    ? {
        badge: "Available",
        tone: "ok",
        value: "Open-Meteo active",
        detail: fcRetrievedAge !== null ? `Checked ${formatRelativeMinutes(fcRetrievedAge, "just now")}` : "Hourly 7-day model ready",
      }
    : ops?.forecast_age_minutes !== null && ops?.forecast_age_minutes !== undefined
      ? {
          badge: ops.forecast_age_minutes <= 240 ? "Available" : "Stale",
          tone: ops.forecast_age_minutes <= 240 ? "ok" : "warn",
          value: `Snapshot ${ageText(ops.forecast_age_minutes)}`,
          detail: "Stored model forecast archive",
        }
      : {
          badge: "Unavailable",
          tone: "warn",
          value: "Checking forecast",
          detail: "Waiting for Open-Meteo response",
        };

  const completeness = ops && ops.expected_24h > 0 ? Math.min(100, Math.round((ops.observations_24h / ops.expected_24h) * 100)) : null;
  const archiveFresh = ops?.obs_age_minutes !== null && ops?.obs_age_minutes !== undefined && ops.obs_age_minutes <= 90;
  const archiveStale = ops?.obs_age_minutes !== null && ops?.obs_age_minutes !== undefined && ops.obs_age_minutes > 240;
  const archiveStatus: { badge: string; tone: Tone; value: string; detail: string } = !ops
    ? { badge: "Checking", tone: "neutral", value: "Loading archive", detail: "Reading PostgreSQL history" }
    : {
        badge: archiveStale ? "Stale" : archiveFresh && (completeness ?? 100) >= 80 ? "Healthy" : "Delayed",
        tone: archiveStale ? "danger" : archiveFresh && (completeness ?? 100) >= 80 ? "ok" : "warn",
        value: ops.obs_age_minutes !== null ? `Updated ${ageText(ops.obs_age_minutes)}` : "No recent sync",
        detail: `${ops.observations_24h}/${ops.expected_24h} reports retained in 24h (${completeness ?? 0}%)`,
      };

  const anyRunFailed = ops?.last_runs.some((run) => run.status === "failed") ?? false;
  const rejectCount = ops?.rejects_24h.reduce((s, r) => s + r.n, 0) ?? 0;
  const anyIssue = rejectCount > 0;
  const pipelineStatus: { badge: string; tone: Tone; value: string; detail: string } = !ops
    ? { badge: "Checking", tone: "neutral", value: "Checking runs", detail: "Inspecting background ingestion" }
    : anyRunFailed
      ? { badge: "Failed", tone: "danger", value: "Collection error", detail: "Expand technical logs below for details" }
      : anyIssue || archiveStatus.tone !== "ok"
        ? { badge: "Delayed", tone: "warn", value: anyIssue ? `${rejectCount} rejected rows` : "Stored reports lag the live feed", detail: `Newest stored report ${ageText(ops.obs_age_minutes)} · ${number(ops.counts.scored_pairs)} verified pairs stored` }
        : { badge: "Healthy", tone: "ok", value: "Operating normally", detail: `${number(ops.counts.scored_pairs)} verified pairs · 0 rejects` };

  const sources = health?.external_sources ? Object.entries(health.external_sources) : [];
  const sourcesDown = sources.filter(([, probe]) => probe.status !== "available");
  const sourceLabel = (key: string) => (key === "aviation_weather_center" ? "NOAA Aviation Weather Center" : key === "open_meteo" ? "Open-Meteo" : readableName(key));
  type Layer = { name: string; scope: string; badge: string; tone: Tone; value: string; detail: string };
  const layers: Layer[] = [
    {
      name: "App and API",
      scope: "Forelume's web app and its read-only data API",
      ...(health
        ? { badge: "Reachable", tone: "ok" as Tone, value: `API answered in ${health.api.latency_ms} ms`, detail: "Health check request succeeded" }
        : ops || latest || stationReport
          ? { badge: healthError ? "Partly reachable" : "Checking", tone: (healthError ? "warn" : "neutral") as Tone, value: "Data requests are answering", detail: healthError ? `Health check: ${healthError}` : "Waiting for the health check" }
          : { badge: "Unreachable", tone: "danger" as Tone, value: "No API response", detail: healthError || "Requests are failing" }),
    },
    {
      name: "Database",
      scope: "Neon PostgreSQL archive the API reads from",
      ...(health
        ? health.database.status === "connected"
          ? { badge: "Connected", tone: "ok" as Tone, value: health.database.latency_ms !== undefined ? `Query in ${health.database.latency_ms} ms` : "Query succeeded", detail: "Read-only health query" }
          : { badge: "Unavailable", tone: "danger" as Tone, value: "Database not answering", detail: health.database.code ? `Error code ${health.database.code}` : "Health query failed" }
        : ops
          ? { badge: "Answering", tone: "ok" as Tone, value: "Archive counts loaded", detail: healthError ? "Health check unavailable; archive query succeeded" : "Waiting for the health check" }
          : { badge: "Checking", tone: "neutral" as Tone, value: "Not yet confirmed", detail: healthError || "Waiting for the health check" }),
    },
    {
      name: "Weather sources",
      scope: "Outside services Forelume collects from, probed from the server",
      ...(sources.length
        ? sourcesDown.length
          ? { badge: `${sourcesDown.length} of ${sources.length} down`, tone: "warn" as Tone, value: sourcesDown.map(([key, probe]) => `${sourceLabel(key)}${probe.http_status ? ` (HTTP ${probe.http_status})` : probe.error ? ` (${probe.error})` : ""}`).join(", "), detail: "Collection from this source will lag until it recovers" }
          : { badge: "Available", tone: "ok" as Tone, value: sources.map(([key, probe]) => `${sourceLabel(key)} ${probe.latency_ms} ms`).join(" · "), detail: "Probe results are cached for up to 30 s" }
        : { badge: health || healthError ? "Unknown" : "Checking", tone: "neutral" as Tone, value: "No probe result", detail: healthError ? "Health check unavailable" : "Waiting for the health check" }),
    },
    { name: "Ingestion", scope: "Scheduled jobs that store reports and forecasts", badge: pipelineStatus.badge, tone: pipelineStatus.tone, value: pipelineStatus.value, detail: pipelineStatus.detail },
    {
      name: "Data freshness",
      scope: "How old the newest airport report and model snapshot are",
      badge: airportStatus.badge === "Available" ? "Current" : airportStatus.badge,
      tone: airportStatus.tone === "ok" && forecastStatus.tone === "ok" ? "ok" : airportStatus.tone === "danger" ? "danger" : "warn",
      value: canonicalObs && liveObsAge !== null ? `Airport report ${formatRelativeMinutes(liveObsAge, "just now").toLowerCase()}` : "No airport report yet",
      detail: `${archiveStatus.detail} · model ${forecastStatus.detail.toLowerCase()}`,
    },
  ];
  const probe = (key: string): OpsNode => {
    const found = health?.external_sources?.[key];
    if (!found) return { tone: "neutral", badge: healthError ? "Unknown" : "Checking", value: "No probe result", detail: healthError ? "Health check unavailable" : "Waiting for the health check" };
    return found.status === "available"
      ? { tone: "ok", badge: "Available", value: `Answered in ${found.latency_ms} ms`, detail: "Probed from the server" }
      : { tone: "danger", badge: "Not answering", value: found.http_status ? `HTTP ${found.http_status}` : found.error ?? "Probe failed", detail: "Collection from this source will lag until it recovers" };
  };
  const [app, database, , ingestion, freshness] = layers;
  const scene: OpsData = {
    app, database, ingestion, freshness,
    awc: probe("aviation_weather_center"), openMeteo: probe("open_meteo"),
    stored24h: ops?.observations_24h ?? null, expected24h: ops?.expected_24h ?? null,
  };
  const attention = layers.filter((layer) => layer.tone === "danger" || layer.tone === "warn");
  const layerTone: Tone = attention.some((layer) => layer.tone === "danger") ? "danger" : attention.length ? "warn" : layers.some((layer) => layer.tone === "neutral") ? "neutral" : "ok";
  const layerLabel = attention.length ? `Attention: ${attention.map((layer) => layer.name).join(", ")}` : layerTone === "neutral" ? "Checking layers" : "All five layers normal";

  return (
    <Panel
      {...header}
      actions={<StatusBadge tone={layerTone}>{layerLabel}</StatusBadge>}
      flush
    >
      <OpsScene data={scene} />
      <ol className="ops-layers" aria-label="System layers, from the app down to the data">
        {layers.map((layer) => (
          <li className={`ops-layer is-${layer.tone}`} key={layer.name}>
            <div className="ops-layer-name">
              <strong>{layer.name}</strong>
              <small>{layer.scope}</small>
            </div>
            <StatusBadge tone={layer.tone}>{layer.badge}</StatusBadge>
            <div className="ops-layer-evidence">
              <span>{layer.value}</span>
              <small>{layer.detail}</small>
            </div>
          </li>
        ))}
      </ol>

      {ops && (
        <div className="panel-pad ops-diagnostics">
          <details className="sw-more-details" open={anyRunFailed || anyIssue}>
            <summary>Technical diagnostics · Ingestion logs, database counts &amp; quality checks</summary>
            <div className="ops-diag-body">
              <div className="ops-stages" style={{ border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)" }}>
                <div className="ops-stage">
                  <div className="ops-stage-top">
                    <span>Stored METAR reports</span>
                    <StatusBadge tone={archiveFresh ? "ok" : "warn"}>{archiveFresh ? "Current" : "Delayed"}</StatusBadge>
                  </div>
                  <strong>{number(ops.counts.observations)}</strong>
                  <small>Last stored {ageText(ops.obs_age_minutes)}</small>
                </div>
                <div className="ops-stage">
                  <div className="ops-stage-top">
                    <span>Stored forecast points</span>
                    <StatusBadge tone={(ops.forecast_age_minutes ?? 999) <= 240 ? "ok" : "warn"}>
                      {(ops.forecast_age_minutes ?? 999) <= 240 ? "Current" : "Aging"}
                    </StatusBadge>
                  </div>
                  <strong>{number(ops.counts.forecasts)}</strong>
                  <small>Snapshot {ageText(ops.forecast_age_minutes)}</small>
                </div>
                <div className="ops-stage">
                  <div className="ops-stage-top">
                    <span>24h completeness</span>
                    <StatusBadge tone={(completeness ?? 0) >= 85 ? "ok" : (completeness ?? 0) >= 50 ? "warn" : "danger"}>{completeness ?? 0}%</StatusBadge>
                  </div>
                  <strong>{ops.observations_24h} / {ops.expected_24h} reports</strong>
                  <span className="meter" role="meter" aria-label="24-hour report completeness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness ?? 0}>
                    <i style={{ width: `${completeness ?? 0}%` }} />
                  </span>
                </div>
                <div className="ops-stage">
                  <div className="ops-stage-top">
                    <span>Verification pairs</span>
                    <StatusBadge tone={ops.counts.scored_pairs > 0 ? "ok" : "neutral"}>{ops.counts.scored_pairs > 0 ? "Active" : "Waiting"}</StatusBadge>
                  </div>
                  <strong>{number(ops.counts.scored_pairs)}</strong>
                  <small>{rejectCount === 0 ? "0 quality rejects (24h)" : `${rejectCount} quality issues (24h)`}</small>
                </div>
              </div>

              <TableWrap label="Recent weather data collection runs">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Data collected</th>
                      <th scope="col">Status</th>
                      <th scope="col">Started (NPT)</th>
                      <th scope="col" className="num">Added</th>
                      <th scope="col" className="num">Updated</th>
                      <th scope="col" className="num">Unchanged</th>
                      <th scope="col" className="num">Rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ops.last_runs.map((run) => (
                      <tr key={run.kind}>
                        <td>{operationName(run.kind)}</td>
                        <td><StatusBadge tone={statusTone(run.status)}>{statusName(run.status)}</StatusBadge></td>
                        <td className="muted">{formatNpt(run.started_at)}</td>
                        <td className="num">{run.rows_inserted}</td>
                        <td className="num">{run.rows_updated}</td>
                        <td className="num">{run.rows_unchanged}</td>
                        <td className="num">{run.rows_rejected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>

              <div className="ops-dq-row">
                {ops.rejects_24h.length === 0 ? (
                  <StatusBadge tone="ok" className="badge-plain">No data quality issues in the last 24 hours.</StatusBadge>
                ) : (
                  <ul className="issue-list">
                    {ops.rejects_24h.map((issue) => <li key={issue.rule}><strong>{issue.n}</strong> {readableName(issue.rule)}</li>)}
                  </ul>
                )}
              </div>
            </div>
          </details>
        </div>
      )}
    </Panel>
  );
}
