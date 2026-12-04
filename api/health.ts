import { getHealth } from "../lib/queries.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (_request, response) => {
  try { response.setHeader("Cache-Control", "no-store"); return response.status(200).json(await getHealth()); }
  catch (error) { console.error("Health query failed", error); return response.status(500).json({ ok: false, status: "error" }); }
};
export default handler;
