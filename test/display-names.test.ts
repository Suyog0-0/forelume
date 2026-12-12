import test from "node:test";
import assert from "node:assert/strict";
import { leadBucketName, modelFullName, modelName, operationName, readableName, seriesName, stationName, statusName } from "../src/displayNames.ts";

test("known forecast model identifiers receive consistent display labels", () => {
  assert.equal(modelName("ecmwf_ifs025"), "ECMWF IFS");
  assert.equal(modelFullName("ecmwf_ifs025"), "ECMWF IFS 0.25° Forecast");
  assert.equal(modelName("gfs_seamless"), "GFS");
  assert.equal(modelName("icon_seamless"), "ICON");
});

test("station and series labels include recognizable names and data type", () => {
  assert.equal(stationName("VNKT", "Kathmandu/Tribhuvan Intl", true), "Kathmandu/Tribhuvan International Airport (VNKT)");
  assert.equal(seriesName("VNKT ecmwf_ifs025 forecast", [{ icao: "VNKT", name: "Kathmandu/Tribhuvan Intl" }]), "ECMWF IFS forecast · Kathmandu (VNKT)");
  assert.equal(seriesName("VNKT observed", [{ icao: "VNKT", name: "Kathmandu/Tribhuvan Intl" }]), "Observations · Kathmandu (VNKT)");
});

test("unknown enum-like identifiers remain readable", () => {
  assert.equal(readableName("fetch_failed"), "Fetch Failed");
  assert.equal(operationName("forecast"), "Model forecasts");
  assert.equal(statusName("partial"), "Partially completed");
  assert.equal(leadBucketName("00-06h"), "0–6 hours");
});
