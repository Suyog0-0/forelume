import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import type { NepalWeatherResponse, Observation } from "../contracts";
import { formatNpt, formatNptDetailed } from "../time";
import { useNepalWeather } from "../useNepalWeather";
import { weatherCondition, weatherSummary } from "../weather";
import { formatRelativeMinutes, nptDateKey, parseNptIso } from "../simpleComparison";
import { resolveCanonicalHeroReading } from "../weatherTruth";
import { isNight } from "../solar";
import Icon from "./ui/Icon";
import { MetricIcon } from "./icons/AppIcon";
import WeatherIcon from "./icons/WeatherIcon";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";

const SimpleWeatherComparison = lazy(() => import("./SimpleWeatherComparison"));
const SkyView = lazy(() => import("./sky/SkyView"));

export type WeatherApiStatus = "checking" | "connected" | "degraded" | "unavailable";

const STALE_AFTER_MINUTES = 90;
// The hero's entrance plays once per visit, and only on a direct load (a page switch is already a transition).
let heroEntrancePlayed = false;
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

const tempLabel = (value: unknown) => n(value) === null ? "—" : `${Math.round(n(value)!)}°`;
const cardinal = (degrees: number) => ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(degrees / 22.5) % 16];
const windSummary = (speed: unknown, direction: unknown) => n(speed) === null ? "—" : `${Math.round(n(speed)!)} km/h${n(direction) === null ? "" : ` · ${cardinal(n(direction)!)}`}`;
const validTime = (timestamp: unknown): timestamp is string => typeof timestamp === "string" && Boolean(timestamp && Number.isFinite(parseNptIso(timestamp)));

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
  if (ageMinutes > STALE_AFTER_MINUTES) return { label: "Outdated report", tone: "warn" as const, stale: true };
  return { label: "Recent report", tone: "ok" as const, stale: false };
}

