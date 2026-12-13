import { getScoreboard } from "../lib/queries.ts";
import { pick } from "../lib/params.ts";
import type { ApiHandler } from "./http";
import { logApiFailure } from "../lib/diagnostics.ts";
const handler: ApiHandler = async (request, response) => {
  const startedAt = Date.now();
  try {
    const variable = pick(request.query.variable, ["temp", "dew", "wind"] as const, "temp");
    response.setHeader("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(await getScoreboard(variable));
  } catch (error) { logApiFailure("scoreboard", error, startedAt); return response.status(500).json({ error: "Database query failed", operation: "scoreboard" }); }
};
export default handler;
