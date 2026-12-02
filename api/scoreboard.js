import { getScoreboard } from "../lib/queries.js";
import { pick } from "../lib/params.js";

export default async function handler(request, response) {
  try {
    const variable = pick(request.query.variable, ["temp", "dew", "wind"], "temp");
    response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return response.status(200).json(await getScoreboard(variable));
  } catch (error) {
    console.error(error);
    return response.status(500).json({ error: "Server error" });
  }
}
