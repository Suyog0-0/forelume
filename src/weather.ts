import type { WeatherConditionId } from "./components/icons/WeatherIcon";

export type WeatherTone =
  | "clear"
  | "mainly-clear"
  | "partly-cloudy"
  | "overcast"
  | "fog"
  | "light-drizzle"
  | "drizzle"
  | "light-rain"
  | "moderate-rain"
  | "heavy-rain"
  | "showers"
  | "thunderstorm"
  | "snow"
  | "unavailable";

export interface WeatherVisual {
  label: string;
  icon: WeatherConditionId;
  tone: WeatherTone;
}

const WEATHER_CODES: Record<number, WeatherVisual> = {
  0: { label: "Clear sky", icon: "clear", tone: "clear" },
  1: { label: "Mostly clear", icon: "mainly-clear", tone: "mainly-clear" },
  2: { label: "Partly cloudy", icon: "partly-cloudy", tone: "partly-cloudy" },
  3: { label: "Cloudy", icon: "overcast", tone: "overcast" },
  45: { label: "Fog", icon: "fog", tone: "fog" },
  48: { label: "Freezing fog", icon: "fog", tone: "fog" },
  51: { label: "Light drizzle", icon: "light-drizzle", tone: "light-drizzle" },
  53: { label: "Drizzle", icon: "drizzle", tone: "drizzle" },
  55: { label: "Heavy drizzle", icon: "heavy-drizzle", tone: "drizzle" },
  56: { label: "Freezing drizzle", icon: "drizzle", tone: "drizzle" },
  57: { label: "Heavy freezing drizzle", icon: "heavy-drizzle", tone: "drizzle" },
  61: { label: "Light rain", icon: "light-rain", tone: "light-rain" },
  63: { label: "Rain", icon: "moderate-rain", tone: "moderate-rain" },
  65: { label: "Heavy rain", icon: "heavy-rain", tone: "heavy-rain" },
  66: { label: "Freezing rain", icon: "moderate-rain", tone: "moderate-rain" },
  67: { label: "Heavy freezing rain", icon: "heavy-rain", tone: "heavy-rain" },
  71: { label: "Light snow", icon: "snow", tone: "snow" },
  73: { label: "Snow", icon: "snow", tone: "snow" },
  75: { label: "Heavy snow", icon: "snow", tone: "snow" },
  77: { label: "Snow grains", icon: "snow", tone: "snow" },
  80: { label: "Light rain showers", icon: "light-rain-showers", tone: "showers" },
  81: { label: "Rain showers", icon: "rain-showers", tone: "showers" },
  82: { label: "Heavy rain showers", icon: "heavy-rain-showers", tone: "heavy-rain" },
  85: { label: "Snow showers", icon: "snow", tone: "snow" },
  86: { label: "Heavy snow showers", icon: "snow", tone: "snow" },
  95: { label: "Thunderstorm", icon: "thunderstorm", tone: "thunderstorm" },
  96: { label: "Thunderstorm with hail", icon: "thunderstorm-rain", tone: "thunderstorm" },
  99: { label: "Severe thunderstorm with hail", icon: "thunderstorm-rain", tone: "thunderstorm" },
};

export function weatherCondition(code: unknown): WeatherVisual {
  return typeof code === "number"
    ? WEATHER_CODES[code] ?? { label: "Conditions unavailable", icon: "unavailable", tone: "unavailable" }
    : { label: "Conditions unavailable", icon: "unavailable", tone: "unavailable" };
}

/** Map reported METAR weather strings (used in Detailed Weather) into custom Forelume icons & tones. */
export function weatherConditionFromText(text: string | null | undefined): WeatherVisual {
  if (!text) return { label: "Conditions unavailable", icon: "unavailable", tone: "unavailable" };
  const s = text.toUpperCase();
  if (s.includes("TSRA") || (s.includes("TS") && s.includes("RA"))) return { label: text, icon: "thunderstorm-rain", tone: "thunderstorm" };
  if (s.includes("TS") || s.includes("THUNDER")) return { label: text, icon: "thunderstorm", tone: "thunderstorm" };
  if (s.includes("+SHRA")) return { label: text, icon: "heavy-rain-showers", tone: "heavy-rain" };
  if (s.includes("-SHRA")) return { label: text, icon: "light-rain-showers", tone: "showers" };
  if (s.includes("SHRA") || s.includes("SHOWER")) return { label: text, icon: "rain-showers", tone: "showers" };
  if (s.includes("+RA") || s.includes("HEAVY RAIN")) return { label: text, icon: "heavy-rain", tone: "heavy-rain" };
  if (s.includes("-RA") || s.includes("LIGHT RAIN")) return { label: text, icon: "light-rain", tone: "light-rain" };
  if (s.includes("RA") || s.includes("RAIN")) return { label: text, icon: "moderate-rain", tone: "moderate-rain" };
  if (s.includes("-DZ")) return { label: text, icon: "light-drizzle", tone: "light-drizzle" };
  if (s.includes("+DZ")) return { label: text, icon: "heavy-drizzle", tone: "drizzle" };
  if (s.includes("DZ") || s.includes("DRIZZLE")) return { label: text, icon: "drizzle", tone: "drizzle" };
  if (s.includes("SN") || s.includes("SNOW")) return { label: text, icon: "snow", tone: "snow" };
  if (s.includes("HZ") || s.includes("HAZE")) return { label: text, icon: "haze", tone: "fog" };
  if (s.includes("BR") || s.includes("MIST")) return { label: text, icon: "mist", tone: "fog" };
  if (s.includes("FG") || s.includes("FOG")) return { label: text, icon: "fog", tone: "fog" };
  if (s.includes("WIND") || s.includes("SQ") || s.includes("GUST")) return { label: text, icon: "windy", tone: "partly-cloudy" };
  if (s.includes("CLR") || s.includes("CAVOK") || s.includes("SKC")) return { label: text, icon: "clear", tone: "clear" };
  if (s.includes("FEW")) return { label: text, icon: "mainly-clear", tone: "mainly-clear" };
  if (s.includes("SCT")) return { label: text, icon: "partly-cloudy", tone: "partly-cloudy" };
  if (s.includes("BKN")) return { label: text, icon: "cloudy", tone: "overcast" };
  if (s.includes("OVC")) return { label: text, icon: "overcast", tone: "overcast" };
  return { label: text, icon: "cloudy", tone: "overcast" };
}

export function weatherSummary(input: { code: unknown; temperature: unknown; rainChance: unknown; windSpeed: unknown }): string {
  const { label } = weatherCondition(input.code);
  const rainChance = typeof input.rainChance === "number" ? input.rainChance : null;
  const temp = typeof input.temperature === "number" ? input.temperature : null;
  const wind = typeof input.windSpeed === "number" ? input.windSpeed : null;
  if (rainChance !== null && rainChance >= 70) return "Rain is likely during the forecast period.";
  if (wind !== null && wind >= 35) return `Expect strong winds around ${Math.round(wind)} km/h.`;
  if (label === "Conditions unavailable") return "A current weather summary is not available.";
  if (temp !== null) return `${label}. Around ${Math.round(temp)}°C at this location.`;
  return `${label} conditions are expected.`;
}
