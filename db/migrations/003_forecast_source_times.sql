-- Preserve Open-Meteo's source run clocks separately from Forelume's retrieval time.
-- Existing forecast rows remain valid but have unknown model-run metadata.
ALTER TABLE forecast
  ADD COLUMN IF NOT EXISTS model_run_utc timestamptz,
  ADD COLUMN IF NOT EXISTS model_available_utc timestamptz,
  ADD COLUMN IF NOT EXISTS update_interval_seconds int
    CHECK (update_interval_seconds IS NULL OR update_interval_seconds > 0);

CREATE INDEX IF NOT EXISTS forecast_source_run_idx
  ON forecast (station_id, model_id, model_run_utc, valid_utc)
  WHERE model_run_utc IS NOT NULL;
