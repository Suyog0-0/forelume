export const USER_AGENT = "forelume-student-project";
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const ALLOWED_UPSTREAM_HOSTS = new Set([
  "aviationweather.gov",
  "api.open-meteo.com",
  "geocoding-api.open-meteo.com",
]);

export function assertTrustedUpstreamUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid upstream URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Upstream URL must use HTTPS");
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_UPSTREAM_HOSTS.has(host) && !host.endsWith(".aviationweather.gov") && !host.endsWith(".open-meteo.com")) {
    throw new Error(`Untrusted upstream host: ${host}`);
  }
  return parsed;
}

export type JsonResult = { ok: true; status: number; payload: unknown } | { ok: false; status: number; error: string };
export interface JsonRequestOptions { timeoutMs?: number; maxAttempts?: number }

export async function getJson(url: string, headers: HeadersInit = {}, options: JsonRequestOptions = {}): Promise<JsonResult> {
  assertTrustedUpstreamUrl(url);
  let lastStatus = 0;
  let lastError = "";
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 20_000;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      lastStatus = response.status;
      if (response.status === 204) return { ok: true, status: 204, payload: [] };
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
        return { ok: false, status: response.status, error: "Upstream response exceeded size limit" };
      }
      if (response.ok) {
        const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
        if (contentType && !contentType.includes("application/json") && !contentType.includes("+json")) {
          lastError = "Upstream response did not have JSON content-type";
          break;
        }
        const text = await response.text();
        if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
          return { ok: false, status: response.status, error: "Upstream response exceeded size limit" };
        }
        try {
          const payload: unknown = JSON.parse(text);
          return { ok: true, status: response.status, payload };
        } catch {
          lastError = "Upstream response was not valid JSON";
          break;
        }
      }
      lastError = (await response.text()).slice(0, 300);
      if (response.status !== 429 && response.status < 500) break;
    } catch (error: unknown) {
      lastError = error instanceof Error ? error.message : "Network request failed";
    }
    if (attempt < maxAttempts) await sleep(attempt * 2_000 + Math.random() * 500);
  }
  return { ok: false, status: lastStatus, error: lastError };
}
