import { useEffect, useMemo, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getWeatherAnalysis } from "../api";
import type { AnalysisStation, Variable, WeatherAnalysisResponse } from "../contracts";
import { formatNpt } from "../time";
import { modelName, seriesName, stationName } from "../displayNames";
import Panel from "./ui/Panel";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";

type Mode = "history" | "forecast" | "locations";
const today = new Date();
const dateField = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const units: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const labels: Record<Variable, string> = { temp: "Temperature", dew: "Dew point", wind: "Wind speed" };
const colors = ["var(--series-obs)", "var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];

interface ForecastTooltipPayload { dataKey?: string | number; value?: number | string | null; name?: string; stroke?: string; color?: string; payload?: Record<string, string | number | null> }
function ForecastTooltip({ active, payload, unit }: { active?: boolean; payload?: ForecastTooltipPayload[]; unit: string }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row || typeof row.t !== "string") return null;
  const observationTime = typeof row._actual_t === "string" ? row._actual_t : null;
  const issuedAt = typeof row._issued_at === "string" ? row._issued_at : null;
  const actual = typeof row._actual_value === "number" ? row._actual_value : null;
  const forecast = typeof row._forecast_value === "number" ? row._forecast_value : null;
  const source = typeof row._source_label === "string" ? row._source_label : "Open-Meteo forecast";
  const station = typeof row._station_label === "string" ? row._station_label : "Station observation";
  const difference = actual !== null && forecast !== null ? actual - forecast : null;
  return <div className="chart-tooltip"><p className="chart-tooltip-title">Forecast valid {formatNpt(row._valid_t as string || row.t)} NPT</p><p className="forecast-tooltip-meta">{issuedAt ? `Model issued ${formatNpt(issuedAt)} NPT` : "Issue time unavailable"}{typeof row._lead_hours === "number" ? ` · ${row._lead_hours} h lead` : ""}</p><div className="chart-tooltip-row"><span><i style={{ background: "var(--series-1)" }} aria-hidden="true" />{source}</span><strong>{forecast === null ? "Unavailable" : `${forecast.toFixed(1)} ${unit}`}</strong></div><div className="chart-tooltip-row"><span><i style={{ background: "var(--series-obs)" }} aria-hidden="true" />{station}</span><strong>{actual === null ? "No report within 30 min" : `${actual.toFixed(1)} ${unit}`}</strong></div><p className="forecast-tooltip-meta">{observationTime ? `Observed ${formatNpt(observationTime)} NPT` : "Observation not time-aligned"}{difference !== null ? ` · Difference ${difference > 0 ? "+" : ""}${difference.toFixed(1)} ${unit} (observed − forecast)` : ""}</p></div>;
}

const observedKey = (icao: string) => `${icao}__observed`;
const forecastKey = (icao: string, model: string) => `${icao}__${model}__forecast`;

