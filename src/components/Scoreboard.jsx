import { useEffect, useState } from "react";
import { getScoreboard } from "../api";

const UNIT = { temp: "°C", dew: "°C", wind: "kt" };

export default function Scoreboard() {
  const [variable, setVariable] = useState("temp");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    getScoreboard(variable).then((result) => active && setData(result)).catch(() => active && setError("Could not load the scoreboard."));
    return () => { active = false; };
  }, [variable]);

  const rows = data?.rows || [];
  const buckets = [...new Set(rows.map((row) => row.lead_bucket))].sort();
  const models = [...new Set(rows.map((row) => row.model_label))];
  const cell = (bucket, model) => rows.find((row) => row.lead_bucket === bucket && row.model_label === model);

  return (
    <section>
      <div className="panel-heading">
        <div><p className="eyebrow">Skill</p><h2>Scoreboard</h2></div>
        <p className="small">MAE is lower-is-better. Bias is forecast minus observation.</p>
      </div>
      <p className="small">Persistence is the honest baseline: weather stays as it was at the forecast’s as-of time. Small samples need more data.</p>
      <div className="controls"><label>Variable<select value={variable} onChange={(event) => setVariable(event.target.value)}>
        <option value="temp">Temperature</option><option value="dew">Dew point</option><option value="wind">Wind speed</option>
      </select></label></div>
      {error && <p className="warn">{error}</p>}
      {rows.length === 0 && !error && <p className="small empty-note">No scored forecasts yet. Scores appear only after forecast times become observed.</p>}
      {rows.length > 0 && (
        <div className="table-wrap"><table className="scoreboard">
          <thead><tr><th>Lead time</th>{models.map((model) => <th key={model}>{model}</th>)}</tr></thead>
          <tbody>{buckets.map((bucket) => {
            const cells = models.map((model) => cell(bucket, model));
            const best = Math.min(...cells.filter((entry) => entry?.mae !== null).map((entry) => Number(entry.mae)));
            return <tr key={bucket}><td className="lead-cell">{bucket}</td>{cells.map((entry, index) => (
              <td key={models[index]} className={entry && Number(entry.mae) === best ? "best" : ""}>
                {entry ? <><strong>{entry.mae} {UNIT[variable]}</strong><span>Baseline {entry.mae_persistence ?? "n/a"}</span><span>bias {entry.bias === null ? "n/a" : `${entry.bias > 0 ? "+" : ""}${entry.bias}`} · n {entry.n}</span></> : "n/a"}
              </td>
            ))}</tr>;
          })}</tbody>
        </table></div>
      )}
    </section>
  );
}
