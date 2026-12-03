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
    <section className="scoreboard">
      <div className="panel-heading">
        <div><p className="eyebrow">Verification</p><h2>Forecast performance</h2></div>
      </div>
      <p className="scoreboard-intro">Evaluate how accurately each model predicts airport conditions. Mean absolute error (MAE) is lower-is-better; bias is forecast minus observation.</p>
      <div className="controls"><label>Variable<select value={variable} onChange={(event) => setVariable(event.target.value)}>
        <option value="temp">Temperature</option><option value="dew">Dew point</option><option value="wind">Wind speed</option>
      </select></label></div>
      {error && <p className="warn">{error}</p>}
      {!data && !error && <p className="loading-state">Loading performance data…</p>}
      {data && rows.length === 0 && !error && <div className="empty-state"><strong>No verified forecasts yet</strong><p>Scores appear once a model prediction can be matched to an actual airport observation at the same time.</p></div>}
      {rows.length > 0 && (
        <div className="score-groups">{buckets.map((bucket) => {
            const cells = models.map((model) => cell(bucket, model));
            const best = Math.min(...cells.filter((entry) => entry?.mae !== null).map((entry) => Number(entry.mae)));
            return <section className="score-bucket" key={bucket}>
              <h3>{bucket}<span>lead time</span></h3>
              {cells.map((entry, index) => (
                <div className={`score-model${entry && Number(entry.mae) === best ? " is-best" : ""}`} key={models[index]}>
                  <div className="score-model-top"><strong>{models[index]}</strong>{entry && <span>n = {entry.n}</span>}</div>
                  {entry ? <div className="score-values">
                    <span><small>MAE</small><b>{entry.mae ?? "—"} {UNIT[variable]}</b></span>
                    <span><small>Bias</small><b>{entry.bias === null ? "n/a" : `${entry.bias > 0 ? "+" : ""}${entry.bias}`} {UNIT[variable]}</b></span>
                    <span><small>Persistence</small><b>{entry.mae_persistence ?? "n/a"} {UNIT[variable]}</b></span>
                  </div> : <p className="small">No scored samples</p>}
                </div>
              ))}
            </section>;
          })}</div>
      )}
    </section>
  );
}
