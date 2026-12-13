export interface StationConfig { icao: string; name: string; lat: number; lon: number; elev_m: number }
export interface ModelConfig { code: string; label: string; metadata_code?: string }

export const stations: readonly StationConfig[] = [
  { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.697, lon: 85.359, elev_m: 1334 },
];
export const models: readonly ModelConfig[] = [
  // Only this pinned model has a matching source metadata endpoint.
  { code: "ecmwf_ifs025", label: "ECMWF IFS", metadata_code: "ecmwf_ifs025" },
  // Seamless aliases may combine inputs; no single model clock is attributed.
  { code: "gfs_seamless", label: "NCEP GFS" },
  { code: "icon_seamless", label: "DWD ICON" },
];
