import type { IconName } from "./components/ui/Icon";

const WEATHER_CODES: Record<number, { label: string; icon: IconName }> = {
  0: { label: "Clear sky", icon: "sun" }, 1: { label: "Mostly clear", icon: "cloud-sun" }, 2: { label: "Partly cloudy", icon: "cloud-sun" }, 3: { label: "Cloudy", icon: "cloud" },
  45: { label: "Fog", icon: "fog" }, 48: { label: "Freezing fog", icon: "fog" },
  51: { label: "Light drizzle", icon: "cloud-rain" }, 53: { label: "Drizzle", icon: "cloud-rain" }, 55: { label: "Heavy drizzle", icon: "cloud-rain" }, 56: { label: "Freezing drizzle", icon: "cloud-rain" }, 57: { label: "Heavy freezing drizzle", icon: "cloud-rain" },
  61: { label: "Light rain", icon: "cloud-rain" }, 63: { label: "Rain", icon: "cloud-rain" }, 65: { label: "Heavy rain", icon: "cloud-rain" }, 66: { label: "Freezing rain", icon: "cloud-rain" }, 67: { label: "Heavy freezing rain", icon: "cloud-rain" },
  71: { label: "Light snow", icon: "cloud-snow" }, 73: { label: "Snow", icon: "cloud-snow" }, 75: { label: "Heavy snow", icon: "cloud-snow" }, 77: { label: "Snow grains", icon: "cloud-snow" },
  80: { label: "Light rain showers", icon: "cloud-rain" }, 81: { label: "Rain showers", icon: "cloud-rain" }, 82: { label: "Heavy rain showers", icon: "cloud-rain" }, 85: { label: "Snow showers", icon: "cloud-snow" }, 86: { label: "Heavy snow showers", icon: "cloud-snow" },
  95: { label: "Thunderstorm", icon: "cloud-lightning" }, 96: { label: "Thunderstorm with hail", icon: "cloud-lightning" }, 99: { label: "Severe thunderstorm with hail", icon: "cloud-lightning" },
};

export function weatherCondition(code: unknown) {
  return typeof code === "number" ? WEATHER_CODES[code] ?? { label: "Conditions unavailable", icon: "cloud" as const } : { label: "Conditions unavailable", icon: "cloud" as const };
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
