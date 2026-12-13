import type { LatestResponse, NepalWeatherResponse, OpsResponse, StationReportResponse } from "../contracts";
import { classifyReportFreshness, formatRelativeMinutes } from "../simpleComparison";
import { pickNewestObservation } from "../weatherTruth";
import { ageText, formatNpt } from "../time";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { operationName, readableName, statusName } from "../displayNames";

type Tone = "ok" | "danger" | "warn" | "neutral";
const statusTone = (status: string): Tone => (status === "ok" ? "ok" : status === "failed" ? "danger" : "warn");
const number = (value: number) => value.toLocaleString("en-US");

function ageSinceIso(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.max(0, Math.round((nowMs - ms) / 60_000)) : null;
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
  const header = {
    id: "operations",
    title: "Data reliability",
    description: "Whether Kathmandu airport observations, forecasts, and archive storage are healthy and up to date.",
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
        ? { badge: "Delayed", tone: "warn", value: anyIssue ? `${rejectCount} rejected rows` : "Archive behind live", detail: `${number(ops.counts.scored_pairs)} verified pairs stored` }
        : { badge: "Healthy", tone: "ok", value: "Operating normally", detail: `${number(ops.counts.scored_pairs)} verified pairs · 0 rejects` };

  const overallTone: Tone =
    airportStatus.tone === "danger" || pipelineStatus.tone === "danger"
      ? "danger"
      : airportStatus.tone === "warn" || forecastStatus.tone === "warn" || archiveStatus.tone === "warn" || pipelineStatus.tone === "warn"
        ? "warn"
        : "ok";
  const overallLabel =
    overallTone === "ok"
      ? "All data sources healthy"
      : pipelineStatus.tone === "danger"
        ? "Collection issue detected"
        : airportStatus.tone !== "ok"
          ? `Airport observations: ${airportStatus.badge.toLowerCase()}`
          : archiveStatus.tone !== "ok"
            ? `Historical archive: ${archiveStatus.badge.toLowerCase()}`
            : "Attention needed";

  return (
    <Panel
      {...header}
      actions={<StatusBadge tone={overallTone}>{overallLabel}</StatusBadge>}
      flush
    >
      <div className="reliability-summary-strip" aria-label="System reliability overview">
        <div className="reliability-item">
          <div className="reliability-item-top">
            <span>Airport observations</span>
            <StatusBadge tone={airportStatus.tone}>{airportStatus.badge}</StatusBadge>
          </div>
          <strong>{airportStatus.value}</strong>
          <small>{airportStatus.detail}</small>
        </div>

        <div className="reliability-item">
          <div className="reliability-item-top">
            <span>Forecast data</span>
            <StatusBadge tone={forecastStatus.tone}>{forecastStatus.badge}</StatusBadge>
          </div>
          <strong>{forecastStatus.value}</strong>
          <small>{forecastStatus.detail}</small>
        </div>

        <div className="reliability-item">
          <div className="reliability-item-top">
            <span>Historical archive</span>
            <StatusBadge tone={archiveStatus.tone}>{archiveStatus.badge}</StatusBadge>
          </div>
          <strong>{archiveStatus.value}</strong>
          <small>{archiveStatus.detail}</small>
        </div>

        <div className="reliability-item">
          <div className="reliability-item-top">
            <span>Data pipeline</span>
            <StatusBadge tone={pipelineStatus.tone}>{pipelineStatus.badge}</StatusBadge>
          </div>
          <strong>{pipelineStatus.value}</strong>
          <small>{pipelineStatus.detail}</small>
        </div>
      </div>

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
