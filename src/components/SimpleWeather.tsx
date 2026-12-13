import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import type { NepalWeatherResponse, Observation } from "../contracts";
import { formatNpt, formatNptDetailed } from "../time";
import { stationName } from "../displayNames";
import { useNepalWeather } from "../useNepalWeather";
import { weatherCondition, weatherSummary } from "../weather";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";

type ForecastView = "hourly" | "daily";
type Metric = "temperature_2m" | "precipitation_probability" | "precipitation" | "wind_speed_10m";
export type WeatherApiStatus = "checking" | "connected" | "degraded" | "unavailable";
const METRICS: Array<{ value: Metric; label: string; unit: string }> = [
  { value: "temperature_2m", label: "Temperature", unit: "°C" },
  { value: "precipitation_probability", label: "Chance of rain", unit: "%" },
  { value: "precipitation", label: "Rainfall", unit: "mm" },
  { value: "wind_speed_10m", label: "Wind speed", unit: "km/h" },
];
const STALE_AFTER_MINUTES = 90;
const n = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const series = (weather: NepalWeatherResponse | null, name: string): Array<number | string | null> => weather?.forecast.hourly[name] ?? [];
const upcomingHours = (weather: NepalWeatherResponse | null) => {
  const times = series(weather, "time");
  const currentTime = Date.parse(String(weather?.forecast.current.time ?? ""));
  return times.map((time, index) => ({ time: String(time), index })).filter(({ time }) => Number.isFinite(Date.parse(time)) && (!Number.isFinite(currentTime) || Date.parse(time) >= currentTime));
};
const dayLabel = (value: unknown) => typeof value === "string" ? new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Kathmandu", weekday: "short", day: "numeric", month: "short" }) : "—";
const hourLabel = (value: unknown) => typeof value === "string" ? new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", weekday: "short", hour: "2-digit" }) : "—";
const tempLabel = (value: unknown) => n(value) === null ? "—" : `${Math.round(n(value)!)}°`;
const rainLabel = (value: unknown) => n(value) === null ? "—" : `${Math.round(n(value)!)}%`;
const cardinal = (degrees: number) => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(degrees / 22.5) % 16];
const windSummary = (speed: unknown, direction: unknown) => n(speed) === null ? "—" : `${Math.round(n(speed)!)} km/h${n(direction) === null ? "" : ` · ${cardinal(n(direction)!)}`}`;
const validTime = (timestamp: unknown): timestamp is string => typeof timestamp === "string" && Boolean(timestamp && Number.isFinite(Date.parse(timestamp)));

function observationWind(observation: Observation): string {
  if (observation.wind_speed_kt === null) return "Not reported";
  const speed = Math.round(observation.wind_speed_kt * 1.852);
  if (speed === 0) return "Calm";
  const direction = observation.wind_variable ? "Variable" : observation.wind_dir_deg === null ? "" : `${cardinal(observation.wind_dir_deg)} · `;
  return `${direction}${speed} km/h`;
}

function stationFreshness(ageMinutes: number | null, hasTimestamp: boolean) {
  if (!hasTimestamp) return { label: "Observation time unavailable", tone: "neutral" as const, stale: true };
  if (ageMinutes === null) return { label: "Freshness unknown", tone: "neutral" as const, stale: true };
  if (ageMinutes > STALE_AFTER_MINUTES) return { label: "Older report", tone: "warn" as const, stale: true };
  return { label: "Within expected METAR cycle", tone: "ok" as const, stale: false };
}

