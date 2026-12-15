import { Suspense, lazy, useEffect, useMemo, useState, useCallback } from "react";
import { getCachedResponse, getWeatherAnalysis, isAbortError } from "../api";
import type { AnalysisStation, Variable, WeatherAnalysisResponse } from "../contracts";
import { formatNpt } from "../time";
import { modelName, stationName } from "../displayNames";
import { MetricIcon } from "./icons/AppIcon";
import Panel from "./ui/Panel";
import Notice from "./ui/Notice";
import Segmented from "./ui/Segmented";
import Select from "./ui/Select";
import Skeleton from "./ui/Skeleton";
import { useChartCache } from "../hooks/useChartCache";

const WeatherWorkspaceChart = lazy(() => import("./WeatherWorkspaceChart"));

type Mode = "history" | "forecast" | "locations";
type PeriodPreset = "1d" | "7d" | "14d" | "30d" | "custom";
const PERIOD_OPTIONS: Array<{ value: PeriodPreset; label: string; title: string }> = [
  { value: "1d", label: "24h", title: "Last 24 hours" },
  { value: "7d", label: "7d", title: "Last 7 days" },
  { value: "14d", label: "14d", title: "Last 14 days" },
  { value: "30d", label: "30d", title: "Last 30 days" },
  { value: "custom", label: "Custom", title: "Choose custom start and end dates" },
];
const PRESET_DAYS: Record<Exclude<PeriodPreset, "custom">, number> = { "1d": 1, "7d": 7, "14d": 14, "30d": 30 };
const today = new Date();
const dateField = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kathmandu", day: "numeric", month: "short" });
const units: Record<Variable, string> = { temp: "°C", dew: "°C", wind: "kt" };
const labels: Record<Variable, string> = { temp: "Temperature", dew: "Dew point", wind: "Wind speed" };

const observedKey = (icao: string) => `${icao}__observed`;
const forecastKey = (icao: string, model: string) => `${icao}__${model}__forecast`;

function windowForPreset(stations: AnalysisStation[], preset: Exclude<PeriodPreset, "custom">, mode: Mode): { from: string; to: string } {
  const candidates = mode === "forecast"
    ? stations.map((s) => s.last_forecast_valid).filter((v): v is string => Boolean(v))
    : stations.map((s) => s.last_observation).filter((v): v is string => Boolean(v));
  const latest = candidates.sort().at(-1);
  const end = latest ? new Date(latest) : today;
  const days = PRESET_DAYS[preset];
  return { from: dateField(new Date(end.getTime() - days * 86400000)), to: dateField(end) };
}

