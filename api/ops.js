import { getOps } from "../lib/queries.js";

export default async function handler(_request, response) {
  try {
    response.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(await getOps());
  } catch (error) {
    console.error(error);
    return response.status(500).json({ error: "Server error" });
  }
}
