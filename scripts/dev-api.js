import express from "express";
import health from "../api/health.js";
import latest from "../api/latest.js";
import compare from "../api/compare.js";
import scoreboard from "../api/scoreboard.js";
import ops from "../api/ops.js";

const app = express();
app.get("/api/health", health);
app.get("/api/latest", latest);
app.get("/api/compare", compare);
app.get("/api/scoreboard", scoreboard);
app.get("/api/ops", ops);

const port = Number(process.env.API_PORT || 5000);
app.listen(port, () => console.log(`FORELUME API listening at http://localhost:${port}`));