function StationReport({ weather, lastAttemptAt, now, refreshing, refreshError, onRefresh }: {
  weather: NepalWeatherResponse;
  lastAttemptAt: string | null;
  now: number;
  refreshing: boolean;
  refreshError: string;
  onRefresh: () => void;
}) {
  const report = weather.station_report;
  const observation = report.observation;
  const observedAt = validTime(observation?.report_time) ? observation.report_time : null;
  const observationAge = observedAt ? Math.max(0, Math.floor((now - Date.parse(observedAt)) / 60_000)) : report.age_minutes;
  const freshness = stationFreshness(observationAge, Boolean(observedAt));
  const stationLabel = stationName(report.station.icao, report.station.name, true);
  return <section className={`station-report${freshness.stale && observation ? " is-stale" : ""}`} aria-label="Kathmandu station observation">
    <div className="station-report-top">
      <div className="station-report-identity"><span className="station-report-icon"><Icon name="database" size={17} /></span><div><h3>Latest airport report</h3><p>{stationLabel}</p></div></div>
      <StatusBadge tone={observation ? freshness.tone : report.status === "unavailable" ? "warn" : "neutral"}>{observation ? freshness.label : report.status === "unavailable" ? "Archive unavailable" : "No report available"}</StatusBadge>
    </div>
    {observation ? <>
      <div className="station-report-values">
        <div className="station-report-temperature"><span>Air temperature</span><strong>{observation.temp_c === null ? "—" : `${observation.temp_c}°C`}</strong></div>
        <div><span>Reported conditions</span><strong>{observation.weather_text || "Not reported"}</strong></div>
        <div><span>Wind</span><strong>{observationWind(observation)}</strong></div>
        <div><span>Visibility</span><strong>{observation.visibility_m === null ? "Not reported" : observation.visibility_capped ? "10 km or more" : `${(observation.visibility_m / 1000).toFixed(1)} km`}</strong></div>
        <div><span>Pressure</span><strong>{observation.pressure_hpa === null ? "Not reported" : `${observation.pressure_hpa} hPa`}</strong></div>
      </div>
      {freshness.stale && <p className="station-stale-note"><Icon name="alert" size={15} /> This observation may not reflect current weather conditions. METAR reports commonly update about every 30 minutes; reports older than 90 minutes are marked older.</p>}
      <div className="station-report-meta">
        <span><Icon name="clock" size={14} /><strong>Observed</strong> {observedAt ? `${formatNptDetailed(observedAt)} NPT` : "Time unavailable"}</span>
        {validTime(observation.receipt_time) && <span><strong>Archive received</strong> {formatNptDetailed(observation.receipt_time)} NPT</span>}
        {report.checked_at && <span><strong>Last checked</strong> {formatNptDetailed(report.checked_at)} NPT</span>}
        {report.status === "unavailable" && <span className="station-report-error">{report.error ?? "Latest check failed; previously available report retained."}</span>}
        {refreshError && <span className="station-report-error">{refreshError}</span>}
      </div>
    </> : <div className="station-report-empty"><p>{report.status === "unavailable" ? report.error ?? "The archive could not be checked." : "No station observation is available in the local archive yet."}</p>{refreshError && <p className="station-report-error">{refreshError}</p>}{report.checked_at && <small>Last successful archive check: {formatNptDetailed(report.checked_at)} NPT</small>}</div>}
    <div className="station-report-actions"><small>{lastAttemptAt ? `Last attempt ${formatNptDetailed(lastAttemptAt)} NPT` : report.attempted_at ? `Last attempt ${formatNptDetailed(report.attempted_at)} NPT` : "No archive check yet"}</small><button type="button" className="refresh-button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh station report"><Icon name="refresh" size={15} />{refreshing ? "Checking…" : "Refresh report"}</button></div>
  </section>;
}

