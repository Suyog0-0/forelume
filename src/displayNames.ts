const MODEL_NAMES: Record<string, { short: string; full: string }> = {
  ecmwf_ifs025: { short: "ECMWF IFS", full: "ECMWF IFS 0.25° Forecast" },
  gfs_seamless: { short: "GFS", full: "Global Forecast System (GFS)" },
  icon_seamless: { short: "ICON", full: "ICON Forecast" },
};

const STATION_NAMES: Record<string, { short: string; full: string }> = {
  VNKT: { short: "Kathmandu (VNKT)", full: "Kathmandu/Tribhuvan International Airport (VNKT)" },
};

export function modelName(code: string, fallback = ""): string {
  const known = MODEL_NAMES[code.toLowerCase()];
  if (known) return known.short;
  return readableName(fallback || code);
}

export function modelFullName(code: string, fallback = ""): string {
  const known = MODEL_NAMES[code.toLowerCase()];
  return known?.full ?? `${readableName(fallback || code)} Forecast`;
}

export function stationName(icao: string, name?: string, full = false): string {
  const known = STATION_NAMES[icao.toUpperCase()];
  if (known) return full ? known.full : known.short;
  const readable = readableName(name || icao);
  return full ? `${readable} (${icao.toUpperCase()})` : `${readable} (${icao.toUpperCase()})`;
}

export function seriesName(key: string, stations: Array<{ icao: string; name: string }>): string {
  if (key === "Selected period") return "Selected period · Observations";
  if (key === "Previous year") return "Previous year · Observations";
  const observed = /^(\w+) observed$/.exec(key);
  if (observed) return `Observations · ${stationName(observed[1], stations.find((item) => item.icao === observed[1])?.name)}`;
  const forecast = /^(\w+) (.+) forecast$/.exec(key);
  if (forecast) {
    const station = stations.find((item) => item.icao === forecast[1]);
    return `${modelName(forecast[2])} forecast · ${stationName(forecast[1], station?.name)}`;
  }
  const station = stations.find((item) => item.icao === key);
  if (station) return `Observations · ${stationName(key, station.name)}`;
  return readableName(key);
}

export function operationName(kind: string): string {
  if (kind.toLowerCase() === "metar") return "Airport observations";
  if (kind.toLowerCase() === "forecast") return "Model forecasts";
  return readableName(kind);
}

export function leadBucketName(bucket: string): string {
  const match = /^(\d{2})-(\d{2})h$/.exec(bucket);
  return match ? `${Number(match[1])}–${Number(match[2])} hours` : readableName(bucket);
}

export function statusName(status: string): string {
  const map: Record<string, string> = { ok: "Completed", failed: "Failed", partial: "Partially completed", running: "In progress", comparable: "Reports aligned", "time-mismatch": "Times not aligned", "stale-source": "Stale report", "missing-source": "Awaiting reports", "source-error": "Source unavailable" };
  return map[status.toLowerCase()] ?? readableName(status);
}

export function flightCategoryName(category: string): string {
  const map: Record<string, string> = {
    VFR: "Visual flight rules (VFR)",
    MVFR: "Marginal visual flight rules (MVFR)",
    IFR: "Instrument flight rules (IFR)",
    LIFR: "Low instrument flight rules (LIFR)",
  };
  return map[category.toUpperCase()] ?? readableName(category);
}

export function readableName(value: string): string {
  const spaced = value.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  return spaced ? spaced.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unknown";
}
