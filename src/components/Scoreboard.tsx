import { useEffect, useState } from "react";
import { getCachedResponse, getScoreboard, isAbortError } from "../api";
import type { ScoreboardResponse, ScoreRow, Variable } from "../contracts";
import Panel from "./ui/Panel";
import Segmented from "./ui/Segmented";
import StatusBadge from "./ui/StatusBadge";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { leadBucketName, modelName } from "../displayNames";

const UNIT: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const VARIABLE_OPTIONS: { value: Variable; label: string; title: string }[] = [
  { value: "temp", label: "Temperature", title: "Temperature" },
  { value: "dew", label: "Dew point", title: "Dew point" },
  { value: "wind", label: "Wind", title: "Wind speed" },
];
const hasValue = (value: number | null): value is number => value !== null;
const signed = (value: number) => value > 0 ? `+${value}` : String(value);

export default function Scoreboard({ active: enabled = true }: { active?: boolean }) {
  const [variable, setVariable] = useState<Variable>("temp");
  const [rows, setRows] = useState<ScoreRow[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    const path = `/api/scoreboard?${new URLSearchParams({ variable })}`;
    const cached = getCachedResponse<ScoreboardResponse>(path);
    if (cached) {
      setRows(cached.data.rows);
      setError("");
      if (cached.isFresh) return;
    } else {
      setRows(null);
    }
    setError("");
    const controller = new AbortController();
    getScoreboard(variable, controller.signal)
      .then((result) => { setRows(result.rows); setError(""); })
      .catch((reason) => { if (!isAbortError(reason)) setError("Could not load the scoreboard."); });
    return () => controller.abort();
  }, [enabled, variable]);

  const buckets = [...new Set((rows ?? []).map((row) => row.lead_bucket))].sort();
  const models = [...new Map((rows ?? []).map((row) => [row.model_code, modelName(row.model_code, row.model_label)])).entries()];
  const findCell = (bucket: string, code: string) => rows?.find((row) => row.lead_bucket === bucket && row.model_code === code);

  return <Panel id="skill" className="scoreboard" title="Forecast performance" description="Mean absolute error (MAE) is lower-is-better. Bias is forecast minus observation. Persistence is the error from repeating the latest earlier observation." toolbar={<><Segmented label="Variable" value={variable} options={VARIABLE_OPTIONS} onChange={setVariable} /><p className="unit-note">Values in {UNIT[variable]}</p></>} flush>
    {error && <div className="panel-pad"><Notice tone="warn" title={error} /></div>}
    {rows === null && !error && <div className="panel-pad"><Skeleton height={180} label="Loading performance data" /></div>}
    {rows?.length === 0 && !error && <div className="panel-pad"><Notice title="No verified forecasts yet">Scores appear once a model prediction can be matched to an actual airport observation at the same time.</Notice></div>}
    {!!rows?.length && <TableWrap label="Forecast performance by model and lead time"><table className="data-table"><thead><tr><th scope="col">Model</th><th scope="col" className="num">MAE</th><th scope="col" className="num">Bias</th><th scope="col" className="num">Persistence</th><th scope="col" className="num col-samples">Samples</th></tr></thead>
      {buckets.map((bucket) => {
        const entries = models.map(([code]) => findCell(bucket, code));
        const maes = entries.flatMap((entry) => entry && entry.mae !== null ? [entry.mae] : []);
        const best = maes.length > 1 ? Math.min(...maes) : null;
        return <tbody key={bucket}><tr className="group-row"><th scope="colgroup" colSpan={5}>{leadBucketName(bucket)}</th></tr>
          {entries.map((entry, index) => entry ? <tr key={models[index][0]}><th scope="row"><span className="row-title">{models[index][1]}{best !== null && entry.mae === best && <StatusBadge tone="accent" title="Lowest MAE at this lead time">Best</StatusBadge>}</span><small className="sample-inline">{entry.n} verification pairs</small></th><td className="num strong">{entry.mae ?? "—"}</td><td className="num">{entry.bias === null ? "n/a" : signed(entry.bias)}</td><td className="num">{entry.mae_persistence ?? "n/a"}</td><td className="num muted col-samples">{entry.n}</td></tr> : <tr key={models[index][0]}><th scope="row"><span className="row-title">{models[index][1]}</span></th><td className="muted" colSpan={4}>No matched observations</td></tr>)}
        </tbody>;
      })}
    </table></TableWrap>}
  </Panel>;
}
