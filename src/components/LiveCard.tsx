import type { CSSProperties, ReactNode } from "react";
import type { ForecastPoint, LatestResponse, Observation } from "../contracts";
import { classifyReportFreshness, formatRelativeMinutes } from "../simpleComparison";
import { roundWholeTemp } from "../weatherTruth";
import { isNight } from "../solar";
import { flightCategoryName, modelName, stationName } from "../displayNames";
import { weatherConditionFromText } from "../weather";
import WeatherIcon from "./icons/WeatherIcon";
import Panel from "./ui/Panel";
import Notice from "./ui/Notice";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import SourceTelemetry from "./ui/SourceTelemetry";
import StatusBadge from "./ui/StatusBadge";
import TableWrap from "./ui/TableWrap";

const STALE_AFTER_MINUTES = 90;
const hasValue = (value: number | null): value is number => value !== null;

function windText(observation: Observation): string {
  if (!hasValue(observation.wind_speed_kt)) return "n/a";
  if (observation.wind_speed_kt === 0) return "Calm";
  const direction = observation.wind_variable ? "Variable" : `${observation.wind_dir_deg ?? "—"}°`;
  return `${direction} at ${observation.wind_speed_kt} kt`;
}

function visibilityText(observation: Observation): string {
  if (!hasValue(observation.visibility_m)) return "n/a";
  return observation.visibility_capped ? "10 km or more" : `${(observation.visibility_m / 1000).toFixed(1)} km`;
}

const timeOnly = (timestamp: string) =>
  new Date(timestamp).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kathmandu",
    hour: "2-digit",
    minute: "2-digit",
  });

