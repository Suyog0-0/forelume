import { ageText, formatNpt } from "../time";

export default function OpsPanel({ ops }) {
  if (!ops) return <div className="loading-card">Loading pipeline health…</div>;
  const completeness = ops.expected_24h > 0 ? Math.min(100, Math.round((ops.observations_24h / ops.expected_24h) * 100)) : 0;
  return (
    <section>
      <div className="ops-heading"><div><p className="eyebrow">System telemetry</p><h2>Pipeline health</h2></div><p className="small">Collection, freshness and verification coverage</p></div>
      <ul className="metric-list">
        <li><span>Newest airport report</span><strong>{ageText(ops.obs_age_minutes)}</strong></li>
        <li><span>Newest forecast snapshot</span><strong>{ageText(ops.forecast_age_minutes)}</strong></li>
        <li className="completeness-metric"><span>24-hour report completeness</span><strong>{ops.observations_24h} / {ops.expected_24h} reports</strong><div className="completeness-track" role="meter" aria-label="24-hour report completeness" aria-valuemin="0" aria-valuemax="100" aria-valuenow={completeness}><i style={{ width: `${completeness}%` }} /></div><small>{completeness}% received</small></li>
        <li><span>Stored observations</span><strong>{ops.counts.observations}</strong></li>
        <li><span>Stored forecasts</span><strong>{ops.counts.forecasts}</strong></li>
        <li><span>Scored comparison pairs</span><strong>{ops.counts.scored_pairs}</strong></li>
      </ul>
      <div className="ops-subhead"><h3>Latest runs</h3><span>Local ingestion history</span></div>
      <div className="table-wrap"><table className="ops-table">
        <thead><tr><th>Kind</th><th>Status</th><th>Started (Nepal)</th><th>New</th><th>Updated</th><th>Unchanged</th><th>Rejected</th></tr></thead>
        <tbody>{ops.last_runs.map((run) => <tr key={run.kind}>
          <td>{run.kind}</td><td><span className={`status-text${run.status === "failed" ? " is-error" : run.status === "ok" ? "" : " is-warning"}`}><i />{run.status}</span></td><td>{formatNpt(run.started_at)}</td>
          <td>{run.rows_inserted}</td><td>{run.rows_updated}</td><td>{run.rows_unchanged}</td><td>{run.rows_rejected}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="issues-row">
        <h3>Rejected values · 24h</h3>
        {ops.rejects_24h.length === 0 ? <p className="issue-clear"><i />No rejected values in the last 24 hours.</p> : <ul className="issue-list">{ops.rejects_24h.map((issue) => <li key={issue.rule}><strong>{issue.n}</strong> {issue.rule}</li>)}</ul>}
      </div>
    </section>
  );
}
