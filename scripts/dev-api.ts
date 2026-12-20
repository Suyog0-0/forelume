import express from "express";
import type { ApiHandler, ApiRequest, ApiResponse } from "../api/_http.ts";
import health from "../api/health.ts";
import latest from "../api/latest.ts";
import compare from "../api/compare.ts";
import scoreboard from "../api/scoreboard.ts";
import ops from "../api/ops.ts";
import reportComparison from "../api/report-comparison.ts";
import stations from "../api/stations.ts";
import nepalLocations from "../api/nepal-locations.ts";
import nepalWeather from "../api/nepal-weather.ts";
import stationReport from "../api/station-report.ts";
import sourcePerformance from "../api/source-performance.ts";

const app = express();
app.disable("x-powered-by");

const adapt = (handler: ApiHandler): express.RequestHandler => async (req, res) => {
  await handler(req as unknown as ApiRequest, res as unknown as ApiResponse);
};

app.all("/api/health", adapt(health));
app.all("/api/latest", adapt(latest));
app.all("/api/compare", adapt(compare));
app.all("/api/scoreboard", adapt(scoreboard));
app.all("/api/ops", adapt(ops));
app.all("/api/report-comparison", adapt(reportComparison));
app.all("/api/stations", adapt(stations));
app.all("/api/nepal/locations", adapt(nepalLocations));
app.all("/api/nepal-locations", adapt(nepalLocations));
app.all("/api/nepal-weather", adapt(nepalWeather));
app.all("/api/station-report", adapt(stationReport));
app.all("/api/source-performance", adapt(sourcePerformance));

const port = Number(process.env.API_PORT || 5000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("API_PORT must be a valid TCP port");
app.listen(port, "127.0.0.1", () => console.log(`FORELUME API listening at http://127.0.0.1:${port}`));
