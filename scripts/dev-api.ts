import express from "express";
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
app.get("/api/health", health);
app.get("/api/latest", latest);
app.get("/api/compare", compare);
app.get("/api/scoreboard", scoreboard);
app.get("/api/ops", ops);
app.get("/api/report-comparison", reportComparison);
app.get("/api/stations", stations);
app.get("/api/nepal/locations", nepalLocations);
app.get("/api/nepal-weather", nepalWeather);
app.get("/api/station-report", stationReport);
app.get("/api/source-performance", sourcePerformance);

const port = Number(process.env.API_PORT || 5000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("API_PORT must be a valid TCP port");
app.listen(port, "127.0.0.1", () => console.log(`FORELUME API listening at http://127.0.0.1:${port}`));