export default function WeatherWorkspace({ stations, active: activeExperience = true }: { stations: AnalysisStation[]; active?: boolean }) {
  const [selected, setSelected] = useState<string[]>(["VNKT"]);
  const [mode, setMode] = useState<Mode>("history");
  const [variable, setVariable] = useState<Variable>("temp");
  const [lead, setLead] = useState(6);
  const [from, setFrom] = useState(dateField(new Date(today.getTime() - 7 * 86400000)));
  const [to, setTo] = useState(dateField(today));
  const [data, setData] = useState<WeatherAnalysisResponse | null>(null);
  const [error, setError] = useState("");
  const [forecastModel, setForecastModel] = useState("ecmwf_ifs025");
  const coverageWindowSet = useRef(false);
  const rangeInvalid = !from || !to || new Date(from).getTime() > new Date(to).getTime();

  useEffect(() => {
    if (!stations.length || coverageWindowSet.current) return;
    const latest = stations.map((station) => station.last_observation).filter((value): value is string => Boolean(value)).sort().at(-1);
    if (latest) { const end = new Date(latest); setTo(dateField(end)); setFrom(dateField(new Date(end.getTime() - 7 * 86400000))); }
    coverageWindowSet.current = true;
  }, [stations]);
  useEffect(() => {
    if (!activeExperience || !stations.length) return;
    let stillCurrent = true;
    const start = new Date(from); const end = new Date(to);
    if (rangeInvalid || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) { setData(null); setError(""); return () => { stillCurrent = false; }; }
    const params = new URLSearchParams({ mode, variable, icaos: selected.join(","), from: new Date(from).toISOString(), to: new Date(to).toISOString(), lead: String(lead) });
    getWeatherAnalysis(params).then((result) => { if (stillCurrent) { setData(result); setError(""); } }).catch(() => { if (stillCurrent) setError("Could not load weather analysis."); });
    return () => { stillCurrent = false; };
  }, [activeExperience, stations.length, mode, variable, selected, from, to, lead, rangeInvalid]);

  const modelOptions = [...new Map((data?.series ?? []).filter((point) => point.model_code).map((point) => [point.model_code!, point.model_label ?? point.model_code!])).entries()];
  const effectiveModel = modelOptions.some(([code]) => code === forecastModel) ? forecastModel : modelOptions[0]?.[0] ?? forecastModel;
  const chart = useMemo(() => {
    const rows = new Map<string, Record<string, string | number | null>>();
    const getRow = (timestamp: string) => {
      const time = new Date(timestamp).toISOString();
      const row = rows.get(time) ?? { t: time };
      rows.set(time, row);
      return row;
    };
    for (const point of data?.series ?? []) {
      if (mode === "forecast") {
        if (point.model_code !== effectiveModel) continue;
        const forecastRow = getRow(point.t);
        forecastRow[forecastKey(point.icao, effectiveModel)] = point.forecast ?? null;
        if (point.actual_t && point.actual !== null && point.actual !== undefined) {
          forecastRow[observedKey(point.icao)] = point.actual;
          const station = stations.find((item) => item.icao === point.icao);
          const metadata = {
            _actual_t: point.actual_t,
            _issued_at: point.issued_at ?? null,
            _lead_hours: point.lead_hours ?? null,
            _actual_value: point.actual,
            _forecast_value: point.forecast ?? null,
            _valid_t: point.t,
            _source_label: `Open-Meteo · ${modelName(effectiveModel)} forecast`,
            _station_label: `Station observation · ${stationName(point.icao, station?.name)}`,
          };
          Object.assign(forecastRow, metadata);
        }
      } else {
        const row = getRow(point.t);
        row[mode === "history" ? (point.series ?? "Selected period") : point.icao] = point.value ?? null;
      }
    }
    return [...rows.values()].sort((a, b) => String(a.t).localeCompare(String(b.t)));
  }, [data, mode, effectiveModel, selected, stations]);

  const seriesNames = mode === "history" ? ["Selected period", "Previous year"] : mode === "locations" ? selected : [];
  const matchedPoints = (data?.series ?? []).filter((point) => point.model_code === effectiveModel && point.actual !== null && point.actual !== undefined && point.forecast !== null && point.forecast !== undefined && point.actual_t);
  const chartHasValues = (data?.series ?? []).some((point) => mode === "forecast"
    ? point.model_code === effectiveModel && ((typeof point.forecast === "number" && Number.isFinite(point.forecast)) || (typeof point.actual === "number" && Number.isFinite(point.actual)))
    : typeof point.value === "number" && Number.isFinite(point.value));
  const hasForecastValues = (data?.series ?? []).some((point) => point.model_code === effectiveModel && typeof point.forecast === "number" && Number.isFinite(point.forecast));
  const latestPairs = selected.map((icao) => matchedPoints.filter((point) => point.icao === icao).sort((a, b) => String(a.t).localeCompare(String(b.t))).at(-1)).filter((point) => point !== undefined);
  const resetFilters = () => {
    setMode("history"); setVariable("temp"); setLead(6); setSelected(["VNKT"]);
    const stationLatest = stations.map((station) => station.last_observation).filter((value): value is string => Boolean(value)).sort().at(-1);
    const end = stationLatest ? new Date(stationLatest) : new Date();
    setTo(dateField(end)); setFrom(dateField(new Date(end.getTime() - 7 * 86400000)));
  };
  const changeMode = (next: Mode) => {
    setMode(next);
    if (next === "forecast") {
      const selectedStations = stations.filter((station) => selected.includes(station.icao));
      const starts = selectedStations.map((station) => station.first_forecast_valid).filter((value): value is string => Boolean(value)).sort();
      const ends = selectedStations.map((station) => station.last_forecast_valid).filter((value): value is string => Boolean(value)).sort();
      if (starts.length && ends.length) {
        const end = new Date(ends.at(-1)!);
        setFrom(dateField(new Date(end.getTime() - 14 * 86400000)));
        setTo(dateField(end));
      }
    }
  };
  return <Panel id="weather-workspace" title="Weather comparison" description="Choose a mode, then select the locations, period, and variables to compare." toolbar={<div className="filter-workspace">
    <div className="filter-group filter-group-primary"><div className="filter-group-heading"><span>Comparison settings</span><small>Updates apply automatically</small></div><div className="filter-fields">
      <label className="filter-field filter-mode">Mode<select value={mode} onChange={(e) => changeMode(e.target.value as Mode)}><option value="history">Historical observations</option><option value="forecast">Forecast vs actual</option><option value="locations">Compare locations</option></select></label>
      <label className="filter-field">Parameter<select value={variable} onChange={(e) => setVariable(e.target.value as Variable)}><option value="temp">Temperature</option><option value="dew">Dew point</option><option value="wind">Wind speed</option></select></label>
      {mode === "forecast" && <><label className="filter-field">Forecast model<select value={effectiveModel} onChange={(e) => setForecastModel(e.target.value)}>{(modelOptions.length ? modelOptions : [[forecastModel, "ECMWF IFS"]] as Array<[string, string]>).map(([code, label]) => <option key={code} value={code}>{modelName(code, label)}</option>)}</select></label><label className="filter-field">Forecast lead<select value={lead} onChange={(e) => setLead(Number(e.target.value))}>{[6, 12, 24, 48].map((hour) => <option key={hour} value={hour}>{hour} hours</option>)}</select></label></>}
    </div></div>
    <div className="filter-group filter-group-range"><div className="filter-group-heading"><span>Locations and time</span><button type="button" className="filter-reset" onClick={resetFilters}>Reset filters</button></div><div className="filter-fields filter-fields-range">
      <div className="filter-field filter-stations"><span className="filter-field-label" id="station-filter-label">Stations <span className="field-help">{selected.length} of 5 selected</span></span><div className="station-options" role="group" aria-labelledby="station-filter-label">{stations.length ? stations.map((station) => { const checked = selected.includes(station.icao); return <label className="station-option" key={station.icao}><input type="checkbox" checked={checked} disabled={!checked && selected.length >= 5} onChange={(e) => setSelected(e.target.checked ? [...selected, station.icao].slice(0, 5) : selected.filter((code) => code !== station.icao))} /><span className="station-name" title={stationName(station.icao, station.name, true)}>{stationName(station.icao, station.name, true)}</span></label>; }) : <span className="station-empty">Loading stations…</span>}</div></div>
      <div className="date-range"><span className="filter-field-label">Time window <span className="required-mark">Required</span></span><div className="date-range-inputs"><label className="filter-field">From<input type="datetime-local" required max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} /></label><span className="range-separator" aria-hidden="true">to</span><label className="filter-field">To<input type="datetime-local" required min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} /></label></div></div>
    </div>{rangeInvalid && <p className="filter-error" role="alert">Choose both dates and make sure To is not earlier than From.</p>}</div>
  </div>}>
    {error && <Notice tone="warn" title={error} />}
    <p className="analysis-note">{data?.message ?? "Loading source and station coverage…"}</p>
    {!data && !error && !rangeInvalid && <Skeleton height={310} label="Loading weather analysis" />}
    {data && chart.length > 0 && chartHasValues && <><p className="chart-caption">{labels[variable]} <span>in {units[variable]} · {mode === "forecast" ? `Open-Meteo ${modelName(effectiveModel)} forecast and time-matched station observations · Nepal time` : "Observed conditions · Nepal time"}</span></p><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={chart} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="t" tickFormatter={formatNpt} minTickGap={56} tick={{ fill: "var(--chart-axis)", fontSize: 12 }} /><YAxis width={42} tick={{ fill: "var(--chart-axis)", fontSize: 12 }} unit={units[variable]} domain={["auto", "auto"]} /><Tooltip content={mode === "forecast" ? <ForecastTooltip unit={units[variable]} /> : undefined} labelFormatter={(value) => `${formatNpt(String(value))} Nepal time`} formatter={(value, name) => [value == null ? "No observation" : `${Number(value).toFixed(1)} ${units[variable]}`, typeof name === "string" ? seriesName(name, stations) : name]} />{mode === "forecast" ? selected.map((icao) => <Line key={observedKey(icao)} dataKey={observedKey(icao)} name={`Observations · ${stationName(icao, stations.find((station) => station.icao === icao)?.name)}`} stroke={colors[0]} strokeWidth={2.25} activeDot={{ r: 4 }} dot={false} connectNulls={false} isAnimationActive animationDuration={250} />) : seriesNames.map((name, index) => <Line key={name} dataKey={name} name={seriesName(name, stations)} stroke={colors[index % colors.length]} dot={false} connectNulls={false} isAnimationActive animationDuration={250} />)}{mode === "forecast" && selected.map((icao, index) => <Line key={forecastKey(icao, effectiveModel)} dataKey={forecastKey(icao, effectiveModel)} name={`Open-Meteo · ${modelName(effectiveModel)} · ${stationName(icao, stations.find((station) => station.icao === icao)?.name)}`} stroke={colors[(index + 1) % colors.length]} strokeDasharray="6 4" strokeWidth={2} activeDot={{ r: 4 }} dot={false} connectNulls={false} isAnimationActive animationDuration={250} />)}</LineChart></ResponsiveContainer></div><ul className="chart-legend" aria-label="Comparison chart series">{mode === "forecast" ? selected.map((icao) => <li key={`obs-${icao}`}><svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke={colors[0]} strokeWidth="2" /></svg>Station observation · {stationName(icao, stations.find((station) => station.icao === icao)?.name)}</li>) : seriesNames.map((name, index) => <li key={name}><svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke={colors[index % colors.length]} strokeWidth="2" /></svg>{seriesName(name, stations)}</li>)}{mode === "forecast" && selected.map((icao, index) => <li key={`fc-${icao}`}><svg className="legend-swatch" width="20" height="8" viewBox="0 0 20 8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke={colors[(index + 1) % colors.length]} strokeWidth="2" strokeDasharray="6 4" /></svg>Open-Meteo · {modelName(effectiveModel)} · {stationName(icao, stations.find((station) => station.icao === icao)?.name)}</li>)}</ul></>}
    {mode === "forecast" && chart.length > 0 && !matchedPoints.length && hasForecastValues && <div className="notice-gap"><Notice title="No time-aligned station observations">Forecasts are available, but none of their valid times are within 30 minutes of a stored station observation. The graph will show only the available forecast values; forecast differences are unavailable.</Notice></div>}
    {mode === "forecast" && data && chart.length > 0 && !hasForecastValues && <Notice title="No forecast values for this parameter">This model and lead time have stored forecast records, but no usable values for the selected parameter in this window.</Notice>}
    {mode === "forecast" && latestPairs.length > 0 && <section className="forecast-differences" aria-label="Latest forecast and observation differences"><h3>Latest time-aligned comparison</h3><div>{latestPairs.map((point) => { const difference = (point.actual as number) - (point.forecast as number); const station = stations.find((item) => item.icao === point.icao); return <article key={point.icao}><strong>{stationName(point.icao, station?.name)}</strong><span>Observed {Number(point.actual).toFixed(1)} {units[variable]} · {formatNpt(point.actual_t!)} NPT</span><span>{modelName(effectiveModel)} forecast {Number(point.forecast).toFixed(1)} {units[variable]} · valid {formatNpt(point.t)} NPT</span><b>Observed − forecast <em className={difference === 0 ? "" : difference > 0 ? "is-positive" : "is-negative"}>{difference > 0 ? "+" : ""}{difference.toFixed(1)} {units[variable]}</em></b><small>Matched within 30 minutes · {typeof point.lead_hours === "number" ? `${point.lead_hours} h lead` : "Lead unavailable"}</small></article>; })}</div></section>}
    {data && (!chart.length || !chartHasValues) && !(mode === "forecast" && chart.length > 0 && !hasForecastValues) && <Notice title="No records in this window">No matching values are stored for the selected stations, period, and lead time.</Notice>}
    <div className="station-coverage"><strong>Station coverage</strong>{stations.filter((station) => selected.includes(station.icao)).map((station) => <span key={station.icao}>{stationName(station.icao, station.name, true)}: history {station.first_observation ? `since ${new Date(station.first_observation).toLocaleDateString()}` : "unavailable"}; latest observation {station.last_observation ? new Date(station.last_observation).toLocaleString() : "none"}; model forecasts {station.last_forecast ? "available" : "unavailable"}</span>)}</div>
  </Panel>;
}
