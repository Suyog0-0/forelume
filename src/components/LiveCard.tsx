import type { CSSProperties, ReactNode } from "react";
import type { ForecastPoint, LatestResponse, Observation } from "../contracts";
import { classifyReportFreshness } from "../simpleComparison";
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
        <h3>Model outlook (forecast estimates)</h3>
        <span>Open-Meteo next 6 hours · Nepal time</span>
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
        description="Official METAR station archive · NOAA Aviation Weather Center"
        actions={<StatusBadge tone="neutral">Checking archive</StatusBadge>}
      >
        <div className="live-loading">
          <Skeleton height={160} label="Loading latest observation" />
          <Skeleton height={116} label="Loading METAR and model outlook" />
        </div>
      </Panel>
    );
  }

  const observation = data.observation;
  if (!observation) {
    return (
      <section id={id} className="panel live" aria-label="Latest airport observation">
        <div className="live-loading">
          <Notice title="No observation yet">No airport observation has been collected yet.</Notice>
        </div>
      </section>
    );
  }

  const age = data.age_minutes;
  const freshness = classifyReportFreshness(age);
  const stale = age !== null && age > STALE_AFTER_MINUTES;
  const delayed = age !== null && !stale && age > 45;
  const obsTone = stale ? "danger" : delayed ? "warn" : age === null ? "neutral" : "ok";
  const statusLabel = age === null ? "Unknown" : stale ? "Outdated" : delayed ? "Getting old" : freshness.label;

  return (
    <Panel
      id={id}
      className="live"
      flush
      title={stationName(data.station.icao, data.station.name, true)}
      description="Official METAR observation · NOAA Aviation Weather Center"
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
            />
          )}
        </div>
      }
    >
      <div className="live-main">
        <div className="temperature">
          <span className="temperature-label">Observed temperature</span>
          <p className="temperature-value">
            {observation.temp_c ?? "—"}
            <span>°C</span>
          </p>
          <SourceTelemetry
            obsAgeMinutes={age}
            obsTimeIso={observation.report_time}
            obsTone={obsTone}
            obsStatusLabel={statusLabel}
            checkedAtIso={data.checked_at}
            lastAttemptAtIso={lastAttemptAt}
            checkError={error}
          />
        </div>

        <dl className="readings">
          <Reading label="Dew point">
            {observation.dewpoint_c ?? "—"}
            <small>°C</small>
          </Reading>
          <Reading label="Wind">{windText(observation)}</Reading>
          <Reading label="Visibility">{visibilityText(observation)}</Reading>
          {hasValue(observation.pressure_hpa) && (
            <Reading label="Pressure">
              {observation.pressure_hpa}
              <small>hPa</small>
            </Reading>
          )}
          {observation.flight_category && (
            <Reading label="Flight category">{flightCategoryName(observation.flight_category)}</Reading>
          )}
          {observation.weather_text && (() => {
            const visual = weatherConditionFromText(observation.weather_text);
            return (
              <Reading label="Reported conditions">
                <span className="wx-chip" data-wx-tone={visual.tone}>
                  <WeatherIcon condition={visual.icon} size={14} />
                  {observation.weather_text}
                </span>
              </Reading>
            );
          })()}
        </dl>
      </div>

      <div className="live-foot">
        <ModelOutlook forecasts={data.next_hours} />
        <details className="sw-more-details metar-disclosure">
          <summary title="METAR is the standard coded aviation weather report.">Raw aviation METAR report</summary>
          <p className="raw" aria-label="Raw METAR aviation weather report" tabIndex={0}>
            {observation.raw_metar}
          </p>
        </details>
      </div>
    </Panel>
  );
}
