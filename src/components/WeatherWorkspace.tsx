import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { getCachedResponse, getWeatherAnalysis, isAbortError } from "../api";
import type { AnalysisStation, Variable, WeatherAnalysisResponse } from "../contracts";
import { formatNpt } from "../time";
import { modelName, stationName } from "../displayNames";
import Panel from "./ui/Panel";
import Notice from "./ui/Notice";
import Select from "./ui/Select";
import Skeleton from "./ui/Skeleton";

const WeatherWorkspaceChart = lazy(() => import("./WeatherWorkspaceChart"));

type Mode = "history" | "forecast" | "locations";
const today = new Date();
const dateField = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const units: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const labels: Record<Variable, string> = { temp: "Temperature", dew: "Dew point", wind: "Wind speed" };

const observedKey = (icao: string) => `${icao}__observed`;
const forecastKey = (icao: string, model: string) => `${icao}__${model}__forecast`;

function defaultWindowForStations(stations: AnalysisStation[]): { from: string; to: string } {
  const latest = stations.map((station) => station.last_observation).filter((value): value is string => Boolean(value)).sort().at(-1);
  const end = latest ? new Date(latest) : today;
  return { from: dateField(new Date(end.getTime() - 7 * 86400000)), to: dateField(end) };
}

export default function WeatherWorkspace({ stations, active: activeExperience = true }: { stations: AnalysisStation[]; active?: boolean }) {
  const [selected, setSelected] = useState<string[]>(["VNKT"]);
  const [mode, setMode] = useState<Mode>("history");
  const [variable, setVariable] = useState<Variable>("temp");
  const [lead, setLead] = useState(6);
  const [customFrom, setCustomFrom] = useState<string | null>(null);
  const [customTo, setCustomTo] = useState<string | null>(null);
  const defaultRange = useMemo(() => defaultWindowForStations(stations), [stations]);
  const from = customFrom ?? defaultRange.from;
  const to = customTo ?? defaultRange.to;

  const [data, setData] = useState<WeatherAnalysisResponse | null>(null);
  const [error, setError] = useState("");
  const [forecastModel, setForecastModel] = useState("ecmwf_ifs025");
  const rangeInvalid = !from || !to || new Date(from).getTime() > new Date(to).getTime();

  useEffect(() => {
    if (!activeExperience || !stations.length) return;
    const start = new Date(from);
    const end = new Date(to);
    if (rangeInvalid || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setData(null);
      setError("");
      return;
    }
    const params = new URLSearchParams({
      mode,
      variable,
      icaos: selected.join(","),
      from: start.toISOString(),
      to: end.toISOString(),
      lead: String(lead),
    });
    const cacheKey = `/api/compare?${params}`;
    const cached = getCachedResponse<WeatherAnalysisResponse>(cacheKey);
    if (cached) {
      setData(cached.data);
      setError("");
      if (cached.isFresh) return;
    }

    const controller = new AbortController();
    getWeatherAnalysis(params, controller.signal)
      .then((result) => {
        setData(result);
        setError("");
      })
      .catch((reason) => {
        if (!isAbortError(reason)) setError("Could not load weather analysis.");
      });
    return () => controller.abort();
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
  }, [data, mode, effectiveModel, stations]);

  const seriesNames = mode === "history" ? ["Selected period", "Previous year"] : mode === "locations" ? selected : [];
  const matchedPoints = (data?.series ?? []).filter((point) => point.model_code === effectiveModel && point.actual !== null && point.actual !== undefined && point.forecast !== null && point.forecast !== undefined && point.actual_t);
  const chartHasValues = (data?.series ?? []).some((point) => mode === "forecast"
    ? point.model_code === effectiveModel && ((typeof point.forecast === "number" && Number.isFinite(point.forecast)) || (typeof point.actual === "number" && Number.isFinite(point.actual)))
    : typeof point.value === "number" && Number.isFinite(point.value));
  const hasForecastValues = (data?.series ?? []).some((point) => point.model_code === effectiveModel && typeof point.forecast === "number" && Number.isFinite(point.forecast));
  const latestPairs = selected.map((icao) => matchedPoints.filter((point) => point.icao === icao).sort((a, b) => String(a.t).localeCompare(String(b.t))).at(-1)).filter((point) => point !== undefined);

  const maxSelectable = Math.min(5, Math.max(1, stations.length));
  const multiStationAvailable = stations.length >= 2;
  const resetFilters = () => {
    setMode("history");
    setVariable("temp");
    setLead(6);
    setSelected(["VNKT"]);
    setCustomFrom(null);
    setCustomTo(null);
  };

  const changeMode = (next: Mode) => {
    if (next === "locations" && !multiStationAvailable) return;
    setMode(next);
    if (next === "forecast") {
      const selectedStations = stations.filter((station) => selected.includes(station.icao));
      const starts = selectedStations.map((station) => station.first_forecast_valid).filter((value): value is string => Boolean(value)).sort();
      const ends = selectedStations.map((station) => station.last_forecast_valid).filter((value): value is string => Boolean(value)).sort();
      if (starts.length && ends.length) {
        const end = new Date(ends.at(-1)!);
        setCustomFrom(dateField(new Date(end.getTime() - 14 * 86400000)));
        setCustomTo(dateField(end));
      }
    }
  };

  return (
    <Panel
      id="weather-workspace"
      title="Historical & seasonal archive"
      description="Compare retained Kathmandu Airport records against last year, archived forecasts, or other Nepal stations when available."
      toolbar={<div className="filter-workspace">
    <div className="filter-group filter-group-primary"><div className="filter-group-heading"><span>Comparison settings</span><small>Updates apply automatically</small></div><div className="filter-fields">
      <Select label="Dataset mode" className="filter-mode" value={mode} onChange={(e) => changeMode(e.target.value as Mode)}>
        <option value="history">Observed archive + previous year</option>
        <option value="forecast">Archived forecast vs actual</option>
        <option value="locations" disabled={!multiStationAvailable}>
          Compare station locations{!multiStationAvailable ? " (needs 2+)" : ""}
        </option>
      </Select>
      <Select label="Parameter" value={variable} onChange={(e) => setVariable(e.target.value as Variable)}>
        <option value="temp">Temperature</option>
        <option value="dew">Dew point</option>
        <option value="wind">Wind speed</option>
      </Select>
      {mode === "forecast" && (
        <>
          <Select label="Forecast model" value={effectiveModel} onChange={(e) => setForecastModel(e.target.value)}>
            {(modelOptions.length ? modelOptions : [[forecastModel, "ECMWF IFS"]] as Array<[string, string]>).map(([code, label]) => (
              <option key={code} value={code}>{modelName(code, label)}</option>
            ))}
          </Select>
          <Select label="Forecast lead" value={lead} onChange={(e) => setLead(Number(e.target.value))}>
            {[6, 12, 24, 48].map((hour) => <option key={hour} value={hour}>{hour} hours</option>)}
          </Select>
        </>
      )}
    </div></div>
    <div className="filter-group filter-group-range"><div className="filter-group-heading"><span>Locations and time</span><button type="button" className="filter-reset" onClick={resetFilters}>Reset filters</button></div><div className="filter-fields filter-fields-range">
      <div className="filter-field filter-stations">
        <span className="filter-field-label" id="station-filter-label">
          {stations.length <= 1 ? "Station" : "Stations"}{" "}
          <span className="field-help">
            {stations.length <= 1 ? "Active feed" : `${selected.length} of ${maxSelectable} selected`}
          </span>
        </span>
        <div className="station-options" role="group" aria-labelledby="station-filter-label">
          {stations.length ? stations.map((station) => {
            const checked = selected.includes(station.icao);
            return (
              <label className="station-option" key={station.icao}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={(!checked && selected.length >= maxSelectable) || (checked && selected.length <= 1)}
                  onChange={(e) => setSelected(e.target.checked ? [...selected, station.icao].slice(0, maxSelectable) : selected.filter((code) => code !== station.icao))}
                />
                <span className="station-name" title={stationName(station.icao, station.name, true)}>
                  {stationName(station.icao, station.name, true)}
                </span>
              </label>
            );
          }) : <span className="station-empty">Loading stations…</span>}
        </div>
        {stations.length === 1 && (
          <span className="filter-hint">1 station active (VNKT) — other Nepal airports do not publish NOAA AWC feeds.</span>
        )}
      </div>
      <div className="date-range"><span className="filter-field-label">Time window <span className="required-mark">Required</span></span><div className="date-range-inputs"><label className="filter-field">From<input type="datetime-local" required max={to || undefined} value={from} onChange={(e) => setCustomFrom(e.target.value)} /></label><span className="range-separator" aria-hidden="true">to</span><label className="filter-field">To<input type="datetime-local" required min={from || undefined} value={to} onChange={(e) => setCustomTo(e.target.value)} /></label></div></div>
    </div>{rangeInvalid && <p className="filter-error" role="alert">Choose both dates and make sure To is not earlier than From.</p>}</div>
  </div>}>
    <div className="section-guide">
      <span><strong>What this shows</strong> {mode === "forecast" ? "Archived model predictions vs recorded VNKT airport weather." : "Recorded VNKT airport weather over the chosen window (with prior-year baseline when archived)."}</span>
      <span><strong>Focus on</strong> {mode === "forecast" ? "How closely the dashed forecast tracks real daytime highs and overnight lows." : "Overall trend, seasonal shifts, and any gaps in airport reporting."}</span>
    </div>
    {error && <Notice tone="warn" title={error} />}
    <p className="analysis-note">{data?.message ?? "Loading source and station coverage…"}</p>
    {!data && !error && !rangeInvalid && <Skeleton height={368} label="Loading weather analysis" />}
    {data && chart.length > 0 && chartHasValues && (
      <Suspense fallback={<Skeleton height={368} label="Loading comparison chart" />}>
        <WeatherWorkspaceChart
          chart={chart}
          mode={mode}
          variable={variable}
          label={labels[variable]}
          unit={units[variable]}
          effectiveModel={effectiveModel}
          selected={selected}
          seriesNames={seriesNames}
          stations={stations}
        />
      </Suspense>
    )}
    {mode === "forecast" && chart.length > 0 && !matchedPoints.length && hasForecastValues && <div className="notice-gap"><Notice title="No time-aligned station observations">Forecasts are available, but none of their valid times are within 30 minutes of a stored station observation. The graph will show only the available forecast values; forecast differences are unavailable.</Notice></div>}
    {mode === "forecast" && data && chart.length > 0 && !hasForecastValues && <Notice title="No forecast values for this parameter">This model and lead time have stored forecast records, but no usable values for the selected parameter in this window.</Notice>}
    {mode === "forecast" && latestPairs.length > 0 && <section className="forecast-differences" aria-label="Latest forecast and observation differences"><h3>Latest time-aligned comparison</h3><div>{latestPairs.map((point) => { const difference = (point.actual as number) - (point.forecast as number); const station = stations.find((item) => item.icao === point.icao); return <article key={point.icao}><strong>{stationName(point.icao, station?.name)}</strong><span>Observed {Number(point.actual).toFixed(1)} {units[variable]} · {formatNpt(point.actual_t!)} NPT</span><span>{modelName(effectiveModel)} forecast {Number(point.forecast).toFixed(1)} {units[variable]} · valid {formatNpt(point.t)} NPT</span><b>Observed − forecast <em className={difference === 0 ? "" : difference > 0 ? "is-positive" : "is-negative"}>{difference > 0 ? "+" : ""}{difference.toFixed(1)} {units[variable]}</em></b><small>Matched within 30 minutes · {typeof point.lead_hours === "number" ? `${point.lead_hours} h lead` : "Lead unavailable"}</small></article>; })}</div></section>}
    {data && (!chart.length || !chartHasValues) && !(mode === "forecast" && chart.length > 0 && !hasForecastValues) && <Notice title="No records in this window">No matching values are stored for the selected stations, period, and lead time.</Notice>}
    <div className="station-coverage"><strong>Station coverage</strong>{stations.length ? stations.filter((station) => selected.includes(station.icao)).map((station) => <span key={station.icao}>{stationName(station.icao, station.name, true)}: history {station.first_observation ? `since ${new Date(station.first_observation).toLocaleDateString()}` : "unavailable"}; latest observation {station.last_observation ? new Date(station.last_observation).toLocaleString() : "none"}; model forecasts {station.last_forecast ? "available" : "unavailable"}</span>) : <span>Loading station coverage…</span>}</div>
  </Panel>
  );
}
