import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCachedResponse, getSourcePerformance, isAbortError } from "../api";
import type { SourceModelSummary, SourcePerformanceResponse } from "../contracts";
import { formatNpt, formatNptDetailed } from "../time";
import { modelName, stationName } from "../displayNames";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import Select from "./ui/Select";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";
import ChartFrame from "./ui/ChartFrame";
import { BAR_CURSOR, GRID, TOOLTIP } from "./charts/chartStyle";

type Period = 1 | 7 | 30;
type Lead = 6 | 12 | 24 | 48;
const npt = (timestamp: string | null) => timestamp ? `${formatNptDetailed(timestamp)} NPT` : "Unavailable";
const ago = (minutes: number | null) => minutes === null ? "Unavailable" : minutes < 1 ? "under 1 min" : minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(minutes / 60)} hr ${Math.round(minutes % 60)} min`;
const metric = (value: number | null, unit = "°C") => value === null ? "—" : `${value.toFixed(1)} ${unit}`;

function FreshnessValue({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="freshness-value"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>;
}

function ModelSource({ model, response }: { model: SourceModelSummary; response: SourcePerformanceResponse }) {
  const cadence = model.expected_interval_seconds === null ? "Expected update cadence unavailable" : `Typical update every ${Math.round(model.expected_interval_seconds / 60)} min`;
  const ageGap = response.freshness_advantage_minutes[model.code];
  const updates = useMemo(() => {
    const runs = [...model.runs].sort((a, b) => a.available_utc.localeCompare(b.available_utc));
    return runs.slice(1).map((run, index) => ({
      time: formatNpt(run.available_utc),
      available: run.available_utc,
      interval_minutes: (Date.parse(run.available_utc) - Date.parse(runs[index].available_utc)) / 60_000,
      title: `${formatNpt(runs[index].available_utc)} → ${formatNpt(run.available_utc)}`,
    }));
  }, [model.runs]);
  const chartSeries = useMemo(() => model.series.filter((point) => point.forecast_c !== null || point.actual_c !== null), [model.series]);
  const hasMetadata = Boolean(model.run_utc && model.available_utc);

  return <section className="source-model" aria-label={`${modelName(model.code, model.label)} model analysis`}>
    <div className="source-model-heading"><div><h3>{modelName(model.code, model.label)}</h3><p>Model data availability and temperature verification · {response.station.icao}</p></div><StatusBadge tone={hasMetadata ? "accent" : "neutral"}>{hasMetadata ? `Run available ${ago(model.source_age_minutes)} ago` : "Run timing unavailable"}</StatusBadge></div>
    <div className="freshness-values">
      <FreshnessValue label="Model run initialized" value={npt(model.run_utc)} detail="Forecast issue time" />
      <FreshnessValue label="Model data available" value={npt(model.available_utc)} detail={ago(model.source_age_minutes) === "Unavailable" ? "Source age unavailable" : `${ago(model.source_age_minutes)} old`} />
      <FreshnessValue label="Retrieved by Forelume" value={npt(model.last_retrieved_utc)} detail={model.first_seen_utc ? `First stored ${npt(model.first_seen_utc)}` : "No stored retrieval time"} />
      <FreshnessValue label="Latest forecast value" value={model.latest_value_c === null ? "—" : `${model.latest_value_c.toFixed(1)} °C`} detail={model.latest_valid_utc ? `Valid ${npt(model.latest_valid_utc)}` : "No near-current value stored"} />
    </div>
    <p className="freshness-compare"><Icon name="clock" size={15} aria-hidden="true" />
      {ageGap === null ? "A freshness difference cannot be calculated because one source's availability timestamp is missing." : ageGap > 0 ? `${modelName(model.code, model.label)} data became available ${Math.round(ageGap)} minutes after the latest AWC receipt timestamp.` : ageGap < 0 ? `${modelName(model.code, model.label)} data became available ${Math.round(Math.abs(ageGap))} minutes before the latest AWC receipt timestamp.` : "The latest AWC receipt and model availability timestamps are aligned."}
    </p>
    <div className="source-metrics" aria-label="Forecast verification statistics">
      <FreshnessValue label="Matched samples" value={String(model.metrics.n)} detail={`of ${model.metrics.expected_n} forecast values`} />
      <FreshnessValue label="MAE" value={metric(model.metrics.mae_c)} detail="Mean absolute temperature error" />
      <FreshnessValue label="Bias" value={metric(model.metrics.mbe_c)} detail="Forecast minus observation" />
      <FreshnessValue label="RMSE" value={metric(model.metrics.rmse_c)} detail={model.metrics.correlation === null ? "Correlation needs at least five varied pairs" : `Correlation ${model.metrics.correlation.toFixed(2)}`} />
    </div>
    {chartSeries.length ? <>
      <div className="source-chart-title"><h4>Forecast versus station observations</h4><span>{response.lead_hours}-hour issue lead · paired within ±{response.tolerance_minutes} min</span></div>
      <ChartFrame className="source-chart-wrap" motionKey={`${model.code}|${response.lead_hours}|${chartSeries.length}`} label="Line chart of archived forecast versus station observations, Nepal time; observations solid, forecast dashed"><ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer={false} data={chartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="valid_utc" tickFormatter={formatNpt} minTickGap={48} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
        <YAxis width={45} unit="°C" domain={["auto", "auto"]} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} />
        <Tooltip {...TOOLTIP} labelFormatter={(label) => `Valid ${npt(String(label))}`} formatter={(value, name) => [value == null ? "No matched value" : `${Number(value).toFixed(1)} °C`, name === "forecast_c" ? "Forecast" : "Station observation"]} />
        <Line type="monotone" dataKey="forecast_c" name="Forecast" stroke="var(--series-1)" strokeDasharray="6 4" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
        <Line type="monotone" dataKey="actual_c" name="Station observation" stroke="var(--series-obs)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
      </LineChart></ResponsiveContainer></ChartFrame>
      <ul className="chart-legend"><li><span className="source-line forecast" aria-hidden="true" />Forecast · {modelName(model.code, model.label)}</li><li><span className="source-line observed" aria-hidden="true" />Observed · {stationName(response.station.icao, response.station.name)}</li></ul>
      <p className="source-chart-note">Forecast values use the archived model run selected for each valid time. An observation is plotted only when its report time is within the stated tolerance. Missing observations are left blank.</p>
      {model.metrics.n === 0 && <div className="notice-gap"><Notice title="No time-aligned station observations">Forecast values are present, but no METAR temperature was recorded within ±{response.tolerance_minutes} minutes of their valid times. Accuracy statistics therefore remain unavailable.</Notice></div>}
    </> : <Notice title="No matched forecast and observation pairs">This period and lead time do not contain forecast values paired with a nearby station report. Older snapshots without a stored model initialization time are not included in verification.</Notice>}
    {updates.length > 0 && <div className="source-update-chart">
      <div className="source-chart-title"><h4>Model data availability intervals</h4><span>{cadence}</span></div>
      <ChartFrame className="source-chart-wrap compact" motionKey={`${model.code}|${updates.length}`} label="Bar chart of the minutes between successive Open-Meteo model data availability times"><ResponsiveContainer width="100%" height="100%"><BarChart accessibilityLayer={false} data={updates} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid {...GRID} /><XAxis dataKey="time" minTickGap={36} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} /><YAxis width={45} unit=" min" tick={{ fill: "var(--chart-axis)", fontSize: 11 }} /><Tooltip {...TOOLTIP} cursor={BAR_CURSOR} labelFormatter={(_, payload) => payload?.[0]?.payload?.title ?? "Availability interval"} formatter={(value) => [`${Number(value).toFixed(0)} min`, "Observed interval"]} />
        {model.expected_interval_seconds && <ReferenceLine y={model.expected_interval_seconds / 60} stroke="var(--series-obs)" strokeDasharray="4 4" label={{ value: "Typical", fill: "var(--chart-axis)", fontSize: 10, position: "insideTopRight" }} />}
        <Bar dataKey="interval_minutes" name="Availability interval" fill="var(--series-2)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart></ResponsiveContainer></ChartFrame>
      <p className="source-chart-note">Intervals compare Open-Meteo's source availability timestamps across runs. They are not measurements of Forelume polling intervals.</p>
    </div>}
  </section>;
}

export default function SourcePerformance({ active }: { active: boolean }) {
  const [period, setPeriod] = useState<Period>(7);
  const [lead, setLead] = useState<Lead>(24);
  const [data, setData] = useState<SourcePerformanceResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [modelCode, setModelCode] = useState("");

  useEffect(() => {
    if (!active) return;
    const path = `/api/source-performance?${new URLSearchParams({ period: String(period), lead: String(lead) })}`;
    const cached = getCachedResponse<SourcePerformanceResponse>(path);
    if (cached) {
      setData(cached.data);
      setError("");
      setModelCode((selected) => cached.data.models.some((model) => model.code === selected) ? selected : cached.data.models[0]?.code ?? "");
      if (cached.isFresh) return;
    } else {
      setLoading(true);
    }
    const controller = new AbortController();
    getSourcePerformance(period, lead, controller.signal).then((result) => {
      setData(result);
      setError("");
      setModelCode((selected) => result.models.some((model) => model.code === selected) ? selected : result.models[0]?.code ?? "");
    }).catch((reason: unknown) => {
      if (!isAbortError(reason)) setError(reason instanceof Error ? reason.message : "Source analysis could not be loaded.");
    }).finally(() => setLoading(false));
    return () => controller.abort();
  }, [active, period, lead]);

  const selected = data?.models.find((model) => model.code === modelCode) ?? data?.models[0] ?? null;
  const ageDifference = selected ? data?.freshness_advantage_minutes[selected.code] ?? null : null;
  const stationAge = data?.metar.source_age_minutes ?? null;
  const observationAge = data?.metar.observation_age_minutes ?? null;

  return <Panel id="source-performance" className="source-performance" title="Source freshness & forecast verification" description="Compare when station reports and model runs became available, then verify archived forecasts against nearby METAR observations." toolbar={<div className="source-controls">
    <Select label="Verification period" value={period} onChange={(event) => setPeriod(Number(event.target.value) as Period)}>
      <option value={1}>Last 24 hours</option>
      <option value={7}>Last 7 days</option>
      <option value={30}>Last 30 days</option>
    </Select>
    <Select label="Forecast issue lead" value={lead} onChange={(event) => setLead(Number(event.target.value) as Lead)}>
      {([6, 12, 24, 48] as const).map((hours) => <option key={hours} value={hours}>{hours} hours</option>)}
    </Select>
    {data?.models.length ? (
      <Select label="Model" value={selected?.code ?? ""} onChange={(event) => setModelCode(event.target.value)}>
        {data.models.map((model) => <option key={model.code} value={model.code}>{modelName(model.code, model.label)}</option>)}
      </Select>
    ) : null}
  </div>}>
    <div className="section-guide">
      <span><strong>What this shows</strong> How long METAR reports and model updates take to arrive and verify.</span>
      <span><strong>Focus on</strong> Report age vs receipt time, archive delay, and whether newer runs lower error.</span>
    </div>
    {error && <div className="notice-gap"><Notice tone="warn" title="Source analysis unavailable">{error}</Notice></div>}
    {loading && !data && <div className="source-loading"><Skeleton height={92} /><Skeleton height={320} /></div>}
    {data && <>
      <div className="source-report-heading"><div><span className="source-eyebrow">NOAA AVIATION WEATHER CENTER · METAR</span><h3>{stationName(data.station.icao, data.station.name, true)}</h3></div><StatusBadge tone={observationAge === null ? "neutral" : observationAge > 90 ? "warn" : "ok"}>{observationAge === null ? "No recent station report" : `Observed ${ago(observationAge)} ago`}</StatusBadge></div>
      <div className="source-report-values">
        <FreshnessValue label="Latest observation" value={data.metar.latest?.temp_c === null || data.metar.latest?.temp_c === undefined ? "—" : `${data.metar.latest.temp_c} °C`} detail={npt(data.metar.latest?.report_time ?? null)} />
        <FreshnessValue label="Report age" value={ago(observationAge)} detail="Time since observation" />
        <FreshnessValue label="AWC source receipt" value={npt(data.metar.latest?.receipt_time ?? null)} detail={`${ago(stationAge)} since source receipt`} />
        <FreshnessValue label="Archive delay" value={data.metar.archive_delay_minutes === null ? "—" : `${data.metar.archive_delay_minutes.toFixed(1)} min`} detail={data.metar.median_archive_delay_minutes === null ? "No receipt-time samples" : `Period median ${data.metar.median_archive_delay_minutes.toFixed(1)} min`} />
      </div>
      <div className="meta-row is-top-spaced">
        <span className="meta-chip is-neutral">First stored <strong>{npt(data.metar.latest?.first_seen_utc ?? null)}</strong></span>
        <span className="meta-chip is-neutral">Last collection <strong>{npt(data.metar.latest?.retrieved_utc ?? null)}</strong></span>
        <span className="meta-chip is-neutral">Latest attempt <strong>{npt(data.metar.last_attempt_utc)}</strong> · {data.metar.last_attempt_status ?? "unknown"}</span>
        <span className="meta-chip is-neutral">Median cadence <strong>{data.metar.median_reporting_interval_minutes === null ? "Unavailable" : `${data.metar.median_reporting_interval_minutes.toFixed(0)} min`}</strong> ({data.metar.reporting_interval_sample_count} intervals)</span>
      </div>
      {selected && <ModelSource key={`${selected.code}:${period}:${lead}`} model={selected} response={data} />}
      <details className="source-method"><summary>Timing and verification method</summary><p>{data.message} METAR observation age is measured from report time; AWC source age is measured from receipt time. Open-Meteo model initialization and availability are separate from Forelume retrieval time. Freshness difference is AWC receipt age minus model source age; positive means the model source timestamp is newer. Run clocks are attached only to the exact pinned model with a matching metadata endpoint. GFS and ICON seamless aliases combine model inputs, so their individual source runs are not inferred. Times are shown in Nepal time (NPT); stored timestamps remain UTC.</p></details>
    </>}
    {data && !data.models.length && <div className="notice-gap"><Notice title="Model run metadata is not available yet">Forecast snapshots collected before migration 003 do not contain model issue and availability times, so they cannot be used for freshness or run-matched accuracy. Apply the migration and wait for a new ingestion cycle.</Notice></div>}
    {data && !selected && <div className="notice-gap"><Notice title="No forecast snapshots in the selected period">The station archive has no model records to analyze for the selected window.</Notice></div>}
    {data && (
      <div className="meta-row is-top-spaced">
        <span className="meta-chip is-neutral">Generated <strong>{formatNpt(data.generated_at)} NPT</strong></span>
        <span className="meta-sample-pill">{data.coverage.observation_count} station reports</span>
        {ageDifference !== null && (
          <span className="meta-chip is-accent">
            Source timing gap <strong>{ageDifference > 0 ? "+" : ""}{Math.round(ageDifference)} min</strong>
          </span>
        )}
      </div>
    )}
  </Panel>;
}
