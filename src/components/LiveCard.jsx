import { ageText, formatNpt } from "../time";

const STALE_AFTER_MINUTES = 90;

function windText(observation) {
  if (observation.wind_speed_kt === null || observation.wind_speed_kt === undefined) return "n/a";
  if (observation.wind_speed_kt === 0) return "Calm";
  const direction = observation.wind_variable ? "Variable" : `${observation.wind_dir_deg ?? "—"}°`;
  return `${direction} at ${observation.wind_speed_kt} kt`;
}

function visibilityText(observation) {
  if (observation.visibility_m === null || observation.visibility_m === undefined) return "n/a";
  return observation.visibility_capped ? "10 km or more" : `${(observation.visibility_m / 1000).toFixed(1)} km`;
}

export default function LiveCard({ data }) {
  if (!data) return <div className="loading-card">Loading latest observation…</div>;
  const observation = data.observation;
  if (!observation) return <div className="loading-card">No airport observation has been collected yet.</div>;

  const freshnessUnknown = data.age_minutes === null || data.age_minutes === undefined;
  const stale = !freshnessUnknown && data.age_minutes > STALE_AFTER_MINUTES;
  const delayed = !stale && data.age_minutes > 60;
  const freshnessLabel = freshnessUnknown ? "Freshness unavailable" : stale ? "Report is stale" : delayed ? "Report is delayed" : "Fresh report";
  const byModel = {};
  for (const forecast of data.next_hours) (byModel[forecast.label] = byModel[forecast.label] || []).push(forecast);

  return (
    <section className={`live-observation${stale ? " stale" : ""}`} aria-label="Latest airport observation">
      <div className="observation-head">
        <div>
          <p className="eyebrow">Live observation <span className="eyebrow-divider">/</span> Official METAR</p>
          <h2>{data.station.name}<span className="station-code">{data.station.icao}</span></h2>
        </div>
        <div className={`observation-status${stale ? " is-stale" : delayed ? " is-delayed" : freshnessUnknown ? " is-unknown" : ""}`} aria-label={`${freshnessLabel}, official METAR`}><i />Official METAR <span>·</span> {freshnessLabel}</div>
      </div>

      <div className="weather-reading">
        <div className="temperature-block">
          <span className="metric-kicker">Air temperature</span>
          <p className="big">{observation.temp_c ?? "—"}<span>°C</span></p>
          <p className={`freshness${stale ? " is-stale" : delayed ? " is-delayed" : freshnessUnknown ? " is-unknown" : ""}`}><span className="freshness-dot" />{ageText(data.age_minutes)} <i>·</i> Issued {formatNpt(observation.report_time)} Nepal time</p>
        </div>
        <div className="reading-details">
          <div className="reading-detail"><span>Dew point</span><strong>{observation.dewpoint_c ?? "—"}<small>°C</small></strong></div>
          <div className="reading-detail"><span>Wind</span><strong>{windText(observation)}</strong></div>
          <div className="reading-detail"><span>Visibility</span><strong>{visibilityText(observation)}</strong></div>
          {observation.pressure_hpa !== null && observation.pressure_hpa !== undefined && <div className="reading-detail"><span>Pressure</span><strong>{observation.pressure_hpa}<small>hPa</small></strong></div>}
          {observation.flight_category && <div className="reading-detail"><span>Flight category</span><strong>{observation.flight_category}</strong></div>}
          {observation.weather_text && <div className="reading-detail"><span>Conditions</span><strong>{observation.weather_text}</strong></div>}
        </div>
      </div>

      <div className="observation-foot">
        <div className="metar-block"><span className="raw-label" title="METAR is the standard aviation weather report.">Raw METAR report</span><p className="raw" aria-label="Raw METAR aviation weather report">{observation.raw_metar}</p></div>
        <div className="forecast-strip">
          <div className="forecast-title"><h3>Model outlook</h3><span>Next 6 hours</span></div>
          {Object.keys(byModel).length === 0 && <p className="small">No forecast snapshot yet.</p>}
          <div className="forecast-grid">
          {Object.entries(byModel).map(([label, forecasts], index) => (
            <div className={`forecast-model model-${index + 1}`} key={label}>
              <strong>{label}</strong>
              <div className="forecast-points">
                {forecasts.slice(0, 4).map((forecast) => (
                  <span className="forecast-point" key={`${forecast.valid_utc}-${forecast.as_of_utc}`}>
                    {new Date(forecast.valid_utc).toLocaleTimeString("en-GB", {
                      timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit",
                    })} <strong>{forecast.temp_c === null ? "—" : Math.round(forecast.temp_c)}°</strong>
                  </span>
                ))}
              </div>
            </div>
          ))}
          </div>
        </div>
      </div>
    </section>
  );
}
