import { getJson, USER_AGENT } from "../http.js";

// Hourly forecast for one model and one station, wind speed in knots, GMT times.
export async function fetchForecast(model, station) {
  const url =
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${encodeURIComponent(station.lat)}&longitude=${encodeURIComponent(station.lon)}` +
    "&hourly=temperature_2m,dew_point_2m,wind_speed_10m" +
    `&models=${encodeURIComponent(model.code)}` +
    "&wind_speed_unit=kn&forecast_days=4&timezone=GMT";
  const result = await getJson(url, { "User-Agent": USER_AGENT });
  return { model: model.code, station_icao: station.icao, ...result };
}

// A single-model response uses plain keys; multi-model responses use suffixed keys.
export function series(hourly, name, modelCode) {
  return hourly[`${name}_${modelCode}`] || hourly[name] || null;
}
