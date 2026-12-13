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
  receipt_time?: string | null;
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
  checked_at: string;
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

export type ReportSourceStatus = "current" | "stale" | "missing" | "unavailable";
export type ReportComparisonStatus = "comparable" | "time-mismatch" | "stale-source" | "missing-source" | "source-error";
export interface TemperatureReport {
  source: "DHM Nepal" | "NOAA AWC";
  station: string;
  value_c: number | null;
  report_time: string | null;
  age_minutes: number | null;
  status: ReportSourceStatus;
}
export interface ReportComparisonResponse {
  dhm: TemperatureReport;
  awc: TemperatureReport;
  status: ReportComparisonStatus;
  time_delta_minutes: number | null;
  difference_c: number | null;
  absolute_difference_c: number | null;
  pair_window_minutes: number;
  message: string | null;
  checked_at: string;
}

export interface SourceFreshnessRun {
  run_utc: string;
  available_utc: string;
  first_seen_utc: string | null;
  last_retrieved_utc: string | null;
  expected_interval_seconds: number | null;
}
export interface SourceModelSummary {
  code: string;
  label: string;
  run_utc: string | null;
  available_utc: string | null;
  source_age_minutes: number | null;
  last_retrieved_utc: string | null;
  first_seen_utc: string | null;
  expected_interval_seconds: number | null;
  latest_value_c: number | null;
  latest_valid_utc: string | null;
  observed_update_interval_median_minutes: number | null;
  observed_update_interval_p90_minutes: number | null;
  observed_update_count: number;
  gaps_over_expected: number | null;
  runs: SourceFreshnessRun[];
  metrics: { n: number; expected_n: number; availability_pct: number | null; mae_c: number | null; mbe_c: number | null; rmse_c: number | null; median_absolute_error_c: number | null; correlation: number | null };
  series: Array<{ valid_utc: string; model_run_utc: string; model_available_utc: string | null; retrieved_utc: string; forecast_c: number | null; actual_c: number | null; observation_utc: string | null; difference_c: number | null }>;
}
export interface SourcePerformanceResponse {
  station: { icao: string; name: string };
  period_days: 1 | 7 | 30;
  lead_hours: 6 | 12 | 24 | 48;
  tolerance_minutes: number;
  generated_at: string;
  coverage: { first_observation_utc: string | null; last_observation_utc: string | null; observation_count: number; forecast_first_model_run_utc: string | null; forecast_last_model_run_utc: string | null };
  metar: {
    latest: { report_time: string; temp_c: number | null; receipt_time: string | null; first_seen_utc: string; retrieved_utc: string | null } | null;
    observation_age_minutes: number | null;
    source_age_minutes: number | null;
    archive_delay_minutes: number | null;
    median_archive_delay_minutes: number | null;
    archive_delay_sample_count: number;
    median_reporting_interval_minutes: number | null;
    reporting_interval_sample_count: number;
    last_attempt_utc: string | null;
    last_attempt_status: string | null;
  };
  freshness_advantage_minutes: Record<string, number | null>;
  models: SourceModelSummary[];
  message: string;
}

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

export interface HealthResponse { api: { status: string; latency_ms: number }; database: { status: "connected" | "unavailable"; latency_ms?: number; code?: string | null }; status: "fresh" | "stale" | "degraded" | "unavailable"; obs_age_minutes: number | null; external_sources?: Record<string, { status: "available" | "unavailable"; http_status?: number; latency_ms: number; error?: string }> }
export interface AnalysisStation extends Station { last_observation: string | null; last_forecast: string | null; first_observation: string | null; first_forecast_valid: string | null; last_forecast_valid: string | null }
export interface WeatherAnalysisResponse { mode: "history" | "forecast" | "locations"; variable: Variable; stations: Station[]; series: Array<{ icao: string; name: string; t: string; value?: number | null; series?: string; model_code?: string; model_label?: string; issued_at?: string; lead_hours?: number; forecast?: number | null; actual?: number | null; actual_t?: string | null }>; message: string }

export interface NepalPlace { id: number; name: string; province: string | null; district: string | null; latitude: number; longitude: number; elevation_m: number | null; timezone: string; country: "Nepal" }
export interface NepalWeatherResponse {
  location: { latitude: number; longitude: number };
  station: Pick<Station, "icao" | "name" | "lat" | "lon" | "elev_m">;
  source: string;
  data_type: string;
  timezone: string;
  forecast_retrieved_at: string;
  forecast: {
    latitude: number; longitude: number; elevation?: number; timezone: string;
    current: Record<string, number | string | null>; current_units?: Record<string, string>;
    hourly: Record<string, Array<number | string | null>>; hourly_units?: Record<string, string>;
    daily: Record<string, Array<number | string | null>>; daily_units?: Record<string, string>;
  };
  station_report: { station: Pick<Station, "icao" | "name" | "lat" | "lon" | "elev_m">; observation: Observation | null; history?: Array<{ report_time: string; receipt_time?: string | null; temp_c: number | null }>; source?: "awc-live" | "db-archive"; age_minutes: number | null; checked_at: string | null; attempted_at: string; status: "available" | "missing" | "unavailable"; error?: string };
}
export interface StationReportResponse { station: Pick<Station, "icao" | "name" | "lat" | "lon" | "elev_m">; observation: Observation | null; history?: Array<{ report_time: string; receipt_time?: string | null; temp_c: number | null }>; source?: "awc-live" | "db-archive"; age_minutes: number | null; checked_at: string; attempted_at: string; status: "available" | "missing" }
