import type { ReactNode } from "react";
import type { OpsResponse } from "../contracts";
import { ageText, formatNpt } from "../time";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { operationName, readableName, statusName } from "../displayNames";

type Tone = "ok" | "danger" | "warn";
const statusTone = (status: string): Tone => (status === "ok" ? "ok" : status === "failed" ? "danger" : "warn");
const number = (value: number) => value.toLocaleString("en-US");
function Stat({ label, children }: { label: string; children: ReactNode }) {
  return <div className="stat"><dt>{label}</dt><dd>{children}</dd></div>;
}

export default function OpsPanel({ ops }: { ops: OpsResponse | null }) {
  const header = { id: "operations", title: "Pipeline health", description: "Ingestion status, archive freshness, and verification coverage." };
  if (!ops) return <Panel {...header}><Skeleton height={160} label="Loading pipeline health" /></Panel>;

  const completeness = ops.expected_24h > 0 ? Math.min(100, Math.round((ops.observations_24h / ops.expected_24h) * 100)) : 0;
  const metarFresh = ops.obs_age_minutes !== null && ops.obs_age_minutes <= 90;
  const forecastFresh = ops.forecast_age_minutes !== null && ops.forecast_age_minutes <= 240;
  const anyRunFailed = ops.last_runs.some((run) => run.status === "failed");
  const anyIssue = ops.rejects_24h.length > 0;

  const overallTone: Tone = anyRunFailed || !metarFresh ? (ops.obs_age_minutes !== null && ops.obs_age_minutes > 180 ? "danger" : "warn") : !forecastFresh ? "warn" : "ok";
  const overallLabel = overallTone === "ok" ? "All pipeline stages operating normally" : anyRunFailed ? "Ingestion run failed" : !metarFresh ? "Archive observations delayed" : "Forecast snapshot aging";

  return (
    <Panel
      {...header}
      actions={<StatusBadge tone={overallTone}>{overallLabel}</StatusBadge>}
      flush
    >
      <div className="ops-stages">
        <div className="ops-stage">
          <div className="ops-stage-top">
            <span>Airport archive (VNKT)</span>
            <StatusBadge tone={metarFresh ? "ok" : "warn"}>{metarFresh ? "Current" : "Delayed"}</StatusBadge>
          </div>
          <strong>{ageText(ops.obs_age_minutes)}</strong>
          <small>{number(ops.counts.observations)} total stored reports</small>
        </div>

        <div className="ops-stage">
          <div className="ops-stage-top">
            <span>Forecast ingestion</span>
            <StatusBadge tone={forecastFresh ? "ok" : "warn"}>{forecastFresh ? "Current" : "Aging"}</StatusBadge>
          </div>
          <strong>{ageText(ops.forecast_age_minutes)}</strong>
          <small>{number(ops.counts.forecasts)} stored forecast points</small>
        </div>

        <div className="ops-stage">
          <div className="ops-stage-top">
            <span>24h METAR completeness</span>
            <StatusBadge tone={completeness >= 85 ? "ok" : completeness >= 50 ? "warn" : "danger"}>{completeness}%</StatusBadge>
          </div>
          <strong>{ops.observations_24h} / {ops.expected_24h} reports</strong>
          <span className="meter" role="meter" aria-label="24-hour report completeness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness}>
            <i style={{ width: `${completeness}%` }} />
          </span>
        </div>

        <div className="ops-stage">
          <div className="ops-stage-top">
            <span>Verification pairs</span>
            <StatusBadge tone={ops.counts.scored_pairs > 0 ? "ok" : "neutral"}>{ops.counts.scored_pairs > 0 ? "Active" : "Waiting"}</StatusBadge>
          </div>
          <strong>{number(ops.counts.scored_pairs)}</strong>
          <small>{ops.rejects_24h.length === 0 ? "0 quality rejects (24h)" : `${ops.rejects_24h.reduce((s, r) => s + r.n, 0)} quality issues (24h)`}</small>
        </div>
      </div>

      <div className="panel-pad ops-diagnostics">
        <details className="sw-more-details" open={anyRunFailed || anyIssue}>
          <summary>Recent ingestion runs &amp; data quality logs</summary>
          <div className="ops-diag-body">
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
    </Panel>
  );
}
