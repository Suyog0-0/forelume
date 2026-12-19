import type { CSSProperties } from "react";
import type { ScoreRow } from "../../contracts";
import { niceTicks } from "../../chartScale";
import { leadBucketName, modelName } from "../../displayNames";
import ChartFrame from "../ui/ChartFrame";

interface ScoreDotPlotProps {
  rows: ScoreRow[];
  unit: string;
  motionKey: string;
  minSamples: number;
}

/**
 * Error by model and lead time on one shared scale: a dot for the model's MAE, a tick for the persistence
 * baseline, the gap between them drawn as a line. Rows with too few matched pairs are hollow and labelled,
 * so a small-sample result never looks as solid as a well-supported one. Values are printed on every row.
 */
export default function ScoreDotPlot({ rows, unit, motionKey, minSamples }: ScoreDotPlotProps) {
  const scored = rows.filter((row): row is ScoreRow & { mae: number } => row.mae !== null);
  const buckets = [...new Set(scored.map((row) => row.lead_bucket))].sort();
  const max = Math.max(...scored.flatMap((row) => [row.mae, row.mae_persistence ?? 0]), 0.5);
  const ticks = niceTicks(0, max, 5);
  const top = ticks[ticks.length - 1] || 1;
  const pct = (value: number) => `${Math.min(100, Math.max(0, (value / top) * 100))}%`;
  let index = 0;

  return (
    <ChartFrame className="sb-plot" motionKey={motionKey}>
      <div className="sb-scale" aria-hidden="true">
        <span />
        <span className="sb-scale-track">
          {ticks.map((tick) => <span key={tick} style={{ left: pct(tick) }}>{tick}</span>)}
        </span>
        <span className="sb-scale-unit">MAE, {unit}</span>
      </div>
      {buckets.map((bucket) => (
        <section className="sb-bucket" key={bucket} aria-label={`${leadBucketName(bucket)} ahead`}>
          <h4>{leadBucketName(bucket)} ahead</h4>
          <ul>
            {scored.filter((row) => row.lead_bucket === bucket).map((row) => {
              const thin = row.n < minSamples;
              const persistence = row.mae_persistence;
              const better = persistence !== null && row.mae < persistence;
              const i = index++;
              return (
                <li className={`sb-row${thin ? " is-thin" : ""}`} key={`${bucket}-${row.model_code}`} style={{ "--i": i } as CSSProperties}>
                  <span className="sb-row-model">{modelName(row.model_code, row.model_label)}</span>
                  <span className="sb-row-track" aria-hidden="true">
                    {ticks.map((tick) => <i className="sb-grid" key={tick} style={{ left: pct(tick) }} />)}
                    {persistence !== null && (
                      <>
                        <i className="sb-gap" style={{ left: pct(Math.min(row.mae, persistence)), width: pct(Math.abs(row.mae - persistence)) }} />
                        <i className="sb-persist" style={{ left: pct(persistence) }} />
                      </>
                    )}
                    <i className="sb-dot" style={{ left: pct(row.mae) }} />
                  </span>
                  <span className="sb-row-values">
                    <strong>{row.mae.toFixed(1)} {unit}</strong>
                    <span>
                      {persistence === null ? "no baseline" : `baseline ${persistence.toFixed(1)}`}
                      {!thin && persistence !== null && (better ? " · beats baseline" : " · not better than baseline")}
                    </span>
                  </span>
                  <span className="sb-row-n">{thin ? `n=${row.n} · too few to rank` : `n=${row.n}`}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="sb-plot-key">
        <span><i className="sb-key-dot" aria-hidden="true" />Model error (MAE)</span>
        <span><i className="sb-key-persist" aria-hidden="true" />Persistence baseline: repeat the last airport report</span>
        <span><i className="sb-key-thin" aria-hidden="true" />Fewer than {minSamples} matched pairs</span>
      </p>
    </ChartFrame>
  );
}
