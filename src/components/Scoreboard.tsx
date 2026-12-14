import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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

const UNIT: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const VARIABLE_OPTIONS: { value: Variable; label: string; title: string }[] = [
  { value: "temp", label: "Temperature", title: "Temperature" },
  { value: "dew", label: "Dew point", title: "Dew point" },
  { value: "wind", label: "Wind", title: "Wind speed" },
];
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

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

  const chartData = useMemo(() => {
    if (!rows?.length) return [];
    return rows
      .filter((r) => r.mae !== null)
      .map((r) => ({
        label: `${modelName(r.model_code, r.model_label)} · ${leadBucketName(r.lead_bucket)}`,
        model: modelName(r.model_code, r.model_label),
        mae: r.mae,
        persistence: r.mae_persistence,
        n: r.n,
      }));
  }, [rows]);

  const maxSamples = rows ? rows.reduce((m, r) => Math.max(m, r.n), 0) : 0;
  const bestRow = useMemo(() => {
    const scored = (rows ?? []).filter((r): r is ScoreRow & { mae: number } => r.mae !== null);
    if (!scored.length) return null;
    return scored.reduce((best, r) => (r.mae < best.mae ? r : best), scored[0]);
  }, [rows]);

  return (
    <Panel
      id="skill"
      className="scoreboard"
      title="Forecast performance"
      description="Ranks forecast models by average error (MAE) against repeating the last airport reading."
      toolbar={
        <>
          <Segmented label="Variable" value={variable} options={VARIABLE_OPTIONS} onChange={setVariable} />
          <p className="unit-note">MAE in {UNIT[variable]} · {maxSamples} matched sample{maxSamples === 1 ? "" : "s"}</p>
        </>
      }
      flush
    >
      {error && <div className="panel-pad"><Notice tone="warn" title={error} /></div>}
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
          <div className="panel-pad" style={{ paddingBottom: 0 }}>
            <div className="section-guide" style={{ marginBottom: 0 }}>
              <span><strong>What this shows</strong> Average forecast error (MAE) across matched airport timestamps. Lower error means the model's forecasts were closer to actual airport observations.</span>
              <span><strong>Focus on</strong> Lower MAE beating the grey persistence bar, backed by sufficient sample counts.</span>
            </div>
          </div>
          {bestRow && (
            <div className="sb-winner-strip">
              <div className="sb-winner-copy">
                <StatusBadge tone={maxSamples < 5 ? "neutral" : "ok"}>
                  <StatusIcon name="check" size={11} /> {maxSamples < 5 ? "Lowest error (early)" : "Top model"}
                </StatusBadge>
                <strong>{modelName(bestRow.model_code, bestRow.model_label)}</strong>
                <span>{bestRow.mae.toFixed(1)} {UNIT[variable]} MAE</span>
                {bestRow.mae_persistence !== null && (
                  <small>vs {bestRow.mae_persistence.toFixed(1)} {UNIT[variable]} persistence ({bestRow.n} sample{bestRow.n === 1 ? "" : "s"})</small>
                )}
              </div>
              {maxSamples > 0 && maxSamples < 5 && (
                <span className="meta-sample-pill">Early sample (n={maxSamples}) · directional</span>
              )}
            </div>
          )}
          {maxSamples >= 5 && (
            <div className="sb-method-note">
              <strong>Method:</strong> MAE = mean absolute error (lower is better). Persistence = repeating the most recent airport observation in the 2 hours prior to forecast snapshot time. Sample count = number of matched forecast-observation pairs within the selected lead time and variable.
            </div>
          )}

          {chartData.length > 0 && (
            <div className="sb-chart-pad">
              <div className="sb-chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="model" tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                    <YAxis width={46} unit={` ${UNIT[variable]}`} tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
                    <Tooltip
                      allowEscapeViewBox={{ x: false, y: false }}
                      wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }}
                      formatter={(val, name) => [`${Number(val).toFixed(2)} ${UNIT[variable]}`, name === "mae" ? "Model MAE" : "Persistence MAE"]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.label ?? ""}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => (v === "mae" ? "Model MAE" : "Persistence baseline")} />
                    <Bar dataKey="mae" name="mae" fill="var(--fc-color)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="persistence" name="persistence" fill="var(--border-strong)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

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
                      const maes = entries.flatMap((entry) => (entry && entry.mae !== null ? [entry.mae] : []));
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
                                    {best !== null && entry.mae === best && (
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
