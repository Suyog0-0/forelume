// GitHub Actions health check for the deployed site: reports status, timing and body for every
// attempt, retries only transient failures, and fails on anything that is not "fresh".
import { pathToFileURL } from "node:url";

export interface CheckOptions {
  siteUrl: string | undefined;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  retryDelaysMs?: number[];
  timeoutMs?: number;
}

const RETRYABLE_HTTP = new Set([429, 502, 503, 504]);
const MAX_RETRY_AFTER_MS = 30_000;

interface Attempt { http: number | null; ms: number; body: string; json: Record<string, unknown> | null; requestId: string | null; error?: string; retryAfterMs?: number }

async function attempt(url: string, fetchFn: typeof fetch, timeoutMs: number): Promise<Attempt> {
  const started = Date.now();
  try {
    const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "Forelume health-check (GitHub Actions)" } });
    const body = await response.text();
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(body);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) json = parsed as Record<string, unknown>;
    } catch { /* reported below as invalid JSON */ }
    const retryAfter = Number(response.headers.get("retry-after"));
    return {
      http: response.status,
      ms: Date.now() - started,
      body,
      json,
      requestId: response.headers.get("x-vercel-id"),
      ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterMs: Math.min(retryAfter * 1000, MAX_RETRY_AFTER_MS) } : {}),
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return { http: null, ms: Date.now() - started, body: "", json: null, requestId: null, error: name === "TimeoutError" ? `no response within ${timeoutMs} ms` : `connection failed (${name})` };
  }
}

/** Returns true only when the API answers 200 with status "fresh". */
export async function runHealthCheck(options: CheckOptions): Promise<boolean> {
  const log = options.log ?? console.log;
  const fetchFn = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const delays = options.retryDelaysMs ?? [5_000, 10_000, 20_000];
  const timeoutMs = options.timeoutMs ?? 25_000;

  const siteUrl = options.siteUrl?.trim();
  if (!siteUrl) {
    log("::error::Missing required repository secret SITE_URL (deployed Forelume base URL, e.g. https://forelume.vercel.app). Add it in Settings -> Secrets and variables -> Actions.");
    return false;
  }
  let base: URL;
  try { base = new URL(siteUrl); } catch {
    log("::error::SITE_URL is not a valid URL.");
    return false;
  }
  if (base.protocol !== "https:") {
    log("::error::SITE_URL must start with https://");
    return false;
  }
  const url = new URL("api/health", `${base.origin}${base.pathname.replace(/\/*$/, "/")}`).href;

  for (let index = 0; ; index += 1) {
    const result = await attempt(url, fetchFn, timeoutMs);
    const status = typeof result.json?.status === "string" ? result.json.status : null;
    log(`Attempt ${index + 1}: ${result.http === null ? result.error : `HTTP ${result.http}`} in ${result.ms} ms${status ? `, status=${status}` : ""}${result.requestId ? `, x-vercel-id=${result.requestId}` : ""}`);
    if (result.body) log(result.json ? JSON.stringify(result.json) : `Non-JSON body: ${result.body.slice(0, 300)}`);

    const sources = result.json?.external_sources;
    if (sources && typeof sources === "object") {
      for (const [name, probe] of Object.entries(sources as Record<string, { status?: string; http_status?: number; error?: string }>)) {
        if (probe?.status !== "available") log(`::warning::External source ${name} unavailable (${probe?.http_status ?? probe?.error ?? "no detail"}).`);
      }
    }

    if (result.http === 200 && status === "fresh") return true;

    // Transient: no response, gateway/throttle codes, or an upstream source blip. Stale data and config errors are not.
    const transient = result.http === null || RETRYABLE_HTTP.has(result.http) || (result.http === 200 && status === "degraded");
    if (transient && index < delays.length) {
      const wait = Math.max(delays[index], result.retryAfterMs ?? 0);
      log(`Transient failure; retrying in ${Math.round(wait / 1000)} s.`);
      await sleep(wait);
      continue;
    }

    if (result.http === null) log(`::error::Health endpoint unreachable after ${index + 1} attempts: ${result.error}.`);
    else if (!result.json) log(`::error::Health endpoint returned HTTP ${result.http} without a JSON body.`);
    else if (status === "stale") log(`::error::Observation data is stale (${String(result.json.obs_age_minutes ?? "unknown")} min old). Check the ingest workflow.`);
    else if (status === "unavailable") log(`::error::Database unavailable (HTTP ${result.http}) after ${index + 1} attempts.`);
    else if (status === "degraded") log(`::error::External weather sources still unavailable after ${index + 1} attempts.`);
    else log(`::error::Health check failed: HTTP ${result.http}, status=${status ?? "missing"}.`);
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runHealthCheck({ siteUrl: process.env.SITE_URL }).then((ok) => { process.exitCode = ok ? 0 : 1; });
}
