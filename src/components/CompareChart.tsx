import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { NameType, ValueType } from "recharts/types/component/DefaultTooltipContent";
import { getCachedResponse, getCompare, isAbortError } from "../api";
import type { CompareResponse, Variable } from "../contracts";
import { formatNpt } from "../time";
import Panel from "./ui/Panel";
import Segmented from "./ui/Segmented";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import { modelName, stationName } from "../displayNames";

type ChartRow = { t: string; observed?: number | null; [model: string]: string | number | null | undefined };
const UNITS: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const VARIABLES: Record<Variable, string> = { temp: "Temperature", dew: "Dew point", wind: "Wind speed" };
const OBSERVED_COLOR = "var(--obs-color)";
const seriesColor = (index: number) => `var(--series-${(index % 5) + 1})`;
const DASHES = ["6 4", "2 3", "8 3 2 3", "1 4", "10 4"];
const dashFor = (index: number) => DASHES[index % DASHES.length];
const VARIABLE_OPTIONS: { value: Variable; label: string; title: string }[] = [{ value: "temp", label: "Temperature", title: "Temperature" }, { value: "dew", label: "Dew point", title: "Dew point" }, { value: "wind", label: "Wind", title: "Wind speed" }];
const LEAD_OPTIONS = [3, 6, 12, 24].map((value) => ({ value, label: `${value} h`, title: `${value} hours ahead` }));
const WINDOW_OPTIONS = [24, 48, 72].map((value) => ({ value, label: `${value} h`, title: `Last ${value} hours` }));

interface TooltipPayload { dataKey?: string | number; value?: ValueType; name?: NameType; stroke?: string; color?: string }
interface ChartTooltipProps { active?: boolean; payload?: TooltipPayload[]; label?: string; unit: string; variable: string }
function ChartTooltip({ active, payload, label, unit, variable }: ChartTooltipProps) {
  if (!active || !payload?.length || typeof label !== "string") return null;
  const items = payload.filter((item) => item.value !== null && item.value !== undefined);
  return <div className="chart-tooltip"><p className="chart-tooltip-title">{formatNpt(label)} Nepal time <span>· {variable}</span></p>{items.map((item) => <div className="chart-tooltip-row" key={String(item.dataKey)}><span><i style={{ background: item.stroke || item.color }} aria-hidden="true" />{String(item.name ?? "")}</span><strong>{Number(item.value).toFixed(1)} {unit}</strong></div>)}</div>;
}
function LegendSwatch({ color, dash = "" }: { color: string; dash?: string }) { return <svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dash} strokeLinecap="round" /></svg>; }

export default function CompareChart({ active: enabled = true }: { active?: boolean }) {
  const [variable, setVariable] = useState<Variable>("temp");
  const [lead, setLead] = useState(6);
  const [hours, setHours] = useState(48);
  const [data, setData] = useState<CompareResponse | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    const path = `/api/compare?${new URLSearchParams({ variable, lead: String(lead), hours: String(hours) })}`;
    const cached = getCachedResponse<CompareResponse>(path);
    if (cached) {
      setData(cached.data);
      setError("");
      if (cached.isFresh) return;
    } else {
      setData(null);
    }
    setError("");
    const controller = new AbortController();
    getCompare(variable, lead, hours, controller.signal)
      .then((result) => { setData(result); setError(""); })
      .catch((reason) => { if (!isAbortError(reason)) setError("Could not load the chart data."); });
    return () => controller.abort();
  }, [enabled, variable, lead, hours]);
  const byTime = new Map<string, ChartRow>();
  if (data) {
    for (const point of data.observed) byTime.set(point.t, { ...(byTime.get(point.t) ?? { t: point.t }), observed: point.value });
    for (const model of data.models) for (const point of model.points) byTime.set(point.t, { ...(byTime.get(point.t) ?? { t: point.t }), [model.code]: point.value });
  }
  const rows = [...byTime.values()].sort((a, b) => a.t.localeCompare(b.t));
  const models = data?.models ?? [];
  const unit = UNITS[variable];
  return <Panel title="Forecast verification" description="Compare archived forecast runs against actual VNKT observations over a chosen lead window." toolbar={<><Segmented label="Weather variable" value={variable} options={VARIABLE_OPTIONS} onChange={setVariable} /><Segmented label="Forecast lead" value={lead} options={LEAD_OPTIONS} onChange={setLead} /><Segmented label="Time window" value={hours} options={WINDOW_OPTIONS} onChange={setHours} /></>}>
    <div className="section-guide">
      <span><strong>What this shows</strong> {models.length} verified model{models.length === 1 ? "" : "s"} vs {data?.observed.length ?? 0} VNKT readings ({lead} h lead).</span>
      <span><strong>Focus on</strong> How closely dashed model curves stay aligned with the solid orange airport line.</span>
    </div>
    {error && <Notice tone="warn" title={error} />}{!data && !error && <Skeleton height={320} label="Loading comparison data" />}
    {data && models.length === 0 && rows.length > 0 && <div className="notice-gap"><Notice title="Model comparisons pending overlap">{data.observed.length} station observations loaded for the last {hours} h, but no archived model snapshots match a {lead} h lead yet. Try a wider window or shorter lead.</Notice></div>}
    {rows.length > 0 && <><p className="chart-caption">{VARIABLES[variable]} <span>in {unit}, Nepal time</span></p><div className="chart-wrap" role="img" aria-label={`${VARIABLES[variable]} line chart, Nepal time`}><ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer={false} data={rows} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="t" tickFormatter={formatNpt} minTickGap={68} tickMargin={8} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} /><YAxis tickFormatter={(value: number) => `${value}`} width={40} tickMargin={4} tickLine={false} axisLine={false} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={["auto", "auto"]} /><Tooltip allowEscapeViewBox={{ x: false, y: false }} wrapperStyle={{ zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" }} content={<ChartTooltip unit={unit} variable={VARIABLES[variable]} />} cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }} /><Line dataKey="observed" name={`Observations · ${stationName("VNKT")}`} stroke={OBSERVED_COLOR} strokeWidth={2.25} activeDot={{ r: 4, fill: OBSERVED_COLOR, stroke: "var(--surface)", strokeWidth: 2 }} dot={false} connectNulls={false} isAnimationActive={false} />{models.map((model, index) => <Line key={model.code} dataKey={model.code} name={`${modelName(model.code, model.label)} forecast`} stroke={seriesColor(index)} strokeWidth={1.85} strokeDasharray={dashFor(index)} activeDot={{ r: 3.5, stroke: "var(--surface)", strokeWidth: 2 }} dot={model.points.length <= 12 ? { r: 2.5 } : false} connectNulls isAnimationActive={false} />)}</LineChart></ResponsiveContainer></div><ul className="chart-legend" aria-label="Chart series"><li><LegendSwatch color={OBSERVED_COLOR} />Observations · {stationName("VNKT")}</li>{models.map((model, index) => <li key={model.code}><LegendSwatch color={seriesColor(index)} dash={dashFor(index)} />{modelName(model.code, model.label)} forecast · {stationName("VNKT")}</li>)}</ul></>}
    {data && rows.length === 0 && !error && <Notice title="No readings in this window">No stored airport observations or archived forecasts overlap {hours} h at a {lead} h lead. Try selecting 7 d or switching forecast lead.</Notice>}
  </Panel>;
}
