import { getOps } from "../lib/queries.ts";
import type { ApiHandler } from "./http";
import { logApiFailure } from "../lib/diagnostics.ts";
const handler: ApiHandler = async (_request, response) => {
  const startedAt = Date.now();
  try { response.setHeader("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60"); return response.status(200).json(await getOps()); }
  catch (error) { logApiFailure("operations", error, startedAt); return response.status(500).json({ error: "Database query failed", operation: "operations" }); }
};
export default handler;