function CurrentWeather({ weather, loading, lastAttemptAt, now, refreshing, refreshError, onRefresh }: {
  weather: NepalWeatherResponse | null;
  loading: boolean;
  lastAttemptAt: string | null;
  now: number;
  refreshing: boolean;
  refreshError: string;
  onRefresh: () => void;
}) {
  if (loading && !weather) return <Panel title="Current weather" description="Loading Kathmandu station estimates and the latest archived report."><div className="simple-current-skeleton"><Skeleton height={160} /><Skeleton height={90} /></div></Panel>;
  if (!weather) return null;
  const current = weather.forecast.current;
  const daily = weather.forecast.daily;
  const condition = weatherCondition(current.weather_code);
  const latest = n(current.temperature_2m);
  const rainChance = n(daily.precipitation_probability_max?.[0]);
  const nearTermRainChance = upcomingHours(weather).slice(0, 24).map(({ index }) => n(weather.forecast.hourly.precipitation_probability?.[index])).filter((value): value is number => value !== null).reduce<number | null>((max, value) => max === null ? value : Math.max(max, value), null);
  const summary = weatherSummary({ code: current.weather_code, temperature: latest, rainChance: nearTermRainChance, windSpeed: current.wind_speed_10m });
  const readings: Array<{ label: string; value: string; icon: "thermometer" | "wind" | "droplet" | "gauge" | "eye" | "cloud" }> = [
    ...(n(current.apparent_temperature) === null ? [] : [{ label: "Feels like", value: `${Math.round(n(current.apparent_temperature)!)}°C`, icon: "thermometer" as const }]),
    ...(n(daily.temperature_2m_max?.[0]) === null && n(daily.temperature_2m_min?.[0]) === null ? [] : [{ label: "Today's high · low", value: `${tempLabel(daily.temperature_2m_max?.[0])} · ${tempLabel(daily.temperature_2m_min?.[0])}`, icon: "thermometer" as const }]),
    ...(n(current.wind_speed_10m) === null ? [] : [{ label: "Wind", value: windSummary(current.wind_speed_10m, current.wind_direction_10m), icon: "wind" as const }]),
    ...(rainChance === null ? [] : [{ label: "Chance of rain today", value: `${Math.round(rainChance)}%`, icon: "cloud" as const }]),
  ];
  const additional: Array<{ label: string; value: string; icon: "thermometer" | "wind" | "droplet" | "gauge" | "eye" | "cloud" }> = [
    ...(n(current.relative_humidity_2m) === null ? [] : [{ label: "Humidity", value: `${Math.round(n(current.relative_humidity_2m)!)}%`, icon: "droplet" as const }]),
    ...(n(daily.precipitation_sum?.[0]) === null ? [] : [{ label: "Rainfall today", value: `${n(daily.precipitation_sum?.[0])!.toFixed(1)} mm`, icon: "cloud" as const }]),
    ...(n(current.pressure_msl) === null ? [] : [{ label: "Air pressure", value: `${Math.round(n(current.pressure_msl)!)} hPa`, icon: "gauge" as const }]),
    ...(n(current.cloud_cover) === null ? [] : [{ label: "Cloud cover", value: `${Math.round(n(current.cloud_cover)!)}%`, icon: "cloud" as const }]),
    ...(n(current.visibility) === null ? [] : [{ label: "Visibility", value: `${(n(current.visibility)! / 1000).toFixed(1)} km`, icon: "eye" as const }]),
  ];
  const modelTime = typeof current.time === "string" && validTime(current.time) ? current.time : null;
  return <Panel className="simple-current" title="Current weather" description="Forecast-based estimate" actions={modelTime ? <span className="simple-updated">Current estimate · {formatNpt(modelTime)} NPT</span> : undefined}>
    <div className="simple-current-main"><div className="simple-now"><div className="simple-temperature-line"><strong>{latest === null ? "—" : Math.round(latest)}<span>°C</span></strong><Icon className="simple-weather-icon" name={condition.icon} size={46} label={condition.label} /></div><p className="simple-condition-name">{condition.label}</p><p className="simple-condition">{summary}</p></div></div>
    {!!readings.length && <dl className="simple-facts">{readings.map((item) => <div key={item.label}><dt><Icon name={item.icon} size={14} />{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
    {!!additional.length && <details className="simple-expand"><summary>More weather details</summary><dl className="simple-facts secondary">{additional.map((item) => <div key={item.label}><dt><Icon name={item.icon} size={14} />{item.label}</dt><dd>{item.value}</dd></div>)}</dl></details>}
    <details className="simple-expand report-expand"><summary>Latest airport report</summary><StationReport weather={weather} lastAttemptAt={lastAttemptAt} now={now} refreshing={refreshing} refreshError={refreshError} onRefresh={onRefresh} /></details>
  </Panel>;
}

export default function SimpleWeather({ active = false, onStatusChange }: { active?: boolean; onStatusChange?: (status: WeatherApiStatus) => void }) {
  const state = useNepalWeather(active);
  const [view, setView] = useState<ForecastView>("hourly");
  const [metric, setMetric] = useState<Metric>("temperature_2m");
  const [now, setNow] = useState(() => Date.now());
  const weather = state.weather;
  const current = weather?.forecast.current;
  const forecastHours = useMemo(() => upcomingHours(weather).slice(0, 24), [weather]);
  const chartData = useMemo(() => forecastHours.map(({ time, index }) => ({ time, value: n(series(weather, metric)[index]) })), [weather, metric, forecastHours]);
  const chartHasValues = chartData.some(({ value }) => value !== null);
  const dailyDates = weather?.forecast.daily.time ?? [];
  useEffect(() => {
    if (!active) return;
    const status: WeatherApiStatus = weather ? state.weatherError ? "degraded" : "connected" : state.weatherError ? "unavailable" : "checking";
    onStatusChange?.(status);
  }, [active, onStatusChange, state.weatherError, weather]);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [active]);
  const forecastAgeMinutes = weather ? Math.max(0, Math.floor((now - Date.parse(weather.forecast_retrieved_at)) / 60_000)) : null;
  const reportAgeMinutes = weather?.station_report.observation && validTime(weather.station_report.observation.report_time) ? Math.max(0, Math.floor((now - Date.parse(weather.station_report.observation.report_time)) / 60_000)) : weather?.station_report.age_minutes ?? null;

  return <section className="simple-page" aria-label="Nepal weather">
    <header className="simple-heading nepal-weather-heading"><div><span className="simple-eyebrow">NEPAL · CURRENT CONDITIONS & FORECAST</span><h1>Weather in Nepal</h1><p>Current conditions and the outlook for the coming hours and days.</p></div><a className="simple-switch" href="#detailed" onClick={() => window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" })))}>Explore detailed weather <span aria-hidden="true">→</span></a></header>
    <div className="simple-location-context"><Icon name="map-pin" size={16} /><span>Forecast location</span><strong>{stationName("VNKT", "Kathmandu/Tribhuvan Intl", true)}</strong></div>
    {state.weatherError && !weather && <div className="simple-state-gap"><Notice tone="warn" title="Weather data unavailable">{state.weatherError} <button type="button" className="inline-action" onClick={state.reloadWeather} disabled={state.loading}>{state.loading ? "Loading…" : "Try again"}</button></Notice></div>}
    {state.weatherError && weather && <div className="simple-state-gap"><Notice tone="warn" title="Forecast refresh unavailable">The last successful forecast is retained. {state.weatherError}</Notice></div>}
    {weather && forecastAgeMinutes !== null && forecastAgeMinutes > 360 && <div className="simple-state-gap"><Notice tone="warn" title="Forecast may be out of date">This forecast was last retrieved {Math.floor(forecastAgeMinutes / 60)} hours ago. Displayed values are retained until a new request succeeds.</Notice></div>}
    {weather && current && <CurrentWeather weather={weather} loading={state.loading} lastAttemptAt={state.lastAttemptAt} now={now} refreshing={state.reportRefreshing} refreshError={state.reportRefreshError} onRefresh={state.refreshStationReport} />}
    {!weather && state.loading && <Panel title="Current weather" description="Loading Kathmandu weather data."><div className="simple-current-skeleton"><Skeleton height={160} /><Skeleton height={90} /></div></Panel>}
    {weather && <Panel className="simple-forecast-panel" title={view === "hourly" ? "Hourly forecast" : "Upcoming days"} description={view === "hourly" ? "Expected conditions · Nepal time" : dailyDates.length ? `Available for ${dailyDates.length} days · Nepal time` : "Daily forecasts are not available · Nepal time"} actions={<div className="forecast-view-switch" role="group" aria-label="Forecast period"><button type="button" aria-pressed={view === "hourly"} onClick={() => setView("hourly")}>Hourly</button><button type="button" aria-pressed={view === "daily"} onClick={() => setView("daily")}>Daily</button></div>}>
      {view === "hourly" ? <div className="forecast-content" key="hourly">
        {forecastHours.length ? <div className="simple-hours" aria-label="Hourly forecast">{forecastHours.map(({ time, index }) => { const condition = weatherCondition(series(weather, "weather_code")[index]); const chance = n(series(weather, "precipitation_probability")[index]); return <article className="simple-hour" key={time}><time dateTime={time}>{hourLabel(time)}</time><Icon className="hour-icon" name={condition.icon} size={22} label={condition.label} /><strong>{tempLabel(series(weather, "temperature_2m")[index])}</strong><span>{condition.label}</span>{chance !== null && <span>Rain {Math.round(chance)}%</span>}</article>; })}</div> : <Notice title="Hourly forecast unavailable">No upcoming hourly values were returned for this location.</Notice>}
        <div className="simple-chart-controls" role="group" aria-label="Forecast chart metric"><span>Chart metric</span>{METRICS.map((item) => <button key={item.value} type="button" aria-pressed={metric === item.value} onClick={() => setMetric(item.value)}>{item.label}</button>)}</div>
        {chartHasValues ? <div className="simple-trend"><div className="trend-label">{METRICS.find((item) => item.value === metric)?.label} · {METRICS.find((item) => item.value === metric)?.unit}</div><div className="simple-chart-wrap"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={chartData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="time" tickFormatter={hourLabel} minTickGap={40} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} /><YAxis width={45} unit={METRICS.find((item) => item.value === metric)?.unit} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} domain={metric === "precipitation_probability" ? [0, 100] : metric === "temperature_2m" ? ["auto", "auto"] : [0, "auto"]} /><Tooltip labelFormatter={(time) => `${hourLabel(time)} Nepal time`} formatter={(value) => [value === null ? "Unavailable" : `${Number(value).toFixed(1)} ${METRICS.find((item) => item.value === metric)?.unit}`, METRICS.find((item) => item.value === metric)?.label]} /><ReferenceLine y={0} stroke="var(--chart-grid)" />{metric === "precipitation" ? <Area dataKey="value" name="Rainfall" type="monotone" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.16} activeDot={{ r: 3.5 }} connectNulls={false} isAnimationActive animationDuration={300} /> : <Line dataKey="value" name={METRICS.find((item) => item.value === metric)?.label} stroke="var(--series-1)" strokeWidth={2.25} dot={false} activeDot={{ r: 3.5 }} connectNulls={false} isAnimationActive animationDuration={300} />}</ComposedChart></ResponsiveContainer></div></div> : <Notice title={`${METRICS.find((item) => item.value === metric)?.label} trend unavailable`}>No hourly {METRICS.find((item) => item.value === metric)?.label.toLocaleLowerCase()} values are available for this forecast period.</Notice>}
      </div> : <div className="simple-days forecast-content" key="daily">{dailyDates.map((date, index) => { const condition = weatherCondition(weather.forecast.daily.weather_code?.[index]); const high = tempLabel(weather.forecast.daily.temperature_2m_max?.[index]); const low = tempLabel(weather.forecast.daily.temperature_2m_min?.[index]); const chance = n(weather.forecast.daily.precipitation_probability_max?.[index]); return <article className="simple-day" key={String(date)}><time dateTime={String(date)}>{dayLabel(date)}</time><Icon className="day-icon" name={condition.icon} size={24} label={condition.label} /><span className="day-condition">{condition.label}</span><strong>{high}<span> / {low}</span></strong>{chance !== null && <small>Rain {Math.round(chance)}%</small>}</article>; })}</div>}
      <p className="simple-source-note">Forecasts describe expected conditions. Station reports are available separately above.</p>
    </Panel>}
    {weather && <details className="simple-source-panel simple-expand" aria-label="Weather data sources"><summary>About these weather details</summary><div className="simple-source-heading"><div><span className="simple-eyebrow">DATA INFORMATION</span><h2>Sources and update times</h2></div><span>Times shown in Nepal time (NPT)</span></div><div className="source-summary-grid">
      <article><span className="source-summary-icon"><Icon name="database" size={17} /></span><div><strong>NOAA AWC · METAR archive</strong><span>Station observations · Kathmandu/Tribhuvan Intl (VNKT)</span><small>{weather.station_report.observation && validTime(weather.station_report.observation.report_time) ? `Observed ${formatNptDetailed(weather.station_report.observation.report_time)} NPT` : "No archived observation available"}{weather.station_report.checked_at ? ` · Checked ${formatNptDetailed(weather.station_report.checked_at)} NPT` : ""}</small></div><StatusBadge tone={weather.station_report.status === "available" ? stationFreshness(reportAgeMinutes, validTime(weather.station_report.observation?.report_time)).tone : weather.station_report.status === "unavailable" ? "warn" : "neutral"}>{weather.station_report.observation ? stationFreshness(reportAgeMinutes, validTime(weather.station_report.observation.report_time)).label : weather.station_report.status === "unavailable" ? "Unavailable" : "No report"}</StatusBadge></article>
      <article><span className="source-summary-icon"><Icon name="cloud-sun" size={17} /></span><div><strong>Open-Meteo</strong><span>Model estimate and forecasts · VNKT coordinates</span><small>{validTime(current?.time) ? `Model time ${formatNptDetailed(current!.time as string)} NPT` : "Model time unavailable"} · Retrieved {formatNptDetailed(weather.forecast_retrieved_at)} NPT</small></div><StatusBadge tone={forecastAgeMinutes !== null && forecastAgeMinutes > 360 ? "warn" : "ok"}>{forecastAgeMinutes !== null && forecastAgeMinutes > 360 ? "May be out of date" : "Available"}</StatusBadge></article>
    </div><p className="source-details">Station values are archived airport reports. Their observation time differs from when the archive is checked. Open-Meteo supplies estimated current conditions and forecasts; model issue time is not available through this page.</p></details>}
    {!weather && <details className="simple-source-panel simple-expand"><summary>About weather coverage</summary><p className="source-limitation">The connected weather forecast currently covers the Kathmandu/Tribhuvan International Airport location (VNKT). Other Nepal locations are not selectable until a data source is connected for them.</p></details>}
  </section>;
}
