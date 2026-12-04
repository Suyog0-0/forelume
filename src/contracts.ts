export type Variable = "temp" | "dew" | "wind";

export interface Station {
  station_id: number;
  icao: string;
  name: string;
  lat: number;
  lon: number;
  elev_m: number;
}

export interface Observation {
  report_time: string;
  temp_c: number | null;
  dewpoint_c: number | null;
  wind_dir_deg: number | null;
  wind_variable: boolean;
  wind_speed_kt: number | null;
  visibility_m: number | null;
  visibility_capped: boolean;
  pressure_hpa: number | null;
  weather_text: string | null;
  flight_category: string | null;
  raw_metar: string;
}

export interface ForecastPoint {
  code: string;
  label: string;
  valid_utc: string;
  temp_c: number | null;
  as_of_utc: string;
}

export interface LatestResponse {
  station: Station;
  observation: Observation | null;
  age_minutes: number | null;
  next_hours: ForecastPoint[];
}

export interface SeriesPoint { t: string; value: number | null }
export interface ForecastSeries { code: string; label: string; points: SeriesPoint[] }
export interface CompareResponse {
  variable: Variable;
  lead: number;
  hours: number;
  observed: SeriesPoint[];
  models: ForecastSeries[];
}

export interface ScoreRow {
  model_code: string;
  model_label: string;
  lead_bucket: string;
  n: number;
  mae: number | null;
  bias: number | null;
  mae_persistence: number | null;
}
export interface ScoreboardResponse { variable: Variable; rows: ScoreRow[] }

export interface IngestRun {
  kind: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  rows_parsed: number;
  rows_inserted: number;
  rows_updated: number;
  rows_unchanged: number;
  rows_rejected: number;
}
export interface OpsResponse {
  last_runs: IngestRun[];
  observations_24h: number;
  expected_24h: number;
  obs_age_minutes: number | null;
  forecast_age_minutes: number | null;
  rejects_24h: Array<{ rule: string; n: number }>;
  counts: { observations: number; forecasts: number; scored_pairs: number };
}

export interface HealthResponse { ok: boolean; status: "fresh" | "stale"; obs_age_minutes: number | null }
