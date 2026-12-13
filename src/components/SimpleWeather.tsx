import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { NepalWeatherResponse, Observation } from "../contracts";
import { formatNpt, formatNptDetailed } from "../time";
import { useNepalWeather } from "../useNepalWeather";
import { weatherCondition, weatherSummary } from "../weather";
import { nptDateKey, parseNptIso } from "../simpleComparison";
import type { SimpleWeatherMetric } from "./SimpleWeatherChart";
import Icon from "./ui/Icon";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";

const SimpleWeatherChart = lazy(() => import("./SimpleWeatherChart"));
const SimpleWeatherComparison = lazy(() => import("./SimpleWeatherComparison"));

type Metric = SimpleWeatherMetric;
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
  const currentTime = typeof weather?.forecast.current.time === "string" ? parseNptIso(weather.forecast.current.time) : Number.NaN;
  return times
    .map((time, index) => ({ time: String(time), ms: parseNptIso(String(time)), index }))
    .filter(({ ms }) => Number.isFinite(ms) && (!Number.isFinite(currentTime) || ms >= currentTime))
    .map(({ time, index }) => ({ time, index }));
};

const dayLabel = (value: unknown, index: number) => {
  if (typeof value !== "string") return "—";
  if (index === 0) return "Today";
  return new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Kathmandu", weekday: "short", day: "numeric", month: "short" });
};

const hourLabel = (value: unknown, index?: number) => {
  if (typeof value !== "string") return "—";
  if (index === 0) return "Now";
  return new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });
};

const hourAxisLabel = (value: unknown) =>
  typeof value === "string"
    ? new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu", weekday: "short", hour: "2-digit" })
    : "—";

const tempLabel = (value: unknown) => n(value) === null ? "—" : `${Math.round(n(value)!)}°`;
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
  if (!hasTimestamp) return { label: "Report time unavailable", tone: "neutral" as const, stale: true };
  if (ageMinutes === null) return { label: "Freshness unknown", tone: "neutral" as const, stale: true };
  if (ageMinutes > STALE_AFTER_MINUTES) return { label: "Older report", tone: "warn" as const, stale: true };
  return { label: "Recent report", tone: "ok" as const, stale: false };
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
  return (
    <section className={`station-report${freshness.stale && observation ? " is-stale" : ""}`} aria-label="Kathmandu weather station report">
      <div className="station-report-top">
        <div className="station-report-identity">
          <span className="station-report-icon"><Icon name="compass" size={17} /></span>
          <div>
            <h3>Latest station report</h3>
            <p>Kathmandu weather station</p>
          </div>
        </div>
        <StatusBadge tone={observation ? freshness.tone : report.status === "unavailable" ? "warn" : "neutral"}>
          {observation ? freshness.label : refreshing && !report.checked_at ? "Checking…" : report.status === "unavailable" ? "Unavailable" : "No report yet"}
        </StatusBadge>
      </div>
      {observation ? (
        <>
          <div className="station-report-values">
            <div className="station-report-temperature"><span>Measured temperature</span><strong>{observation.temp_c === null ? "—" : `${observation.temp_c}°C`}</strong></div>
            <div><span>Conditions</span><strong>{observation.weather_text || "Not reported"}</strong></div>
            <div><span>Wind</span><strong>{observationWind(observation)}</strong></div>
            <div><span>Visibility</span><strong>{observation.visibility_m === null ? "Not reported" : observation.visibility_capped ? "10 km or more" : `${(observation.visibility_m / 1000).toFixed(1)} km`}</strong></div>
            <div><span>Pressure</span><strong>{observation.pressure_hpa === null ? "Not reported" : `${observation.pressure_hpa} hPa`}</strong></div>
          </div>
          {freshness.stale && (
            <p className="station-stale-note">
              <Icon name="alert" size={15} />
              Latest station report is older than usual and may not reflect current weather.
            </p>
          )}
          <div className="station-report-meta">
            <span><Icon name="clock" size={14} /><strong>Reported</strong> {observedAt ? `${formatNptDetailed(observedAt)} NPT` : "Time unavailable"}</span>
            {report.checked_at && <span><strong>Last checked</strong> {formatNptDetailed(report.checked_at)} NPT</span>}
            {report.status === "unavailable" && <span className="station-report-error">{report.error ?? "Latest check failed; previous report retained."}</span>}
            {refreshError && <span className="station-report-error">{refreshError}</span>}
          </div>
        </>
      ) : (
        <div className="station-report-empty">
          <p>{refreshing && !report.checked_at ? "Checking the latest weather station report…" : report.status === "unavailable" ? report.error ?? "The station report could not be checked." : "No station report is available yet."}</p>
          {refreshError && <p className="station-report-error">{refreshError}</p>}
          {report.checked_at && <small>Last successful check: {formatNptDetailed(report.checked_at)} NPT</small>}
        </div>
      )}
      <div className="station-report-actions">
        <small>{lastAttemptAt ? `Last attempt ${formatNptDetailed(lastAttemptAt)} NPT` : report.attempted_at ? `Last attempt ${formatNptDetailed(report.attempted_at)} NPT` : "No check yet"}</small>
        <button type="button" className="refresh-button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh station report">
          <Icon name="refresh" size={14} />
          {refreshing ? "Checking…" : "Refresh report"}
        </button>
      </div>
    </section>
  );
}

