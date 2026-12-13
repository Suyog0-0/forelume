import test from "node:test";
import assert from "node:assert/strict";
import { buildSimpleComparison, classifyReportFreshness, formatRelativeMinutes, parseNptIso } from "../src/simpleComparison.ts";
import type { NepalWeatherResponse } from "../src/contracts.ts";

test("parseNptIso interprets naive Open-Meteo Asia/Kathmandu timestamps as +05:45", () => {
  const ms = parseNptIso("2026-12-13T11:00");
  assert.equal(new Date(ms).toISOString(), "2026-12-13T05:15:00.000Z");
});

test("classifyReportFreshness applies sensible METAR cycle thresholds", () => {
  assert.equal(classifyReportFreshness(15).label, "Recent");
  assert.equal(classifyReportFreshness(60).label, "Getting old");
  assert.equal(classifyReportFreshness(130).label, "Outdated");
  assert.equal(classifyReportFreshness(240).label, "Very outdated");
  assert.equal(classifyReportFreshness(null).label, "Time unavailable");
});

test("formatRelativeMinutes produces clear human-readable labels", () => {
  assert.equal(formatRelativeMinutes(0, "Just reported"), "Just reported");
  assert.equal(formatRelativeMinutes(35), "35 minutes ago");
  assert.equal(formatRelativeMinutes(120), "2 hours ago");
});

test("buildSimpleComparison aligns forecast hours with airport observations without mixing timestamps", () => {
  const nowMs = Date.parse("2026-12-13T05:15:00.000Z"); // 11:00 NPT
  const weather: NepalWeatherResponse = {
    location: { latitude: 27.697, longitude: 85.359 },
    station: { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.697, lon: 85.359, elev_m: 1334 },
    source: "Open-Meteo",
    data_type: "model-estimated current conditions and forecasts",
    timezone: "Asia/Kathmandu",
    forecast_retrieved_at: "2026-12-13T05:12:00.000Z",
    forecast: {
      latitude: 27.697,
      longitude: 85.359,
      timezone: "Asia/Kathmandu",
      current: { time: "2026-12-13T11:00", temperature_2m: 16 },
      hourly: {
        time: ["2026-12-13T08:00", "2026-12-13T09:00", "2026-12-13T10:00", "2026-12-13T11:00", "2026-12-13T12:00"],
        temperature_2m: [11, 13, 15, 16, 17],
      },
      daily: { time: ["2026-12-13"] },
    },
    station_report: {
      station: { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.697, lon: 85.359, elev_m: 1334 },
      observation: {
        report_time: "2026-12-13T05:00:00.000Z", // 10:45 NPT
        temp_c: 15,
        dewpoint_c: 10,
        wind_dir_deg: null,
        wind_variable: true,
        wind_speed_kt: 2,
        visibility_m: 4000,
        visibility_capped: false,
        pressure_hpa: 1018,
        weather_text: "BR",
        flight_category: "MVFR",
        raw_metar: "METAR VNKT 130500Z VRB02KT 4000 BR 15/10 Q1018",
      },
      history: [
        { report_time: "2026-12-13T02:00:00.000Z", temp_c: 10 }, // 07:45 NPT -> aligns 08:00 NPT (11)
        { report_time: "2026-12-13T03:00:00.000Z", temp_c: 12 }, // 08:45 NPT -> aligns 09:00 NPT (13)
        { report_time: "2026-12-13T04:00:00.000Z", temp_c: 14 }, // 09:45 NPT -> aligns 10:00 NPT (15)
        { report_time: "2026-12-13T05:00:00.000Z", temp_c: 15 }, // 10:45 NPT -> aligns 11:00 NPT (16)
      ],
      source: "awc-live",
      age_minutes: 15,
      checked_at: "2026-12-13T05:13:00.000Z",
      attempted_at: "2026-12-13T05:13:00.000Z",
      status: "available",
    },
  };

  const result = buildSimpleComparison(weather, nowMs);
  assert.equal(result.latestObs?.age_minutes, 15);
  assert.equal(result.latestObs?.freshness.label, "Recent");
  assert.equal(result.forecastInfo.model_update_published, false);
  assert.equal(result.currentDiff?.diff_c, 1); // 16 - 15
  assert.equal(result.currentDiff?.time_gap_minutes, 15);
  assert.equal(result.consistency.matched_count, 4);
  assert.equal(result.consistency.mean_abs_diff_c, 1);
  assert.equal(result.consistency.within_2c_pct, null); // requires >= 6 pairs
});
