import { useEffect, useMemo, useState } from "react";
import { getCachedResponse, getScoreboard, isAbortError } from "../api";
import type { ScoreboardResponse, ScoreRow, Variable } from "../contracts";
import Panel from "./ui/Panel";
import Segmented from "./ui/Segmented";
import StatusBadge from "./ui/StatusBadge";
import { StatusIcon } from "./icons/AppIcon";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { leadBucketName, modelName } from "../displayNames";
import ScoreDotPlot from "./charts/ScoreDotPlot";
import { useWorldData, type ScoreData } from "./world/worldData";

const UNIT: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const VARIABLE_OPTIONS: { value: Variable; label: string; title: string }[] = [
  { value: "temp", label: "Temperature", title: "Temperature" },
  { value: "dew", label: "Dew point", title: "Dew point" },
  { value: "wind", label: "Wind", title: "Wind speed" },
];
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
// Below this many matched pairs a lowest-MAE row is noise, not a ranking.
const MIN_RANK_SAMPLES = 5;

export default function Scoreboard({ active: enabled = true }: { active?: boolean }) {
  const [variable, setVariable] = useState<Variable>("temp");
  const [rows, setRows] = useState<ScoreRow[] | null>(null);
  const [rowsFor, setRowsFor] = useState<Variable>("temp");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const path = `/api/scoreboard?${new URLSearchParams({ variable })}`;
    const cached = getCachedResponse<ScoreboardResponse>(path);
    if (cached) {
      setRows(cached.data.rows);
      setRowsFor(variable);
      setError("");
      if (cached.isFresh) return;
    } else {
      setRows(null);
    }
    setError("");
    const controller = new AbortController();
    getScoreboard(variable, controller.signal)
      .then((result) => { setRows(result.rows); setRowsFor(variable); setError(""); })
      .catch((reason) => { if (!isAbortError(reason)) setError("Could not load the scoreboard."); });
    return () => controller.abort();
  }, [enabled, variable, attempt]);

  const scene = useMemo<ScoreData | null | undefined>(() => {
    if (rows === null) return error ? null : undefined;
    if (rowsFor !== variable) return undefined;
    return {
      unit: UNIT[variable],
      variable,
      arms: rows
        .filter((row): row is ScoreRow & { mae: number } => row.mae !== null)
        .sort((a, b) => a.lead_bucket.localeCompare(b.lead_bucket) || a.model_code.localeCompare(b.model_code))
        .map((row) => ({ code: row.model_code, label: modelName(row.model_code, row.model_label), bucket: row.lead_bucket, bucketLabel: leadBucketName(row.lead_bucket), n: row.n, mae: row.mae, persistence: row.mae_persistence, ranked: row.n >= MIN_RANK_SAMPLES })),
    };
  }, [rows, rowsFor, variable, error]);
  useWorldData("scoreboard", scene);

  const buckets = [...new Set((rows ?? []).map((row) => row.lead_bucket))].sort();
  const models = [...new Map((rows ?? []).map((row) => [row.model_code, modelName(row.model_code, row.model_label)])).entries()];
  const findCell = (bucket: string, code: string) => rows?.find((row) => row.lead_bucket === bucket && row.model_code === code);

  const maxSamples = rows ? rows.reduce((m, r) => Math.max(m, r.n), 0) : 0;
  const bestRow = useMemo(() => {
    const scored = (rows ?? []).filter((r): r is ScoreRow & { mae: number } => r.mae !== null && r.n >= MIN_RANK_SAMPLES);
    if (!scored.length) return null;
    return scored.reduce((best, r) => (r.mae < best.mae ? r : best), scored[0]);
  }, [rows]);

  return (
    <Panel
      id="skill"
      className="scoreboard"
      title="Forecast performance"
      description="Average error (MAE) per model and lead time, set against simply repeating the last airport report."
      toolbar={
        <>
          <Segmented label="Variable" value={variable} options={VARIABLE_OPTIONS} onChange={setVariable} />
          <p className="unit-note">{rows === null ? `MAE in ${UNIT[variable]} · loading samples…` : `MAE in ${UNIT[variable]} · up to ${maxSamples} matched sample${maxSamples === 1 ? "" : "s"} per row`}</p>
        </>
      }
      flush
    >
      {error && (
        <div className="panel-pad">
          <Notice tone="warn" title={error}>
            <button type="button" className="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
          </Notice>
        </div>
      )}
      {rows === null && !error && <div className="panel-pad"><Skeleton height={180} label="Loading performance data" /></div>}
      {rows?.length === 0 && !error && (
        <div className="panel-pad">
          <Notice title="No verified forecasts yet">
            Scores appear once a model prediction matches an actual airport observation at the same valid time.
          </Notice>
        </div>
      )}
      {!!rows?.length && (
        <>
          {bestRow ? (
            <div className="sb-winner-strip">
              <div className="sb-winner-copy">
                <StatusBadge tone="ok">
                  <StatusIcon name="check" size={11} /> Lowest error
                </StatusBadge>
                <strong>{modelName(bestRow.model_code, bestRow.model_label)} · {leadBucketName(bestRow.lead_bucket)}</strong>
                <span>{bestRow.mae.toFixed(1)} {UNIT[variable]} MAE</span>
                <small>
                  {bestRow.mae_persistence !== null && <>vs {bestRow.mae_persistence.toFixed(1)} {UNIT[variable]} persistence · </>}
                  {bestRow.n} matched samples
                </small>
              </div>
            </div>
          ) : (
            <div className="sb-winner-strip">
              <p className="sb-unranked">
                Not ranked yet: every row has fewer than {MIN_RANK_SAMPLES} matched samples (largest n={maxSamples}). The plot below is directional only.
              </p>
            </div>
          )}
          <div className="panel-pad sb-plot-pad">
            <ScoreDotPlot rows={rows} unit={UNIT[variable]} motionKey={variable} minSamples={MIN_RANK_SAMPLES} />
          </div>

          <div className="panel-pad" style={{ paddingBottom: 0 }}>
            <div className="section-guide" style={{ marginBottom: 0 }}>
              <span><strong>What this shows</strong> Average forecast error (MAE) across matched airport timestamps. Lower error means the model's forecasts were closer to actual airport observations.</span>
              <span><strong>Focus on</strong> Dots left of their grey baseline tick, on solid rows. Hollow rows have too few matched readings to mean much yet.</span>
            </div>
          </div>
          <div className="sb-method-note">
            <strong>Method:</strong> MAE = mean absolute error (lower is better). Persistence = repeating the most recent airport observation in the 2 hours prior to forecast snapshot time. n = matched forecast-observation pairs for that model and lead time; rows with fewer than {MIN_RANK_SAMPLES} are shown but not ranked.
          </div>

          <div className="panel-pad sb-disclosure">
            <details className="sw-more-details">
              <summary>Full model breakdown &amp; methodology</summary>
              <div className="sb-breakdown-body">
                <TableWrap label="Forecast performance by model and lead time">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col" className="num">MAE</th>
                        <th scope="col" className="num">Bias</th>
                        <th scope="col" className="num">Persistence</th>
                        <th scope="col" className="num col-samples">Samples</th>
                      </tr>
                    </thead>
                    {buckets.map((bucket) => {
                      const entries = models.map(([code]) => findCell(bucket, code));
                      // A "best" badge needs at least two rankable rows; small samples are listed but never crowned.
                      const maes = entries.flatMap((entry) => (entry && entry.mae !== null && entry.n >= MIN_RANK_SAMPLES ? [entry.mae] : []));
                      const best = maes.length > 1 ? Math.min(...maes) : null;
                      return (
                        <tbody key={bucket}>
                          <tr className="group-row"><th scope="colgroup" colSpan={5}>{leadBucketName(bucket)}</th></tr>
                          {entries.map((entry, index) =>
                            entry ? (
                              <tr key={models[index][0]}>
                                <th scope="row">
                                  <span className="row-title">
                                    {models[index][1]}
                                    {best !== null && entry.mae === best && entry.n >= MIN_RANK_SAMPLES && (
                                      <StatusBadge tone="ok" title="Lowest average absolute error (MAE) at this lead time">
                                        <StatusIcon name="check" size={11} />
                                        Best MAE
                                      </StatusBadge>
                                    )}
                                  </span>
                                  <small className="sample-inline">{entry.n} pairs</small>
                                </th>
                                <td className="num strong">{entry.mae ?? "—"}</td>
                                <td className="num">{entry.bias === null ? "n/a" : signed(entry.bias)}</td>
                                <td className="num">{entry.mae_persistence ?? "n/a"}</td>
                                <td className="num muted col-samples">{entry.n}</td>
                              </tr>
                            ) : (
                              <tr key={models[index][0]}>
                                <th scope="row"><span className="row-title">{models[index][1]}</span></th>
                                <td className="muted" colSpan={4}>No matched observations</td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      );
                    })}
                  </table>
                </TableWrap>
                <p className="source-details">
                  MAE is mean absolute error (lower is better). Bias is forecast minus observation. Persistence repeats the newest observation in the 2 hours prior to forecast snapshot time.
                </p>
              </div>
            </details>
          </div>
        </>
      )}
    </Panel>
  );
}