export default function WeatherWorkspace({ stations, active: activeExperience = true }: { stations: AnalysisStation[]; active?: boolean }) {
  const [selected, setSelected] = useState<string[]>(["VNKT"]);
  const [mode, setMode] = useState<Mode>("history");
  const [variable, setVariable] = useState<Variable>("temp");
  const [lead, setLead] = useState(6);
  const [preset, setPreset] = useState<PeriodPreset>("7d");
  const [customFrom, setCustomFrom] = useState<string | null>(null);
  const [customTo, setCustomTo] = useState<string | null>(null);
  const multiStationAvailable = stations.length >= 2;
  const effectiveMode: Mode = mode === "locations" && !multiStationAvailable ? "history" : mode;
  const maxSelectable = Math.min(5, Math.max(1, stations.length));
  const effectivePreset: Exclude<PeriodPreset, "custom"> = preset === "custom" ? "7d" : preset;
  const defaultRange = useMemo(() => windowForPreset(stations, effectivePreset, effectiveMode), [stations, effectivePreset, effectiveMode]);
  const from = preset === "custom" ? (customFrom ?? defaultRange.from) : defaultRange.from;
  const to = preset === "custom" ? (customTo ?? defaultRange.to) : defaultRange.to;

  const [data, setData] = useState<WeatherAnalysisResponse | null>(null);
  const [error, setError] = useState("");
  const [forecastModel, setForecastModel] = useState("ecmwf_ifs025");
  const rangeInvalid = !from || !to || new Date(from).getTime() > new Date(to).getTime();
  const [isLoading, setIsLoading] = useState(false);
  const [isBackgroundUpdating, setIsBackgroundUpdating] = useState(false);

  // Use the chart cache hook for intelligent caching
  const { getData, clearCache } = useChartCache();

  // Keep previous data visible while loading new data
  const [displayData, setDisplayData] = useState<WeatherAnalysisResponse | null>(null);

  const modelOptions = useMemo(
    () => [...new Map((displayData?.series ?? []).filter((point) => point.model_code).map((point) => [point.model_code!, point.model_label ?? point.model_code!])).entries()],
    [displayData],
  );
  const effectiveModel = modelOptions.some(([code]) => code === forecastModel) ? forecastModel : modelOptions[0]?.[0] ?? forecastModel;

  const resetFilters = useCallback(() => {
    setMode("history");
    setVariable("temp");
    setLead(6);
    setPreset("7d");
    setSelected(["VNKT"]);
    setCustomFrom(null);
    setCustomTo(null);
    clearCache();
  }, [clearCache]);

  const changeMode = useCallback((next: Mode) => {
    if (next === "locations" && !multiStationAvailable) return;
    setMode(next);
    if (next === "forecast" && preset === "7d") {
      setPreset("14d");
    } else if (next === "history" && preset === "14d") {
      setPreset("7d");
    }
    if (preset === "custom") {
      const nextWindow = windowForPreset(stations, next === "forecast" ? "14d" : "7d", next);
      setCustomFrom(nextWindow.from);
      setCustomTo(nextWindow.to);
    }
  }, [multiStationAvailable, preset, stations]);

  const handlePresetChange = useCallback((next: PeriodPreset) => {
    if (next === "custom") {
      setCustomFrom(from);
      setCustomTo(to);
    }
    setPreset(next);
  }, [from, to]);

  // Main data fetching effect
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
      mode: effectiveMode,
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
      setDisplayData(cached.data);
      setError("");
      if (cached.isFresh) return;
    }

    // Determine if this is initial load or background update
    const hasExistingData = data !== null;
    if (!hasExistingData) {
      setIsLoading(true);
    } else {
      setIsBackgroundUpdating(true);
    }

    const controller = new AbortController();
    getWeatherAnalysis(params, controller.signal)
      .then((result) => {
        setData(result);
        setDisplayData(result);
        setError("");
        setIsLoading(false);
        setIsBackgroundUpdating(false);
      })
      .catch((reason) => {
        if (!isAbortError(reason)) setError("Could not load weather analysis.");
        setIsLoading(false);
        setIsBackgroundUpdating(false);
      });
    return () => controller.abort();
  }, [activeExperience, stations.length, effectiveMode, variable, selected, from, to, lead, rangeInvalid]);

  // Use the cached chart data hook for better performance
  const chartParams = {
    mode: effectiveMode,
    variable,
    lead,
    icaos: selected,
    from,
    to,
    model: effectiveMode === "forecast" ? forecastModel : undefined,
  } as const;

  const chart = useMemo(() => {
    if (!displayData?.series?.length) return [];
    const rows = new Map<string, Record<string, string | number | null>>();
    const getRow = (timestamp: string) => {
      const time = new Date(timestamp).toISOString();
      const row = rows.get(time) ?? { t: time };
      rows.set(time, row);
      return row;
    };
    for (const point of displayData.series ?? []) {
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
  }, [displayData, mode, effectiveModel, stations]);

  const hasPreviousYear = useMemo(
    () => (displayData?.series ?? []).some((point) => point.series === "Previous year" && typeof point.value === "number" && Number.isFinite(point.value)),
    [displayData],
  );
  const seriesNames = mode === "history"
    ? (hasPreviousYear ? ["Selected period", "Previous year"] : ["Selected period"])
    : mode === "locations"
      ? selected
      : [];
  const matchedPoints = (displayData?.series ?? []).filter((point) => point.model_code === effectiveModel && point.actual !== null && point.actual !== undefined && point.forecast !== null && point.forecast !== undefined && point.actual_t);
  const chartHasValues = (displayData?.series ?? []).some((point) => mode === "forecast"
    ? point.model_code === effectiveModel && ((typeof point.forecast === "number" && Number.isFinite(point.forecast)) || (typeof point.actual === "number" && Number.isFinite(point.actual)))
    : typeof point.value === "number" && Number.isFinite(point.value));
  const hasForecastValues = (displayData?.series ?? []).some((point) => point.model_code === effectiveModel && typeof point.forecast === "number" && Number.isFinite(point.forecast));
  const latestPairs = selected.map((icao) => matchedPoints.filter((point) => point.icao === icao).sort((a, b) => String(a.t).localeCompare(String(b.t))).at(-1)).filter((point) => point !== undefined);

  const archiveSummary = useMemo(() => {
    const unit = units[variable];
    const points = displayData?.series ?? [];
    const numericValues = mode === "forecast"
      ? points
        .filter((p) => p.model_code === effectiveModel)
        .map((p) => p.actual ?? p.forecast)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      : points
        .filter((p) => p.series !== "Previous year")
        .map((p) => p.value)
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

    const rangeText = numericValues.length
      ? `${Math.min(...numericValues).toFixed(1)} – ${Math.max(...numericValues).toFixed(1)} ${unit}`
      : "No values";
    const latestValue = numericValues.at(-1);
    const rangeDetail = numericValues.length
      ? `${mode === "forecast" ? "Across matched series" : `Latest reading: ${latestValue!.toFixed(1)} ${unit}`}`
      : "Try a wider date range";

    const stationInfo = stations.find((s) => selected.includes(s.icao)) ?? stations[0];
    const firstObs = stationInfo?.first_observation ? shortDate(stationInfo.first_observation) : null;
    const seasonalValue = mode === "forecast"
      ? `${matchedPoints.length} matched pairs`
      : hasPreviousYear
        ? "Prior-year overlay active"
        : firstObs
          ? `Archive since ${firstObs}`
          : "Checking coverage";
    const seasonalDetail = mode === "forecast"
      ? "Airport observations within ±30 min"
      : hasPreviousYear
        ? "Same dates 1 year earlier plotted"
        : "Prior-year overlay starts after 1 year of data";

    const windowLabel = preset === "custom" ? "Custom range" : PERIOD_OPTIONS.find((p) => p.value === preset)?.title ?? "Selected window";
    return {
      windowTitle: windowLabel,
      windowDetail: `${shortDate(from)} – ${shortDate(to)} · ${numericValues.length} readings`,
      rangeText,
      rangeDetail,
      seasonalValue,
      seasonalDetail,
    };
  }, [displayData, mode, variable, effectiveModel, stations, selected, matchedPoints.length, hasPreviousYear, preset, from, to]);

  return (
    <Panel
      id="weather-workspace"
      title="Archive & seasonal explorer"
      description="Filter time periods, variables, and archived model comparisons."
      toolbar={<div className="filter-workspace">
    <div className="filter-group filter-group-primary">
      <div className="filter-group-heading">
        <span>Explore records</span>
        <button type="button" className="filter-reset" onClick={resetFilters}>Reset</button>
      </div>
      <div className="filter-fields">
        <div className="filter-field">
          <span className="filter-field-label">Location</span>
          {multiStationAvailable ? (
            <div className="station-options" role="group" aria-label="Available weather stations">
              {stations.map((station) => {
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
              })}
            </div>
          ) : (
            <div className="archive-location-badge" aria-label="Station: Kathmandu Tribhuvan Airport (VNKT)">
              <MetricIcon name="map-pin" size={14} />
              <span>Kathmandu</span>
              <span className="archive-location-meta">Airport (VNKT)</span>
            </div>
          )}
        </div>
        <Select label="Dataset" className="filter-mode" value={effectiveMode} onChange={(e) => changeMode(e.target.value as Mode)}>
          <option value="history">Airport observations</option>
          <option value="forecast">Archived forecast vs actual</option>
          {multiStationAvailable && <option value="locations">Compare station locations</option>}
        </Select>
        <Select label="Measurement" value={variable} onChange={(e) => setVariable(e.target.value as Variable)}>
          <option value="temp">Temperature</option>
          <option value="dew">Dew point</option>
          <option value="wind">Wind speed</option>
        </Select>
        <Segmented label="Time window" value={preset} options={PERIOD_OPTIONS} onChange={handlePresetChange} />
        {effectiveMode === "forecast" && (
          <>
            <Select label="Model" value={effectiveModel} onChange={(e) => setForecastModel(e.target.value)}>
              {(modelOptions.length ? modelOptions : [[forecastModel, "ECMWF IFS"]] as Array<[string, string]>).map(([code, label]) => (
                <option key={code} value={code}>{modelName(code, label)}</option>
              ))}
            </Select>
            <Select label="Forecast lead" value={lead} onChange={(e) => setLead(Number(e.target.value))}>
              {[6, 12, 24, 48].map((hour) => <option key={hour} value={hour}>{hour} hours</option>)}
            </Select>
          </>
        )}
      </div>
    </div>
    {preset === "custom" && (
      <div className="archive-custom-dates">
        <div className="date-range">
          <span className="filter-field-label">Custom date range</span>
          <div className="date-range-inputs">
            <label className="filter-field">From<input type="datetime-local" required max={to || undefined} value={from} onChange={(e) => setCustomFrom(e.target.value)} /></label>
            <span className="range-separator" aria-hidden="true">to</span>
            <label className="filter-field">To<input type="datetime-local" required min={from || undefined} value={to} onChange={(e) => setCustomTo(e.target.value)} /></label>
          </div>
        </div>
        {rangeInvalid && <p className="filter-error" role="alert">Choose both dates and make sure To is not earlier than From.</p>}
      </div>
    )}
  </div>}>
    <div className="archive-summary-strip" aria-label="Archive period overview">
      <div className="archive-summary-item">
        <span>Selected period</span>
        <strong>{archiveSummary.windowTitle}</strong>
        <small>{displayData ? archiveSummary.windowDetail : "Loading archive records…"}</small>
      </div>
      <div className="archive-summary-item">
        <span>{labels[variable]} range</span>
        <strong>{displayData ? archiveSummary.rangeText : "—"}</strong>
        <small>{displayData ? archiveSummary.rangeDetail : "Calculating range…"}</small>
      </div>
      <div className="archive-summary-item">
        <span>{effectiveMode === "forecast" ? "Observation matching" : "Seasonal coverage"}</span>
        <strong>{archiveSummary.seasonalValue}</strong>
        <small>{archiveSummary.seasonalDetail}</small>
      </div>
    </div>
    {error && <Notice tone="warn" title={error} />}
    {isLoading && !displayData && !rangeInvalid && <Skeleton height={340} label="Loading weather analysis" />}
    {isBackgroundUpdating && displayData && (
      <div className="updating-indicator" style={{
        position: 'absolute',
        top: 'var(--space-4)',
        right: 'var(--space-4)',
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-1) var(--space-3)',
        background: 'var(--accent-subtle)',
        borderRadius: 'var(--radius-full)',
        fontSize: 'var(--text-xs)',
        color: 'var(--accent-text)',
        fontWeight: 500
      }}>
        <span className="spin-icon" style={{ width: '12px', height: '12px' }} />
        <span>Updating…</span>
      </div>
    )}
    {!displayData && !error && !rangeInvalid && !isLoading && <Skeleton height={340} label="Loading weather analysis" />}
    {displayData && chart.length > 0 && chartHasValues && (
      <div className="archive-chart-region">
        <Suspense fallback={<Skeleton height={340} label="Loading comparison chart" />}>
          <WeatherWorkspaceChart
            chart={chart}
            mode={effectiveMode}
            variable={variable}
            label={labels[variable]}
            unit={units[variable]}
            effectiveModel={effectiveModel}
            selected={selected}
            seriesNames={seriesNames}
            stations={stations}
          />
        </Suspense>
      </div>
    )}
    {effectiveMode === "forecast" && chart.length > 0 && !matchedPoints.length && hasForecastValues && <div className="notice-gap"><Notice title="No time-aligned station observations">Forecasts are available, but none of their valid times are within 30 minutes of a stored station observation. Only forecast values are plotted.</Notice></div>}
    {effectiveMode === "forecast" && displayData && chart.length > 0 && !hasForecastValues && <Notice title="No forecast values for this parameter">This model and lead time have stored forecast records, but no usable values for the selected parameter in this window.</Notice>}
    {effectiveMode === "forecast" && latestPairs.length > 0 && <section className="forecast-differences" aria-label="Latest forecast and observation differences"><h3>Latest time-aligned comparison</h3><div>{latestPairs.map((point) => { const difference = (point.actual as number) - (point.forecast as number); const station = stations.find((item) => item.icao === point.icao); return <article key={point.icao}><strong>{stationName(point.icao, station?.name)}</strong><span>Observed {Number(point.actual).toFixed(1)} {units[variable]} · {formatNpt(point.actual_t!)} NPT</span><span>{modelName(effectiveModel)} forecast {Number(point.forecast).toFixed(1)} {units[variable]} · valid {formatNpt(point.t)} NPT</span><b>Observed − forecast <em className={difference === 0 ? "" : difference > 0 ? "is-positive" : "is-negative"}>{difference > 0 ? "+" : ""}{difference.toFixed(1)} {units[variable]}</em></b><small>Matched within 30 minutes · {typeof point.lead_hours === "number" ? `${point.lead_hours} h lead` : "Lead unavailable"}</small></article>; })}</div></section>}
    {displayData && (!chart.length || !chartHasValues) && !(effectiveMode === "forecast" && chart.length > 0 && !hasForecastValues) && <Notice title="No records in this window">No stored airport records match the selected period. Try choosing 14d or 30d.</Notice>}
  </Panel>
  );
}