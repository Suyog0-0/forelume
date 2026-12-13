import type { IconName } from "./components/ui/Icon";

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
  icon: IconName;
  tone: WeatherTone;
}

const WEATHER_CODES: Record<number, WeatherVisual> = {
  0: { label: "Clear sky", icon: "sun", tone: "clear" },
  1: { label: "Mostly clear", icon: "cloud-sun", tone: "mainly-clear" },
  2: { label: "Partly cloudy", icon: "cloud-sun", tone: "partly-cloudy" },
  3: { label: "Cloudy", icon: "cloud", tone: "overcast" },
  45: { label: "Fog", icon: "fog", tone: "fog" },
  48: { label: "Freezing fog", icon: "fog", tone: "fog" },
  51: { label: "Light drizzle", icon: "cloud-drizzle", tone: "light-drizzle" },
  53: { label: "Drizzle", icon: "cloud-drizzle", tone: "drizzle" },
  55: { label: "Heavy drizzle", icon: "cloud-drizzle", tone: "drizzle" },
  56: { label: "Freezing drizzle", icon: "cloud-drizzle", tone: "drizzle" },
  57: { label: "Heavy freezing drizzle", icon: "cloud-drizzle", tone: "drizzle" },
  61: { label: "Light rain", icon: "cloud-rain", tone: "light-rain" },
  63: { label: "Rain", icon: "cloud-rain", tone: "moderate-rain" },
  65: { label: "Heavy rain", icon: "cloud-rain-heavy", tone: "heavy-rain" },
  66: { label: "Freezing rain", icon: "cloud-rain", tone: "moderate-rain" },
  67: { label: "Heavy freezing rain", icon: "cloud-rain-heavy", tone: "heavy-rain" },
  71: { label: "Light snow", icon: "cloud-snow", tone: "snow" },
  73: { label: "Snow", icon: "cloud-snow", tone: "snow" },
  75: { label: "Heavy snow", icon: "cloud-snow", tone: "snow" },
  77: { label: "Snow grains", icon: "cloud-snow", tone: "snow" },
  80: { label: "Light rain showers", icon: "cloud-showers", tone: "showers" },
  81: { label: "Rain showers", icon: "cloud-showers", tone: "showers" },
  82: { label: "Heavy rain showers", icon: "cloud-showers", tone: "heavy-rain" },
  85: { label: "Snow showers", icon: "cloud-snow", tone: "snow" },
  86: { label: "Heavy snow showers", icon: "cloud-snow", tone: "snow" },
  95: { label: "Thunderstorm", icon: "cloud-lightning", tone: "thunderstorm" },
  96: { label: "Thunderstorm with hail", icon: "cloud-lightning", tone: "thunderstorm" },
  99: { label: "Severe thunderstorm with hail", icon: "cloud-lightning", tone: "thunderstorm" },
};

export function weatherCondition(code: unknown): WeatherVisual {
  return typeof code === "number"
    ? WEATHER_CODES[code] ?? { label: "Conditions unavailable", icon: "cloud", tone: "unavailable" }
    : { label: "Conditions unavailable", icon: "cloud", tone: "unavailable" };
}

/** Map reported METAR weather strings (used in Detailed Weather) into the shared condition visual system. */
export function weatherConditionFromText(text: string | null | undefined): WeatherVisual {
  if (!text) return { label: "Conditions unavailable", icon: "cloud", tone: "unavailable" };
  const s = text.toUpperCase();
  if (s.includes("TS") || s.includes("THUNDER")) return { label: text, icon: "cloud-lightning", tone: "thunderstorm" };
  if (s.includes("SHRA") || s.includes("SHOWER")) return { label: text, icon: "cloud-showers", tone: "showers" };
  if (s.includes("+RA") || s.includes("HEAVY RAIN")) return { label: text, icon: "cloud-rain-heavy", tone: "heavy-rain" };
  if (s.includes("-RA") || s.includes("LIGHT RAIN")) return { label: text, icon: "cloud-rain", tone: "light-rain" };
  if (s.includes("RA") || s.includes("RAIN")) return { label: text, icon: "cloud-rain", tone: "moderate-rain" };
  if (s.includes("-DZ")) return { label: text, icon: "cloud-drizzle", tone: "light-drizzle" };
  if (s.includes("DZ") || s.includes("DRIZZLE")) return { label: text, icon: "cloud-drizzle", tone: "drizzle" };
  if (s.includes("SN") || s.includes("SNOW")) return { label: text, icon: "cloud-snow", tone: "snow" };
  if (s.includes("FG") || s.includes("BR") || s.includes("HZ") || s.includes("FOG") || s.includes("MIST") || s.includes("HAZE")) {
    return { label: text, icon: "fog", tone: "fog" };
  }
  if (s.includes("CLR") || s.includes("CAVOK") || s.includes("SKC")) return { label: text, icon: "sun", tone: "clear" };
  if (s.includes("SCT") || s.includes("FEW")) return { label: text, icon: "cloud-sun", tone: "partly-cloudy" };
  if (s.includes("BKN") || s.includes("OVC")) return { label: text, icon: "cloud", tone: "overcast" };
  return { label: text, icon: "cloud", tone: "overcast" };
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
