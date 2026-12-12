import type { ReactNode } from "react";
import type { OpsResponse } from "../contracts";
import { ageText, formatNpt } from "../time";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { operationName, readableName, statusName } from "../displayNames";

type Tone = "ok" | "danger" | "warn";
const statusTone = (status: string): Tone => status === "ok" ? "ok" : status === "failed" ? "danger" : "warn";
const number = (value: number) => value.toLocaleString("en-US");
function Stat({ label, children }: { label: string; children: ReactNode }) { return <div className="stat"><dt>{label}</dt><dd>{children}</dd></div>; }

export default function OpsPanel({ ops }: { ops: OpsResponse | null }) {
  const header = { id: "operations", title: "Pipeline health", description: "Collection, freshness and verification coverage" };
  if (!ops) return <Panel {...header}><Skeleton height={96} label="Loading pipeline health" /></Panel>;
  const completeness = ops.expected_24h > 0 ? Math.min(100, Math.round((ops.observations_24h / ops.expected_24h) * 100)) : 0;
  return <Panel {...header} flush>
    <dl className="stats">
      <Stat label="Newest airport report">{ageText(ops.obs_age_minutes)}</Stat><Stat label="Newest forecast snapshot">{ageText(ops.forecast_age_minutes)}</Stat>
      <Stat label="24-hour report completeness"><span>{ops.observations_24h} / {ops.expected_24h} reports</span><span className="meter" role="meter" aria-label="24-hour report completeness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness}><i style={{ width: `${completeness}%` }} /></span><small>{completeness}% received</small></Stat>
      <Stat label="Stored observations">{number(ops.counts.observations)}</Stat><Stat label="Stored model forecasts">{number(ops.counts.forecasts)}</Stat><Stat label="Verified forecast pairs">{number(ops.counts.scored_pairs)}</Stat>
    </dl>
    <div className="section-block"><div className="subhead padded"><h3>Recent collection runs</h3><span>Weather data ingestion</span></div><TableWrap label="Recent weather data collection runs"><table className="data-table"><thead><tr><th scope="col">Data collected</th><th scope="col">Run status</th><th scope="col">Started (Nepal)</th><th scope="col" className="num">Added</th><th scope="col" className="num">Updated</th><th scope="col" className="num">Unchanged</th><th scope="col" className="num">Rejected</th></tr></thead><tbody>{ops.last_runs.map((run) => <tr key={run.kind}><td>{operationName(run.kind)}</td><td><StatusBadge tone={statusTone(run.status)}>{statusName(run.status)}</StatusBadge></td><td className="muted">{formatNpt(run.started_at)}</td><td className="num">{run.rows_inserted}</td><td className="num">{run.rows_updated}</td><td className="num">{run.rows_unchanged}</td><td className="num">{run.rows_rejected}</td></tr>)}</tbody></table></TableWrap></div>
    <div className="section-block issues"><div className="subhead padded"><h3>Data quality checks</h3><span>Last 24 hours</span></div><div className="issues-body">{ops.rejects_24h.length === 0 ? <StatusBadge tone="ok" className="badge-plain">No data quality issues in the last 24 hours.</StatusBadge> : <ul className="issue-list">{ops.rejects_24h.map((issue) => <li key={issue.rule}><strong>{issue.n}</strong> {readableName(issue.rule)}</li>)}</ul>}</div></div>
  </Panel>;
}
