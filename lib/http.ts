export const USER_AGENT = "forelume-student-project";
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export type JsonResult = { ok: true; status: number; payload: unknown } | { ok: false; status: number; error: string };
export interface JsonRequestOptions { timeoutMs?: number; maxAttempts?: number }

export async function getJson(url: string, headers: HeadersInit = {}, options: JsonRequestOptions = {}): Promise<JsonResult> {
  let lastStatus = 0;
  let lastError = "";
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 20_000;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      lastStatus = response.status;
      if (response.status === 204) return { ok: true, status: 204, payload: [] };
      if (response.ok) {
        try {
          const payload: unknown = await response.json();
          return { ok: true, status: response.status, payload };
        }
        catch { lastError = "Upstream response was not valid JSON"; break; }
      }
      lastError = (await response.text()).slice(0, 300);
      if (response.status !== 429 && response.status < 500) break;
    } catch (error: unknown) { lastError = error instanceof Error ? error.message : "Network request failed"; }
    if (attempt < maxAttempts) await sleep(attempt * 2_000 + Math.random() * 500);
  }
  return { ok: false, status: lastStatus, error: lastError };
}