function HeroWeather({ weather, loading, todayIndex, now }: { weather: NepalWeatherResponse | null; loading: boolean; todayIndex: number; now: number }) {
  const [enter] = useState(() => !heroEntrancePlayed && document.documentElement.dataset.vt !== "page");
  useEffect(() => { heroEntrancePlayed = true; }, []);
  if (loading && !weather) {
    return (
      <section className="sw-hero sw-hero-loading" aria-label="Current weather">
        <Skeleton height={148} label="Loading current temperature" />
      </section>
    );
  }
  if (!weather) return null;
  const current = weather.forecast.current;
  const daily = weather.forecast.daily;
  const condition = weatherCondition(current.weather_code);
  const rainChance = n(daily.precipitation_probability_max?.[todayIndex]);
  const humidity = n(current.relative_humidity_2m);
  const windSpeed = n(current.wind_speed_10m);
  const windDir = n(current.wind_direction_10m);
  const heroReading = resolveCanonicalHeroReading({
    stationObservation: weather.station_report.observation,
    forecastCurrentTemp: n(current.temperature_2m),
    nowMs: now,
  });
  const nearTermRainChance = upcomingHours(weather)
    .slice(0, 24)
    .map(({ index }) => n(weather.forecast.hourly.precipitation_probability?.[index]))
    .filter((value): value is number => value !== null)
    .reduce<number | null>((max, value) => max === null ? value : Math.max(max, value), null);
  const summary = weatherSummary({ code: current.weather_code, temperature: heroReading.tempWhole, rainChance: nearTermRainChance, windSpeed });
  const modelTime = typeof current.time === "string" && validTime(current.time) ? current.time : null;

  const extraFacts: Array<{ label: string; value: string; icon: "cloud" | "gauge" | "eye" }> = [
    ...(n(daily.precipitation_sum?.[todayIndex]) === null ? [] : [{ label: "Rainfall today", value: `${n(daily.precipitation_sum?.[todayIndex])!.toFixed(1)} mm`, icon: "cloud" as const }]),
    ...(n(current.pressure_msl) === null ? [] : [{ label: "Air pressure", value: `${Math.round(n(current.pressure_msl)!)} hPa`, icon: "gauge" as const }]),
    ...(n(current.cloud_cover) === null ? [] : [{ label: "Cloud cover", value: `${Math.round(n(current.cloud_cover)!)}%`, icon: "cloud" as const }]),
    ...(n(current.visibility) === null ? [] : [{ label: "Visibility", value: `${(n(current.visibility)! / 1000).toFixed(1)} km`, icon: "eye" as const }]),
  ];

  return (
    <section className="sw-hero" aria-label="Current weather" data-enter={enter ? "" : undefined}>
      <div className="sw-hero-top">
        <div className="sw-location-pill">
          <Icon name="map-pin" size={14} />
          <span>Kathmandu, Nepal</span>
        </div>
        <div className="sw-hero-source-badges">
          <StatusBadge tone={heroReading.freshness.tone}>{heroReading.sourceBadgeLabel}</StatusBadge>
          {modelTime && (
            <span className="sw-updated">
              <Icon name="clock" size={13} />
              {formatNpt(new Date(parseNptIso(modelTime)).toISOString())} NPT
            </span>
          )}
        </div>
      </div>

      <div className="sw-hero-grid">
        <div className="sw-hero-primary">
          <div className="sw-temp-row">
            <strong className="sw-temp">{heroReading.tempWhole === null ? "—" : heroReading.tempWhole}<span>°C</span></strong>
            <div className="sw-condition-badge">
              <span className="wx-icon-badge" data-wx-tone={condition.tone}>
                <WeatherIcon className="sw-hero-icon" condition={condition.icon} size={32} label={condition.label} night={isNight(new Date(now), weather.location.latitude, weather.location.longitude)} />
              </span>
              <div>
                <p className="sw-condition-label">
                  <span className="wx-chip" data-wx-tone={condition.tone}>{condition.label}</span>
                  {heroReading.sourceKind === "airport" && heroReading.modelEstimateWhole !== null && (
                    <span className="meta-sample-pill">Model est: {heroReading.modelEstimateWhole}°C</span>
                  )}
                </p>
                <p className="sw-summary">{summary}</p>
              </div>
            </div>
          </div>
        </div>

        <dl className="sw-visual-metrics">
          <div className="sw-vm-item">
            <dt><Icon name="thermometer" size={13} />Feels · High / Low</dt>
            <dd>
              {n(current.apparent_temperature) !== null ? `${Math.round(n(current.apparent_temperature)!)}°C` : "—"}
              <span className="sw-vm-sub"> · {tempLabel(daily.temperature_2m_max?.[todayIndex])} / {tempLabel(daily.temperature_2m_min?.[todayIndex])}</span>
            </dd>
          </div>
          {windSpeed !== null && (
            <div className="sw-vm-item">
              <dt>
                <MetricIcon name="wind-vane" size={13} className="sw-wind-arrow" style={{ transform: `rotate(${(windDir ?? 0) + 180}deg)` }} />
                Wind
              </dt>
              <dd>{windSummary(windSpeed, windDir)}</dd>
            </div>
          )}
          {humidity !== null && (
            <div className="sw-vm-item">
              <dt><Icon name="droplet" size={13} />Humidity</dt>
              <dd>{Math.round(humidity)}%</dd>
              <span className="sw-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, humidity))}%` }} /></span>
            </div>
          )}
          {rainChance !== null && (
            <div className="sw-vm-item">
              <dt><Icon name="cloud-rain" size={13} />Rain chance</dt>
              <dd>{Math.round(rainChance)}%</dd>
              <span className="sw-meter is-rain" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, rainChance))}%` }} /></span>
            </div>
          )}
        </dl>
      </div>

      {!!extraFacts.length && (
        <details className="sw-more-details">
          <summary>More conditions</summary>
          <dl className="sw-details-strip">
            {extraFacts.map((item) => (
              <div key={item.label}>
                <dt><Icon name={item.icon} size={13} />{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}

export default function SimpleWeather({ active = false, onStatusChange }: { active?: boolean; onStatusChange?: (status: WeatherApiStatus) => void }) {
  const state = useNepalWeather(active);
  const [now, setNow] = useState(() => Date.now());
  const weather = state.weather;
  const current = weather?.forecast.current;

  const allDailyDates = weather?.forecast.daily.time ?? [];
  const todayNpt = nptDateKey(now);
  const todayDailyIndex = Math.max(0, allDailyDates.findIndex((d) => String(d) >= todayNpt));
  const dailyEntries = useMemo(
    () => allDailyDates.slice(todayDailyIndex).map((date, offset) => ({ date: String(date), index: todayDailyIndex + offset })),
    [allDailyDates, todayDailyIndex],
  );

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
  const reportObs = weather?.station_report.observation;
  const reportAgeMinutes = reportObs && validTime(reportObs.report_time)
    ? Math.max(0, Math.floor((now - parseNptIso(reportObs.report_time)) / 60_000))
    : weather?.station_report.age_minutes ?? null;

  return (
    <section className="simple-page" aria-label="Nepal weather">
      <h1 className="visually-hidden">Simple weather</h1>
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
            Last retrieved {Math.floor(forecastAgeMinutes / 60)} hours ago.
          </Notice>
        </div>
      )}

      {(weather && current) ? <HeroWeather weather={weather} loading={state.loading} todayIndex={todayDailyIndex} now={now} /> : state.loading ? <HeroWeather weather={null} loading todayIndex={0} now={now} /> : null}

      {weather && reportObs && (
        <Suspense fallback={null}>
          <SkyView observation={reportObs} station={weather.station_report.station} ageMinutes={reportAgeMinutes} />
        </Suspense>
      )}

      {!weather && state.loading && (
        <Panel className="sw-comparison-panel" title="Hourly forecast & source comparison" description="Loading airport observations and upcoming forecast hours.">
          <Skeleton height={340} label="Loading comparison and hourly forecast" />
        </Panel>
      )}

      {weather && (
        <>
          {/* Combined Source Comparison + Hourly Forecast right at the top */}
          <Suspense
            fallback={
              <Panel className="sw-comparison-panel" title="Hourly forecast & source comparison" description="Live Kathmandu Airport observations alongside upcoming forecast hours.">
                <Skeleton height={340} label="Loading comparison and hourly forecast" />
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

          {/* Compact 7-Day Outlook */}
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
                        <span className="wx-mini-badge" data-wx-tone={condition.tone}>
                          <WeatherIcon className="day-icon" condition={condition.icon} size={17} label={condition.label} />
                        </span>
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

          {/* Progressive Disclosure for Full Station & Source Details */}
          <details
            className="simple-source-panel simple-expand"
            onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) state.ensureStationReport(); }}
          >
            <summary>Station report &amp; source details</summary>
            <div className="sw-disclosure-body">
              {reportObs ? (
                <div className="station-report">
                  <div className="station-report-top">
                    <div className="station-report-identity">
                      <span className="station-report-icon"><Icon name="compass" size={16} /></span>
                      <div>
                        <h3>Kathmandu Airport Station (VNKT)</h3>
                        <p>Observed {formatRelativeMinutes(reportAgeMinutes, "just now")} ({formatNptDetailed(reportObs.report_time)} NPT)</p>
                      </div>
                    </div>
                    <StatusBadge tone={stationFreshness(reportAgeMinutes, true).tone}>
                      {stationFreshness(reportAgeMinutes, true).label}
                    </StatusBadge>
                  </div>
                  <div className="station-report-values">
                    <div className="station-report-temperature"><span>Temperature</span><strong>{reportObs.temp_c === null ? "—" : `${reportObs.temp_c}°C`}</strong></div>
                    <div><span>Conditions</span><strong>{reportObs.weather_text || "Not reported"}</strong></div>
                    <div><span>Wind</span><strong>{observationWind(reportObs)}</strong></div>
                    <div><span>Visibility</span><strong>{reportObs.visibility_m === null ? "Not reported" : reportObs.visibility_capped ? "10 km+" : `${(reportObs.visibility_m / 1000).toFixed(1)} km`}</strong></div>
                    <div><span>Pressure</span><strong>{reportObs.pressure_hpa === null ? "Not reported" : `${reportObs.pressure_hpa} hPa`}</strong></div>
                  </div>
                </div>
              ) : (
                <p className="sw-source-empty">No recent station observation details available.</p>
              )}
              <p className="source-details">
                Forecasts come from Open-Meteo (retrieved {formatNptDetailed(weather.forecast_retrieved_at)} NPT; blended forecast feeds omit a separate model-run timestamp). Station measurements come from Kathmandu Airport reports{weather.station_report.checked_at ? ` (last checked ${formatNptDetailed(weather.station_report.checked_at)} NPT)` : ""}.
              </p>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
