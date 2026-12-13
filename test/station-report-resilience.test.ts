import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLiveMetar } from "../lib/station-live.ts";
import { mergeStationReport } from "../src/stationReportMerge.ts";
import { pickNewestObservation, resolveCanonicalHeroReading } from "../src/weatherTruth.ts";
import type { NepalWeatherResponse, StationReportResponse } from "../src/contracts.ts";

function sampleWeather(): NepalWeatherResponse {
  return {
    location: { latitude: 27.6966, longitude: 85.3591 },
    station: { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.6966, lon: 85.3591, elev_m: 1338 },
    source: "Open-Meteo",
    data_type: "model-estimated",
    timezone: "Asia/Kathmandu",
    forecast_retrieved_at: "2026-12-13T08:00:00.000Z",
    forecast: {
      latitude: 27.6966,
      longitude: 85.3591,
      timezone: "Asia/Kathmandu",
      current: { time: "2026-12-13T13:45", temperature_2m: 14 },
      hourly: { time: ["2026-12-13T13:00"], temperature_2m: [12.7] },
      daily: { time: ["2026-12-13"], temperature_2m_max: [16], temperature_2m_min: [6] },
    },
    station_report: {
      station: { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.6966, lon: 85.3591, elev_m: 1338 },
      observation: {
        report_time: "2026-12-13T07:45:00.000Z",
        temp_c: 16,
        dewpoint_c: 9,
        wind_dir_deg: 210,
        wind_variable: false,
        wind_speed_kt: 5,
        visibility_m: 6000,
        visibility_capped: false,
        pressure_hpa: 1016,
        weather_text: "HZ",
        flight_category: "VFR",
        raw_metar: "METAR VNKT 130745Z 21005KT 6000 HZ FEW020 16/09 Q1016",
      },
      history: [
        { report_time: "2026-12-13T07:15:00.000Z", temp_c: 15 },
        { report_time: "2026-12-13T07:45:00.000Z", temp_c: 16 },
      ],
      source: "awc-live",
      age_minutes: 5,
      checked_at: "2026-12-13T07:50:00.000Z",
      attempted_at: "2026-12-13T07:50:00.000Z",
      status: "available",
    },
  };
}

test("normalizeLiveMetar parses standard, COR, and prefixless VNKT reports and rejects malformed input", () => {
  const cor = normalizeLiveMetar({
    icaoId: "VNKT",
    reportTime: "2026-12-13T07:45:00Z",
    rawOb: "METAR COR VNKT 130745Z 21005KT 6000 HZ 16/09 Q1016",
    temp: 16,
    dewp: 9,
    wdir: 210,
    wspd: 5,
    altim: 1016,
  });
  assert.equal(cor?.temp_c, 16);

  const prefixless = normalizeLiveMetar({
    icaoId: "VNKT",
    reportTime: "2026-12-13T07:45:00Z",
    rawOb: "VNKT 130745Z 21005KT 6000 16/09 Q1016",
    temp: "16",
  });
  assert.equal(prefixless?.temp_c, 16);

  const wrongStation = normalizeLiveMetar({
    icaoId: "OPRN",
    reportTime: "2026-12-13T07:45:00Z",
    rawOb: "METAR OPRN 130745Z 00000KT 9999 18/05 Q1018",
  });
  assert.equal(wrongStation, null);
});

test("mergeStationReport retains valid airport observation and 24h history when refresh returns empty or older fallback", () => {
  const initial = sampleWeather();

  const emptyRefresh: StationReportResponse = {
    station: initial.station,
    observation: null,
    age_minutes: null,
    checked_at: null,
    attempted_at: "2026-12-13T08:02:00.000Z",
    status: "missing",
  };
  const afterEmpty = mergeStationReport(initial, emptyRefresh);
  assert.equal(afterEmpty.station_report.observation?.temp_c, 16);
  assert.equal(afterEmpty.station_report.status, "unavailable");
  assert.equal(afterEmpty.station_report.history?.length, 2);

  const olderFallback: StationReportResponse = {
    station: initial.station,
    observation: {
      ...initial.station_report.observation!,
      report_time: "2026-12-13T06:45:00.000Z",
      temp_c: 14,
    },
    history: [{ report_time: "2026-12-13T06:45:00.000Z", temp_c: 14 }],
    source: "db-archive",
    age_minutes: 75,
    checked_at: "2026-12-13T08:03:00.000Z",
    attempted_at: "2026-12-13T08:03:00.000Z",
    status: "available",
  };
  const afterOlder = mergeStationReport(initial, olderFallback);
  assert.equal(afterOlder.station_report.observation?.temp_c, 16);
  assert.equal(afterOlder.station_report.observation?.report_time, "2026-12-13T07:45:00.000Z");

  const newerReport: StationReportResponse = {
    station: initial.station,
    observation: {
      ...initial.station_report.observation!,
      report_time: "2026-12-13T08:15:00.000Z",
      temp_c: 17,
    },
    history: [{ report_time: "2026-12-13T08:15:00.000Z", temp_c: 17 }],
    source: "db-archive",
    age_minutes: 2,
    checked_at: "2026-12-13T08:17:00.000Z",
    attempted_at: "2026-12-13T08:17:00.000Z",
    status: "available",
  };
  const afterRecovery = mergeStationReport(afterEmpty, newerReport);
  assert.equal(afterRecovery.station_report.observation?.temp_c, 17);
  assert.equal(afterRecovery.station_report.status, "available");
  assert.equal(afterRecovery.station_report.history?.length, 2);
});

test("pickNewestObservation prefers strictly newer valid report_time across sources", () => {
  const base = sampleWeather().station_report.observation!;
  const stale = { ...base, report_time: "2026-12-13T06:45:00.000Z", temp_c: 14 };
  const fresh = { ...base, report_time: "2026-12-13T07:45:00.000Z", temp_c: 16 };

  assert.equal(pickNewestObservation(stale, fresh)?.temp_c, 16);
  assert.equal(pickNewestObservation(fresh, stale)?.temp_c, 16);
  assert.equal(pickNewestObservation(null, fresh)?.temp_c, 16);
  assert.equal(pickNewestObservation(stale, null)?.temp_c, 14);
  assert.equal(pickNewestObservation(null, null), null);
});

test("resolveCanonicalHeroReading aligns Hero temperature with canonical airport observation when present and falls back cleanly", () => {
  const obs = sampleWeather().station_report.observation!;
  const nowMs = Date.parse("2026-12-13T08:05:00.000Z");

  const withAirport = resolveCanonicalHeroReading({
    stationObservation: obs,
    forecastCurrentTemp: 12.7,
    nowMs,
  });
  assert.equal(withAirport.sourceKind, "airport");
  assert.equal(withAirport.tempWhole, 16);
  assert.equal(withAirport.modelEstimateWhole, 13);
  assert.equal(withAirport.ageMinutes, 20);
  assert.match(withAirport.sourceBadgeLabel, /Kathmandu Airport · 20 minutes ago/);

  const forecastFallback = resolveCanonicalHeroReading({
    stationObservation: null,
    forecastCurrentTemp: 12.7,
    nowMs,
  });
  assert.equal(forecastFallback.sourceKind, "forecast");
  assert.equal(forecastFallback.tempWhole, 13);
  assert.match(forecastFallback.sourceBadgeLabel, /Open-Meteo estimate/);

  const unavailable = resolveCanonicalHeroReading({
    stationObservation: null,
    forecastCurrentTemp: null,
    nowMs,
  });
  assert.equal(unavailable.sourceKind, "unavailable");
  assert.equal(unavailable.tempWhole, null);
});