function HeroWeather({ weather, loading, todayIndex }: { weather: NepalWeatherResponse | null; loading: boolean; todayIndex: number }) {
  if (loading && !weather) {
    return (
      <section className="sw-hero sw-hero-loading" aria-label="Current weather">
        <Skeleton height={164} label="Loading current temperature" />
        <Skeleton height={52} label="Loading weather details" />
      </section>
    );
  }
  if (!weather) return null;
  const current = weather.forecast.current;
  const daily = weather.forecast.daily;
  const condition = weatherCondition(current.weather_code);
  const latest = n(current.temperature_2m);
  const rainChance = n(daily.precipitation_probability_max?.[todayIndex]);
  const nearTermRainChance = upcomingHours(weather)
    .slice(0, 24)
    .map(({ index }) => n(weather.forecast.hourly.precipitation_probability?.[index]))
    .filter((value): value is number => value !== null)
    .reduce<number | null>((max, value) => max === null ? value : Math.max(max, value), null);
  const summary = weatherSummary({ code: current.weather_code, temperature: latest, rainChance: nearTermRainChance, windSpeed: current.wind_speed_10m });
  const modelTime = typeof current.time === "string" && validTime(current.time) ? current.time : null;

  const primaryFacts: Array<{ label: string; value: string; icon: "thermometer" | "wind" | "droplet" | "cloud" }> = [
    ...(n(current.apparent_temperature) === null ? [] : [{ label: "Feels like", value: `${Math.round(n(current.apparent_temperature)!)}°C`, icon: "thermometer" as const }]),
    ...(n(daily.temperature_2m_max?.[todayIndex]) === null && n(daily.temperature_2m_min?.[todayIndex]) === null ? [] : [{ label: "High · Low", value: `${tempLabel(daily.temperature_2m_max?.[todayIndex])} · ${tempLabel(daily.temperature_2m_min?.[todayIndex])}`, icon: "thermometer" as const }]),
    ...(n(current.wind_speed_10m) === null ? [] : [{ label: "Wind", value: windSummary(current.wind_speed_10m, current.wind_direction_10m), icon: "wind" as const }]),
    ...(rainChance === null ? [] : [{ label: "Chance of rain", value: `${Math.round(rainChance)}%`, icon: "cloud" as const }]),
  ];

  const extraFacts: Array<{ label: string; value: string; icon: "droplet" | "cloud" | "gauge" | "eye" }> = [
    ...(n(current.relative_humidity_2m) === null ? [] : [{ label: "Humidity", value: `${Math.round(n(current.relative_humidity_2m)!)}%`, icon: "droplet" as const }]),
    ...(n(daily.precipitation_sum?.[todayIndex]) === null ? [] : [{ label: "Rainfall today", value: `${n(daily.precipitation_sum?.[todayIndex])!.toFixed(1)} mm`, icon: "cloud" as const }]),
    ...(n(current.pressure_msl) === null ? [] : [{ label: "Air pressure", value: `${Math.round(n(current.pressure_msl)!)} hPa`, icon: "gauge" as const }]),
    ...(n(current.cloud_cover) === null ? [] : [{ label: "Cloud cover", value: `${Math.round(n(current.cloud_cover)!)}%`, icon: "cloud" as const }]),
    ...(n(current.visibility) === null ? [] : [{ label: "Visibility", value: `${(n(current.visibility)! / 1000).toFixed(1)} km`, icon: "eye" as const }]),
  ];

  return (
    <section className="sw-hero" aria-label="Current weather">
      <div className="sw-hero-top">
        <div className="sw-location-pill">
          <Icon name="map-pin" size={15} />
          <span>Kathmandu, Nepal</span>
        </div>
        {modelTime && (
          <span className="sw-updated">
            <Icon name="clock" size={13} />
            Estimated weather · {formatNpt(modelTime)} NPT
          </span>
        )}
      </div>

      <div className="sw-hero-grid">
        <div className="sw-hero-primary">
          <div className="sw-temp-row">
            <strong className="sw-temp">{latest === null ? "—" : Math.round(latest)}<span>°C</span></strong>
            <div className="sw-condition-badge">
              <Icon className="sw-hero-icon" name={condition.icon} size={44} label={condition.label} />
              <div>
                <p className="sw-condition-label">{condition.label}</p>
                <p className="sw-summary">{summary}</p>
              </div>
            </div>
          </div>
        </div>

        {!!primaryFacts.length && (
          <dl className="sw-primary-stats">
            {primaryFacts.map((item) => (
              <div key={item.label} className="sw-stat-item">
                <dt><Icon name={item.icon} size={14} />{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {!!extraFacts.length && (
        <dl className="sw-details-strip" aria-label="Additional weather details">
          {extraFacts.map((item) => (
            <div key={item.label}>
              <dt><Icon name={item.icon} size={14} />{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export default function SimpleWeather({ active = false, onStatusChange }: { active?: boolean; onStatusChange?: (status: WeatherApiStatus) => void }) {
  const state = useNepalWeather(active);
  const [metric, setMetric] = useState<Metric>("temperature_2m");
  const [now, setNow] = useState(() => Date.now());
  const weather = state.weather;
  const current = weather?.forecast.current;
  const forecastHours = useMemo(() => upcomingHours(weather).slice(0, 24), [weather]);
  const chartData = useMemo(() => forecastHours.map(({ time, index }) => ({ time, value: n(series(weather, metric)[index]) })), [weather, metric, forecastHours]);
  const chartHasValues = chartData.some(({ value }) => value !== null);
  const allDailyDates = weather?.forecast.daily.time ?? [];
  const todayNpt = nptDateKey(now);
  const todayDailyIndex = Math.max(0, allDailyDates.findIndex((d) => String(d) >= todayNpt));
  const dailyEntries = useMemo(
    () => allDailyDates.slice(todayDailyIndex).map((date, offset) => ({ date: String(date), index: todayDailyIndex + offset })),
    [allDailyDates, todayDailyIndex],
  );
  const activeMetric = METRICS.find((item) => item.value === metric) ?? METRICS[0];

  const weeklyRange = useMemo(() => {
    const mins = dailyEntries.map(({ index }) => n(weather?.forecast.daily.temperature_2m_min?.[index])).filter((v): v is number => v !== null);
    const maxs = dailyEntries.map(({ index }) => n(weather?.forecast.daily.temperature_2m_max?.[index])).filter((v): v is number => v !== null);
    const low = mins.length ? Math.min(...mins) : 0;
    const high = maxs.length ? Math.max(...maxs) : 30;
    return { low, span: Math.max(1, high - low) };
  }, [weather, dailyEntries]);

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
  const reportAgeMinutes = weather?.station_report.observation && validTime(weather.station_report.observation.report_time)
    ? Math.max(0, Math.floor((now - Date.parse(weather.station_report.observation.report_time)) / 60_000))
    : weather?.station_report.age_minutes ?? null;

  return (
    <section className="simple-page" aria-label="Nepal weather">
      <header className="sw-page-head">
        <div>
          <span className="simple-eyebrow">NEPAL WEATHER</span>
          <h1>Weather in Kathmandu</h1>
          <p>Clear current conditions and what to expect over the coming hours and days.</p>
        </div>
      </header>

      {state.weatherError && !weather && (
        <div className="simple-state-gap">
          <Notice tone="warn" title="Weather data unavailable">
            {state.weatherError}{" "}
            <button type="button" className="inline-action" onClick={() => void state.reloadWeather()} disabled={state.loading}>
              {state.loading ? "Loading…" : "Try again"}
            </button>
          </Notice>
        </div>
      )}
      {state.weatherError && weather && (
        <div className="simple-state-gap">
          <Notice tone="warn" title="Refresh unavailable">Showing the last loaded forecast. {state.weatherError}</Notice>
        </div>
      )}
      {weather && forecastAgeMinutes !== null && forecastAgeMinutes > 360 && (
        <div className="simple-state-gap">
          <Notice tone="warn" title="Forecast may be out of date">
            Last retrieved {Math.floor(forecastAgeMinutes / 60)} hours ago. Values stay visible until a fresh update succeeds.
          </Notice>
        </div>
      )}

      {(weather && current) ? <HeroWeather weather={weather} loading={state.loading} todayIndex={todayDailyIndex} /> : state.loading ? <HeroWeather weather={null} loading todayIndex={0} /> : null}

      {!weather && state.loading && (
        <Panel className="simple-forecast-panel" title="Hourly forecast" description="Next 24 hours · Nepal time">
          <div className="simple-current-skeleton">
            <Skeleton height={154} />
            <Skeleton height={220} />
          </div>
        </Panel>
      )}

      {weather && (
        <>
          <Panel className="simple-forecast-panel" title="Hourly forecast" description="Next 24 hours · Nepal time">
            {forecastHours.length ? (
              <div className="simple-hours" aria-label="Hourly forecast">
                {forecastHours.map(({ time, index }, idx) => {
                  const condition = weatherCondition(series(weather, "weather_code")[index]);
                  const chance = n(series(weather, "precipitation_probability")[index]);
                  return (
                    <article className={`simple-hour${idx === 0 ? " is-now" : ""}`} key={time}>
                      <time dateTime={time}>{hourLabel(time, idx)}</time>
                      <Icon className="hour-icon" name={condition.icon} size={24} label={condition.label} />
                      <strong>{tempLabel(series(weather, "temperature_2m")[index])}</strong>
                      <span className="hour-condition">{condition.label}</span>
                      {chance !== null && <span className="hour-rain"><Icon name="droplet" size={11} />{Math.round(chance)}%</span>}
                    </article>
                  );
                })}
              </div>
            ) : (
              <Notice title="Hourly forecast unavailable">No upcoming hourly values were returned for this location.</Notice>
            )}

            <div className="simple-chart-controls" role="group" aria-label="Forecast chart metric">
              <span>Trend</span>
              {METRICS.map((item) => (
                <button key={item.value} type="button" aria-pressed={metric === item.value} onClick={() => setMetric(item.value)}>
                  {item.label}
                </button>
              ))}
            </div>
            {chartHasValues ? (
              <Suspense
                fallback={
                  <div className="simple-trend">
                    <div className="trend-label">{activeMetric.label} · {activeMetric.unit}</div>
                    <div className="simple-chart-wrap"><Skeleton height={210} label="Loading forecast chart" /></div>
                  </div>
                }
              >
                <SimpleWeatherChart data={chartData} metric={metric} label={activeMetric.label} unit={activeMetric.unit} hourLabel={hourAxisLabel} />
              </Suspense>
            ) : (
              <Notice title={`${activeMetric.label} trend unavailable`}>
                No hourly {activeMetric.label.toLocaleLowerCase()} values are available for this period.
              </Notice>
            )}
          </Panel>

          <Panel
            className="simple-daily-panel"
            title="Upcoming days"
            description={dailyEntries.length ? `${dailyEntries.length}-day outlook · Nepal time` : "Daily forecast unavailable"}
          >
            {dailyEntries.length ? (
              <ul className="sw-daily-list" aria-label="Upcoming daily forecast">
                {dailyEntries.map(({ date, index }, displayIndex) => {
                  const condition = weatherCondition(weather.forecast.daily.weather_code?.[index]);
                  const lowVal = n(weather.forecast.daily.temperature_2m_min?.[index]);
                  const highVal = n(weather.forecast.daily.temperature_2m_max?.[index]);
                  const chance = n(weather.forecast.daily.precipitation_probability_max?.[index]);
                  const startPct = lowVal !== null ? Math.max(0, Math.min(100, ((lowVal - weeklyRange.low) / weeklyRange.span) * 100)) : 0;
                  const widthPct = lowVal !== null && highVal !== null ? Math.max(8, ((highVal - lowVal) / weeklyRange.span) * 100) : 25;
                  return (
                    <li className="sw-day-row" key={date}>
                      <time className="sw-day-date" dateTime={date}>{dayLabel(date, displayIndex)}</time>
                      <span className="sw-day-cond">
                        <Icon className="day-icon" name={condition.icon} size={20} label={condition.label} />
                        <span>{condition.label}</span>
                      </span>
                      <span className="sw-day-rain">
                        {chance !== null ? <><Icon name="droplet" size={12} />{Math.round(chance)}%</> : "—"}
                      </span>
                      <div className="sw-day-temps" aria-label={`Low ${tempLabel(lowVal)}, high ${tempLabel(highVal)}`}>
                        <span className="sw-temp-low">{tempLabel(lowVal)}</span>
                        <span className="sw-temp-bar" aria-hidden="true">
                          <i style={{ left: `${startPct}%`, width: `${Math.min(100 - startPct, widthPct)}%` }} />
                        </span>
                        <span className="sw-temp-high">{tempLabel(highVal)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Notice title="Daily forecast unavailable">No daily outlook values were returned.</Notice>
            )}
          </Panel>

          <Suspense
            fallback={
              <Panel className="sw-comparison-panel" title="Weather Data Comparison" description="See how recent the latest airport weather report is compared with the latest weather forecast.">
                <Skeleton height={340} label="Loading weather data comparison" />
              </Panel>
            }
          >
            <SimpleWeatherComparison
              weather={weather}
              now={now}
              reportRefreshing={state.reportRefreshing}
              reportRefreshError={state.reportRefreshError}
              onRefreshReport={state.refreshStationReport}
            />
          </Suspense>

          <section className="sw-disclosures" aria-label="Additional station and source information">
            <details
              className="simple-source-panel simple-expand"
              onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) state.ensureStationReport(); }}
            >
              <summary>Latest station report</summary>
              <StationReport
                weather={weather}
                lastAttemptAt={state.lastAttemptAt}
                now={now}
                refreshing={state.reportRefreshing}
                refreshError={state.reportRefreshError}
                onRefresh={state.refreshStationReport}
              />
            </details>

            <details
              className="simple-source-panel simple-expand"
              onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) state.ensureStationReport(); }}
            >
              <summary>About this weather forecast</summary>
              <div className="simple-source-heading">
                <div>
                  <span className="simple-eyebrow">DATA INFORMATION</span>
                  <h2>Sources and update times</h2>
                </div>
                <span>Times shown in Nepal time (NPT)</span>
              </div>
              <div className="source-summary-grid">
                <article>
                  <span className="source-summary-icon"><Icon name="compass" size={17} /></span>
                  <div>
                    <strong>Kathmandu airport weather station</strong>
                    <span>Direct ground observations</span>
                    <small>
                      {weather.station_report.observation && validTime(weather.station_report.observation.report_time)
                        ? `Reported ${formatNptDetailed(weather.station_report.observation.report_time)} NPT`
                        : "No recent station report available"}
                      {weather.station_report.checked_at ? ` · Checked ${formatNptDetailed(weather.station_report.checked_at)} NPT` : ""}
                    </small>
                  </div>
                  <StatusBadge
                    tone={weather.station_report.status === "available"
                      ? stationFreshness(reportAgeMinutes, validTime(weather.station_report.observation?.report_time)).tone
                      : weather.station_report.status === "unavailable" ? "warn" : "neutral"}
                  >
                    {weather.station_report.observation
                      ? stationFreshness(reportAgeMinutes, validTime(weather.station_report.observation.report_time)).label
                      : weather.station_report.status === "unavailable" ? "Unavailable" : "No report"}
                  </StatusBadge>
                </article>
                <article>
                  <span className="source-summary-icon"><Icon name="cloud-sun" size={17} /></span>
                  <div>
                    <strong>Weather forecast service</strong>
                    <span>Estimated current conditions and 7-day outlook</span>
                    <small>
                      {validTime(current?.time) ? `Valid ${formatNptDetailed(current!.time as string)} NPT` : "Time unavailable"} · Retrieved {formatNptDetailed(weather.forecast_retrieved_at)} NPT
                    </small>
                  </div>
                  <StatusBadge tone={forecastAgeMinutes !== null && forecastAgeMinutes > 360 ? "warn" : "ok"}>
                    {forecastAgeMinutes !== null && forecastAgeMinutes > 360 ? "May be out of date" : "Available"}
                  </StatusBadge>
                </article>
              </div>
              <p className="source-details">
                Forecast values are model-based estimates for Kathmandu. Station measurements are recorded independently at the airport and may be older if no recent report was issued.
              </p>
            </details>
          </section>
        </>
      )}

      {!weather && !state.loading && (
        <details className="simple-source-panel simple-expand">
          <summary>About weather coverage</summary>
          <p className="source-limitation">
            This forecast currently covers Kathmandu, Nepal. Other locations will appear as additional stations are connected.
          </p>
        </details>
      )}
    </section>
  );
}
