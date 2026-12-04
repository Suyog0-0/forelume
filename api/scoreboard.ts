import { getScoreboard } from "../lib/queries.ts";
import { pick } from "../lib/params.ts";
import type { ApiHandler } from "./http";
const handler: ApiHandler = async (request, response) => {
  try {
    const variable = pick(request.query.variable, ["temp", "dew", "wind"] as const, "temp");
    response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(await getScoreboard(variable));
  } catch (error) { console.error("Scoreboard query failed", error); return response.status(500).json({ error: "Server error" }); }
};
export default handler;
