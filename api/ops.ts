import { getOps } from "../lib/queries.ts";
import type { ApiHandler } from "./_http.ts";
import { logApiFailure } from "../lib/diagnostics.ts";
import { guardApiRequest } from "../lib/security.ts";

const handler: ApiHandler = async (request, response) => {
  if (await guardApiRequest(request, response, { rateLimit: { bucket: "ops", limit: 60, windowMs: 60_000 } })) {
    return response;
  }
  const startedAt = Date.now();
  try {
    response.setHeader("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(await getOps());
  } catch (error) {
    logApiFailure("operations", error, startedAt);
    response.setHeader("Cache-Control", "no-store");
    return response.status(500).json({ error: "Database query failed", operation: "operations" });
  }
};
export default handler;