function Reading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="reading">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ModelOutlook({ forecasts }: { forecasts: ForecastPoint[] }) {
  const grouped = new Map<string, ForecastPoint[]>();
  for (const forecast of forecasts) {
    const label = modelName(forecast.code, forecast.label);
    grouped.set(label, [...(grouped.get(label) ?? []), forecast]);
  }
  const models = [...grouped].map(([label, items]) => ({ label, items: items.slice(0, 4) }));
  const times = [...new Set(models.flatMap(({ items }) => items.map(({ valid_utc }) => valid_utc)))].sort();

  return (
    <div className="outlook">
      <div className="subhead">
        <h3>Model outlook</h3>
        <span>Forecast estimates · Next 6 hours (NPT)</span>
      </div>
      {models.length === 0 ? (
        <p className="muted-text">No forecast snapshot yet.</p>
      ) : (
        <TableWrap label="Model temperature outlook">
          <table className="data-table compact">
            <thead>
              <tr>
                <th scope="col">Model</th>
                {times.map((time) => (
                  <th scope="col" className="num" key={time}>
                    {timeOnly(time)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {models.map(({ label, items }, index) => (
                <tr key={label}>
                  <th scope="row">
                    <span
                      className="swatch"
                      style={{ "--swatch": `var(--series-${(index % 5) + 1})` } as CSSProperties}
                      aria-hidden="true"
                    />
                    {label}
                  </th>
                  {times.map((time) => {
                    const forecast = items.find((item) => item.valid_utc === time);
                    return (
                      <td className="num" key={time}>
                        {forecast && hasValue(forecast.temp_c) ? `${Math.round(forecast.temp_c)}°` : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}

export default function LiveCard({
  id,
  data,
  refreshing = false,
  lastAttemptAt,
  error,
  onRefresh,
}: {
  id?: string;
  data: LatestResponse | null;
  refreshing?: boolean;
  lastAttemptAt?: string | null;
  error?: string;
  onRefresh?: () => void;
}) {
  if (!data) {
    return (
      <Panel
        id={id}
        className="live"
        flush
        title={stationName("VNKT", "Kathmandu/Tribhuvan Intl", true)}
        actions={<StatusBadge tone="neutral">Checking archive</StatusBadge>}
      >
        <div className="live-loading">
          <Skeleton height={150} label="Loading latest observation" />
          <Skeleton height={116} label="Loading METAR and model outlook" />
        </div>
      </Panel>
    );
  }

  const observation = data.observation;
  if (!observation) {
    return (
      <Panel
        id={id}
        className="live"
        title={stationName(data.station.icao, data.station.name, true)}
        actions={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={onRefresh} error={error} compact />}
      >
        <Notice title="Airport report unavailable">No valid station observation has been recorded yet.</Notice>
      </Panel>
    );
  }

  const age = data.age_minutes;
  const freshness = classifyReportFreshness(age);
  const stale = age !== null && age > STALE_AFTER_MINUTES;
  const delayed = age !== null && !stale && age > 45;
  const obsTone = error || stale ? "warn" : delayed ? "warn" : age === null ? "neutral" : "ok";
  const statusLabel = error ? "Retained reading" : age === null ? "Unknown" : stale ? "Outdated" : delayed ? "Delayed" : freshness.label;
  const condVisual = observation.weather_text ? weatherConditionFromText(observation.weather_text) : null;

  return (
    <Panel
      id={id}
      className="live"
      flush
      title={stationName(data.station.icao, data.station.name, true)}
      actions={
        <div className="report-actions">
          <StatusBadge tone={obsTone} aria-label={`${statusLabel}, official METAR`}>
            {statusLabel}
          </StatusBadge>
          {onRefresh && (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              lastUpdatedAt={data.checked_at}
              error={error}
              compact
            />
          )}
        </div>
      }
    >
      <div className="live-main">
        <div className="temperature">
          <span className="temperature-label">Observed at airport</span>
          <div className="live-temp-row">
            <p className="temperature-value">
              {roundWholeTemp(observation.temp_c) ?? "—"}
              <span>°C</span>
            </p>
            {condVisual && (
              <span className="wx-chip" data-wx-tone={condVisual.tone}>
                <WeatherIcon condition={condVisual.icon} size={15} night={isNight(observation.report_time, data.station.lat, data.station.lon)} />
                {observation.weather_text}
              </span>
            )}
          </div>
          <span className="live-age-summary">
            Observed {formatRelativeMinutes(age, "just now")}
            {error ? " · latest check failed" : ""}
          </span>
        </div>

        <dl className="readings">
          <Reading label="Wind">{windText(observation)}</Reading>
          <Reading label="Visibility">{visibilityText(observation)}</Reading>
          {observation.flight_category && (
            <Reading label="Flight category">{flightCategoryName(observation.flight_category)}</Reading>
          )}
        </dl>
      </div>

      <div className="live-foot">
        <ModelOutlook forecasts={data.next_hours} />

        <details className="sw-more-details metar-disclosure">
          <summary title="Inspect secondary measurements, timestamps, and raw METAR report">
            More measurements, timestamps &amp; raw METAR
          </summary>
          <div className="live-disclosure-body">
            <SourceTelemetry
              obsAgeMinutes={age}
              obsTimeIso={observation.report_time}
              obsTone={obsTone}
              obsStatusLabel={statusLabel}
              checkedAtIso={data.checked_at}
              lastAttemptAtIso={lastAttemptAt}
              checkError={error}
            />
            <dl className="sw-details-strip">
              <div>
                <dt>Dew point</dt>
                <dd>{observation.dewpoint_c ?? "—"} °C</dd>
              </div>
              {hasValue(observation.pressure_hpa) && (
                <div>
                  <dt>Pressure</dt>
                  <dd>{observation.pressure_hpa} hPa</dd>
                </div>
              )}
              <div>
                <dt>Station ID</dt>
                <dd>{data.station.icao}</dd>
              </div>
            </dl>
            <p className="raw" aria-label="Raw METAR aviation weather report" tabIndex={0}>
              {observation.raw_metar}
            </p>
          </div>
        </details>
      </div>
    </Panel>
  );
}
