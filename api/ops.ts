import { getOps } from "../lib/queries.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (_request, response) => {
  try { response.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60"); return response.status(200).json(await getOps()); }
  catch (error) { console.error("Operations query failed", error); return response.status(500).json({ error: "Server error" }); }
};
export default handler;
