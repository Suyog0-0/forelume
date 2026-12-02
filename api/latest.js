import { getLatest } from "../lib/queries.js";

export default async function handler(_request, response) {
  try {
    const data = await getLatest("VNKT");
    if (!data) return response.status(404).json({ error: "Station not found" });
    response.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    return response.status(200).json(data);
  } catch (error) {
    console.error(error);
    return response.status(500).json({ error: "Server error" });
  }
}
