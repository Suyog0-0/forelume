import { getHealth } from "../lib/queries.js";

export default async function handler(_request, response) {
  try {
    response.setHeader("Cache-Control", "no-store");
    return response.status(200).json(await getHealth());
  } catch (error) {
    console.error(error);
    return response.status(500).json({ ok: false, status: "error" });
  }
}
