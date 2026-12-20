import { getScoreboard } from "../lib/queries.ts";
import type { ApiHandler } from "./_http.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest, singleQueryString } from "../lib/security.ts";

const VALID_VARIABLES = new Set(["temp", "dew", "wind"] as const);

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "scoreboard", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  const varParam = singleQueryString(request.query.variable);
  const candidate = varParam.value === undefined || varParam.value === "" ? "temp" : varParam.value;
  if (!varParam.valid || !VALID_VARIABLES.has(candidate as "temp" | "dew" | "wind")) {
    response.setHeader("Cache-Control", "no-store");
    return response.status(400).json({ error: "Invalid variable parameter" });
  }
  try {
    response.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(await getScoreboard(candidate as "temp" | "dew" | "wind"));
  } catch (error) {
    logApiFailure("scoreboard", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(500).json({ error: "Database query failed", operation: "scoreboard" });
  }
};
export default handler;
