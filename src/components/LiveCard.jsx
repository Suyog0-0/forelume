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
  if (!data) return <div className="card loading-card">Loading latest observation…</div>;
  const observation = data.observation;
  if (!observation) return <div className="card">No airport observation has been collected yet.</div>;

  const stale = data.age_minutes > STALE_AFTER_MINUTES;
  const byModel = {};
  for (const forecast of data.next_hours) (byModel[forecast.label] = byModel[forecast.label] || []).push(forecast);

  return (
    <section className={`card live-card${stale ? " stale" : ""}`} aria-label="Latest airport observation">
      <div className="card-heading">
        <div>
          <p className="eyebrow">Live observation</p>
          <h2>{data.station.name} <span>({data.station.icao})</span></h2>
        </div>
        <span className="badge observed">Official METAR</span>
      </div>

      <div className="weather-reading">
        <p className="big">{observation.temp_c ?? "—"}<span>°C</span></p>
        <p className="small">
          Dew point {observation.dewpoint_c ?? "—"}°C <i>·</i> Wind {windText(observation)} <i>·</i> Visibility {visibilityText(observation)}
          {observation.flight_category ? ` · ${observation.flight_category}` : ""}
          {observation.weather_text ? ` · ${observation.weather_text}` : ""}
        </p>
        <p className={`small freshness${stale ? " warn" : ""}`}>
          Issued {formatNpt(observation.report_time)} Nepal time · {ageText(data.age_minutes)}{stale ? " · stale" : ""}
        </p>
      </div>

      <p className="raw">{observation.raw_metar}</p>
      <div className="forecast-strip">
        <h3>Next six hours</h3>
        {Object.keys(byModel).length === 0 && <p className="small">No forecast snapshot yet.</p>}
        {Object.entries(byModel).map(([label, forecasts]) => (
          <p className="small" key={label}>
            <strong>{label}</strong>
            {forecasts.slice(0, 4).map((forecast) => (
              <span className="forecast-chip" key={`${forecast.valid_utc}-${forecast.as_of_utc}`}>
                {new Date(forecast.valid_utc).toLocaleTimeString("en-GB", {
                  timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit",
                })} {forecast.temp_c === null ? "—" : Math.round(forecast.temp_c)}°
              </span>
            ))}
          </p>
        ))}
      </div>
    </section>
  );
}
