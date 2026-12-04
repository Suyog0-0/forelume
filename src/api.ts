import type { CompareResponse, HealthResponse, LatestResponse, OpsResponse, ScoreboardResponse, Variable } from "./contracts";

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`API error ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) throw new Error("API returned a non-JSON response");
  return response.json() as Promise<T>;
}

export const getLatest = (): Promise<LatestResponse> => get("/api/latest");
export const getCompare = (variable: Variable, lead: number, hours: number): Promise<CompareResponse> =>
  get(`/api/compare?${new URLSearchParams({ variable, lead: String(lead), hours: String(hours) })}`);
export const getScoreboard = (variable: Variable): Promise<ScoreboardResponse> =>
  get(`/api/scoreboard?${new URLSearchParams({ variable })}`);
export const getOps = (): Promise<OpsResponse> => get("/api/ops");
export const getHealth = (): Promise<HealthResponse> => get("/api/health");
