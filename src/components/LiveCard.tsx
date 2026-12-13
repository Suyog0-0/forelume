import type { CSSProperties, ReactNode } from "react";
import type { ForecastPoint, LatestResponse, Observation } from "../contracts";
import { ageText, formatNptDetailed } from "../time";
import Panel from "./ui/Panel";
import StatusBadge from "./ui/StatusBadge";
import Notice from "./ui/Notice";
import Skeleton from "./ui/Skeleton";
import TableWrap from "./ui/TableWrap";
import { flightCategoryName, modelName, stationName } from "../displayNames";
import Icon from "./ui/Icon";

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
const timeOnly = (timestamp: string) => new Date(timestamp).toLocaleTimeString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });
function Reading({ label, children }: { label: string; children: ReactNode }) { return <div className="reading"><dt>{label}</dt><dd>{children}</dd></div>; }

function ModelOutlook({ forecasts }: { forecasts: ForecastPoint[] }) {
  const grouped = new Map<string, ForecastPoint[]>();
  for (const forecast of forecasts) { const label = modelName(forecast.code, forecast.label); grouped.set(label, [...(grouped.get(label) ?? []), forecast]); }
  const models = [...grouped].map(([label, items]) => ({ label, items: items.slice(0, 4) }));
  const times = [...new Set(models.flatMap(({ items }) => items.map(({ valid_utc }) => valid_utc)))].sort();
  return <div className="outlook"><div className="subhead"><h3>Model outlook</h3><span>Next 6 hours, Nepal time</span></div>
    {models.length === 0 ? <p className="muted-text">No forecast snapshot yet.</p> : <TableWrap label="Model temperature outlook"><table className="data-table compact"><thead><tr><th scope="col">Model</th>{times.map((time) => <th scope="col" className="num" key={time}>{timeOnly(time)}</th>)}</tr></thead><tbody>{models.map(({ label, items }, index) => <tr key={label}><th scope="row"><span className="swatch" style={{ "--swatch": `var(--series-${(index % 5) + 1})` } as CSSProperties} aria-hidden="true" />{label}</th>{times.map((time) => { const forecast = items.find((item) => item.valid_utc === time); return <td className="num" key={time}>{forecast && hasValue(forecast.temp_c) ? `${Math.round(forecast.temp_c)}°` : "—"}</td>; })}</tr>)}</tbody></table></TableWrap>}
  </div>;
}

export default function LiveCard({ id, data, refreshing = false, lastAttemptAt, onRefresh }: { id?: string; data: LatestResponse | null; refreshing?: boolean; lastAttemptAt?: string | null; onRefresh?: () => void }) {
  if (!data) {
    return (
      <Panel
        id={id}
        className="live"
        flush
        title={stationName("VNKT", "Kathmandu/Tribhuvan Intl", true)}
        description="Airport weather observation · METAR · NOAA Aviation Weather Center archive"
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
  if (!observation) return <section id={id} className="panel live" aria-label="Latest airport observation"><div className="live-loading"><Notice title="No observation yet">No airport observation has been collected yet.</Notice></div></section>;
  const age = data.age_minutes;
  const freshnessUnknown = age === null;
  const stale = age !== null && age > STALE_AFTER_MINUTES;
  const delayed = age !== null && !stale && age > 60;
  const freshnessLabel = freshnessUnknown ? "Freshness unavailable" : stale ? "Report is stale" : delayed ? "Report is delayed" : "Fresh report";
  const tone = stale ? "danger" : delayed ? "warn" : freshnessUnknown ? "neutral" : "ok";
  return <Panel id={id} className="live" flush title={stationName(data.station.icao, data.station.name, true)} description="Airport weather observation · METAR · NOAA Aviation Weather Center archive" actions={<div className="report-actions"><StatusBadge tone={tone} aria-label={`${freshnessLabel}, official METAR`}>{freshnessLabel}</StatusBadge>{onRefresh && <button type="button" className="refresh-button" onClick={onRefresh} disabled={refreshing}><Icon name="refresh" size={15} />{refreshing ? "Checking…" : "Refresh"}</button>}</div>}>
    <div className="live-main"><div className="temperature"><span className="temperature-label">Air temperature</span><p className="temperature-value">{observation.temp_c ?? "—"}<span>°C</span></p><p className="temperature-meta">{ageText(data.age_minutes)} · Observed {formatNptDetailed(observation.report_time)} NPT</p><p className="temperature-meta">Last checked {formatNptDetailed(data.checked_at)} NPT{lastAttemptAt && new Date(lastAttemptAt).getTime() > new Date(data.checked_at).getTime() ? ` · latest attempt ${formatNptDetailed(lastAttemptAt)} NPT` : ""}</p></div>
      <dl className="readings"><Reading label="Dew point">{observation.dewpoint_c ?? "—"}<small>°C</small></Reading><Reading label="Wind">{windText(observation)}</Reading><Reading label="Visibility">{visibilityText(observation)}</Reading>{hasValue(observation.pressure_hpa) && <Reading label="Pressure">{observation.pressure_hpa}<small>hPa</small></Reading>}{observation.flight_category && <Reading label="Flight category">{flightCategoryName(observation.flight_category)}</Reading>}{observation.weather_text && <Reading label="Reported conditions">{observation.weather_text}</Reading>}</dl>
    </div><div className="live-foot"><div className="metar"><div className="subhead"><h3 title="METAR is the standard aviation weather report.">Raw METAR</h3></div><p className="raw" aria-label="Raw METAR aviation weather report" tabIndex={0}>{observation.raw_metar}</p></div><ModelOutlook forecasts={data.next_hours} /></div>
  </Panel>;
}
