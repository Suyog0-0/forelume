import { getCompare, getWeatherAnalysis } from "../lib/queries.ts";
import { clampInt } from "../lib/params.ts";
import type { ApiHandler } from "./_http.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest, singleQueryString } from "../lib/security.ts";

const VALID_MODES = new Set(["history", "forecast", "locations"] as const);
const VALID_VARIABLES = new Set(["temp", "dew", "wind"] as const);
const MAX_RANGE_MS = 366 * 86_400_000;
const MIN_ARCHIVE_YEAR_MS = Date.UTC(2000, 0, 1);
const MAX_ARCHIVE_YEAR_MS = Date.UTC(2100, 0, 1);

function parseStrictChoice<T extends string>(raw: string | string[] | undefined, allowed: Set<T>, fallback: T): T | null {
  const checked = singleQueryString(raw);
  if (!checked.valid) return null;
  if (checked.value === undefined || checked.value === "") return fallback;
  return allowed.has(checked.value as T) ? (checked.value as T) : null;
}

const handler: ApiHandler = async (request, response) => {
  const isAnalysisMode = Boolean(request.query.mode || request.query.icaos);
  if (await guardApiRequest(request, response, {
    rateLimit: { bucket: isAnalysisMode ? "compare-analysis" : "compare", limit: isAnalysisMode ? 30 : 60, windowMs: 60_000 },
  })) {
    return response;
  }

  const startedAt = Date.now();
  const variable = parseStrictChoice(request.query.variable, VALID_VARIABLES, "temp");
  if (!variable) {
    response.setHeader("Cache-Control", "no-store");
    return response.status(400).json({ error: "Invalid variable parameter" });
  }

  try {
    if (isAnalysisMode) {
      const mode = parseStrictChoice(request.query.mode, VALID_MODES, "history");
      if (!mode) {
        response.setHeader("Cache-Control", "no-store");
        return response.status(400).json({ error: "Invalid analysis mode" });
      }
      const icaosParam = singleQueryString(request.query.icaos);
      const fromParam = singleQueryString(request.query.from);
      const toParam = singleQueryString(request.query.to);
      if (!icaosParam.valid || !fromParam.valid || !toParam.valid) {
        response.setHeader("Cache-Control", "no-store");
        return response.status(400).json({ error: "Invalid query parameters" });
      }

      const rawIcaos = (icaosParam.value ?? "VNKT").split(",").map((code) => code.trim().toUpperCase()).filter(Boolean);
      if (rawIcaos.length === 0 || rawIcaos.length > 5 || rawIcaos.some((code) => !/^[A-Z]{4}$/.test(code))) {
        response.setHeader("Cache-Control", "no-store");
        return response.status(400).json({ error: "Invalid station codes" });
      }
      const icaos = [...new Set(rawIcaos)];

      const from = fromParam.value ?? "";
      const to = toParam.value ?? "";
      const startMs = Date.parse(from);
      const endMs = Date.parse(to);
      if (!from || !to || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs - startMs > MAX_RANGE_MS || startMs < MIN_ARCHIVE_YEAR_MS || endMs > MAX_ARCHIVE_YEAR_MS) {
        response.setHeader("Cache-Control", "no-store");
        return response.status(400).json({ error: "Choose a valid period of up to one year." });
      }

      const lead = clampInt(request.query.lead, 1, 72, 6);
      const data = await getWeatherAnalysis({ mode, variable, icaos, from, to, lead });
      response.setHeader("Cache-Control", "public, max-age=30, s-maxage=120, stale-while-revalidate=600");
      return response.status(200).json(data);
    }

    const lead = clampInt(request.query.lead, 1, 72, 6);
    const hours = clampInt(request.query.hours, 6, 168, 48);
    const data = await getCompare("VNKT", variable, lead, hours);
    if (!data) {
      response.setHeader("Cache-Control", "no-store");
      return response.status(404).json({ error: "Station not found" });
    }
    response.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(data);
  } catch (error) {
    logApiFailure("comparison", error, startedAt, { variable });
    response.setHeader("Cache-Control", "no-store");
    return response.status(500).json({ error: "Comparison data retrieval failed", operation: "comparison" });
  }
};
export default handler;
