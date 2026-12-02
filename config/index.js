// Airports. Only VNKT is confirmed to report regularly.
export const stations = [
  { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.697, lon: 85.359, elev_m: 1334 },
];

// Verify these IDs with `npm run check` before collecting data: providers can retire models.
export const models = [
  { code: "ecmwf_ifs025", label: "ECMWF IFS" },
  { code: "gfs_seamless", label: "NCEP GFS" },
  { code: "icon_seamless", label: "DWD ICON" },
];
