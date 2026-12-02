import { ageText, formatNpt } from "../time";

export default function OpsPanel({ ops }) {
  if (!ops) return <div className="loading-card">Loading pipeline health…</div>;
  const completeness = Math.round((ops.observations_24h / ops.expected_24h) * 100);
  return (
    <section>
      <div className="panel-heading"><div><p className="eyebrow">Operations</p><h2>Pipeline health</h2></div></div>
      <ul className="metric-list">
        <li><span>Newest airport report</span><strong>{ageText(ops.obs_age_minutes)}</strong></li>
        <li><span>Newest forecast snapshot</span><strong>{ageText(ops.forecast_age_minutes)}</strong></li>
        <li><span>24-hour report completeness</span><strong>{ops.observations_24h} / {ops.expected_24h} · {completeness}%</strong></li>
        <li><span>Stored rows</span><strong>{ops.counts.observations} obs · {ops.counts.forecasts} forecasts · {ops.counts.scored_pairs} pairs</strong></li>
      </ul>
      <h3>Latest runs</h3>
      <div className="table-wrap"><table>
        <thead><tr><th>Kind</th><th>Status</th><th>Started (Nepal)</th><th>New</th><th>Updated</th><th>Unchanged</th><th>Rejected</th></tr></thead>
        <tbody>{ops.last_runs.map((run) => <tr key={run.kind}>
          <td>{run.kind}</td><td className={run.status === "ok" ? "" : "warn"}>{run.status}</td><td>{formatNpt(run.started_at)}</td>
          <td>{run.rows_inserted}</td><td>{run.rows_updated}</td><td>{run.rows_unchanged}</td><td>{run.rows_rejected}</td>
        </tr>)}</tbody>
      </table></div>
      <h3>Rejected values in the last 24 hours</h3>
      {ops.rejects_24h.length === 0 ? <p className="small">None.</p> : <ul className="issue-list">{ops.rejects_24h.map((issue) => <li key={issue.rule}>{issue.rule}: {issue.n}</li>)}</ul>}
    </section>
  );
}
