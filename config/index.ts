export interface StationConfig { icao: string; name: string; lat: number; lon: number; elev_m: number }
export interface ModelConfig { code: string; label: string }

export const stations: readonly StationConfig[] = [
  { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.697, lon: 85.359, elev_m: 1334 },
];
export const models: readonly ModelConfig[] = [
  { code: "ecmwf_ifs025", label: "ECMWF IFS" },
  { code: "gfs_seamless", label: "NCEP GFS" },
  { code: "icon_seamless", label: "DWD ICON" },
];
