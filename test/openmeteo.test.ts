import test from "node:test";
// Open-Meteo response series behavior.
import assert from "node:assert/strict";
import { fetchModelMetadata, series } from "../lib/sources/openmeteo.ts";

test("series accepts both plain and model-suffixed Open-Meteo keys", () => {
  assert.deepEqual(series({ temperature_2m: [1, 2] }, "temperature_2m", "gfs_seamless"), [1, 2]);
  assert.deepEqual(series({ temperature_2m_gfs_seamless: [3, 4] }, "temperature_2m", "gfs_seamless"), [3, 4]);
  assert.equal(series({}, "temperature_2m", "gfs_seamless"), null);
});

test("model metadata parses run initialization, availability, and cadence without conflating retrieval time", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = (async (input) => {
    requested = String(input);
    return new Response(JSON.stringify({
      last_run_initialisation_time: 1_800_000_000,
      last_run_availability_time: 1_800_021_600,
      update_interval_seconds: 21_600,
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    const metadata = await fetchModelMetadata({ code: "ecmwf_ifs025", label: "ECMWF IFS", metadata_code: "ecmwf_ifs025" });
    assert.match(requested, /data\/ecmwf_ifs025\/static\/meta\.json$/);
    assert.equal(metadata?.model_run_utc, new Date(1_800_000_000 * 1000).toISOString());
    assert.equal(metadata?.model_available_utc, new Date(1_800_021_600 * 1000).toISOString());
    assert.equal(metadata?.update_interval_seconds, 21_600);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("metadata is not requested when no exact model mapping exists", async () => {
  const originalFetch = globalThis.fetch;
  let requested = false;
  globalThis.fetch = (async () => { requested = true; throw new Error("unexpected request"); }) as typeof fetch;
  try {
    assert.equal(await fetchModelMetadata({ code: "gfs_seamless", label: "NCEP GFS" }), null);
    assert.equal(requested, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
