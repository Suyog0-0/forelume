import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm } from "../lib/sources/nepal-weather.ts";
import { weatherCondition, weatherConditionFromText, weatherSummary } from "../src/weather.ts";

test("Nepal weather lookup distance returns zero for identical coordinates", () => {
  assert.equal(distanceKm(27.7, 85.3, 27.7, 85.3), 0);
});

test("weather codes become readable summaries without inferring unavailable conditions", () => {
  assert.equal(weatherCondition(61).label, "Light rain");
  assert.equal(weatherCondition(61).icon, "light-rain");
  assert.equal(weatherCondition(51).icon, "light-drizzle");
  assert.equal(weatherCondition(51).tone, "light-drizzle");
  assert.equal(weatherCondition(80).icon, "light-rain-showers");
  assert.equal(weatherCondition(80).tone, "showers");
  assert.equal(weatherCondition(65).icon, "heavy-rain");
  assert.equal(weatherCondition(65).tone, "heavy-rain");
  assert.equal(weatherConditionFromText("HZ").icon, "haze");
  assert.equal(weatherConditionFromText("HZ").tone, "fog");
  assert.equal(weatherSummary({ code: null, temperature: null, rainChance: null, windSpeed: null }), "A current weather summary is not available.");
  assert.equal(weatherSummary({ code: 2, temperature: 24, rainChance: 80, windSpeed: 10 }), "Rain is likely during the forecast period.");
});
