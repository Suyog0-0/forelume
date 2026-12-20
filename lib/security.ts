import net from "node:net";
import type { ApiRequest, ApiResponse } from "../api/_http.ts";
import { logApiFailure } from "./diagnostics.ts";

export interface RateLimitConfig {
  bucket: string;
  limit: number;
  windowMs: number;
}

export interface ApiSecurityOptions {
  methods?: readonly string[];
  rateLimit?: RateLimitConfig;
}

const DEFAULT_METHODS = ["GET", "HEAD", "OPTIONS"] as const;
const MAX_LOCAL_BUCKETS = 5_000;
const localBuckets = new Map<string, { count: number; resetAt: number }>();

function firstHeader(headers: ApiRequest["headers"], name: string): string | undefined {
  if (!headers) return undefined;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === "string") return direct;
  if (Array.isArray(direct)) return direct[0];
  return undefined;
}

function isValidIp(candidate: string | undefined): candidate is string {
  return typeof candidate === "string" && net.isIP(candidate.trim()) !== 0;
}

/**
 * Extract a client IP address without trusting leftmost spoofable X-Forwarded-For values.
 * On Vercel, `x-vercel-forwarded-for` is edge-authored; otherwise fall back to `x-real-ip`,
 * the rightmost hop in `x-forwarded-for`, or the socket remoteAddress.
 */
export function getClientIp(request: ApiRequest): string {
  const vercelForwarded = firstHeader(request.headers, "x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = vercelForwarded.split(",")[0]?.trim();
    if (isValidIp(first)) return first;
  }

  const realIp = firstHeader(request.headers, "x-real-ip")?.trim();
  if (isValidIp(realIp)) return realIp;

  const forwarded = firstHeader(request.headers, "x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    const rightmost = parts.at(-1);
    if (isValidIp(rightmost)) return rightmost;
  }

  const socketIp = request.socket?.remoteAddress?.trim();
  if (isValidIp(socketIp)) return socketIp;
  return "unknown";
}

/** One IPv6 customer controls at least a /64, so the limit applies to the /64 rather than to each address in it. */
export function rateLimitSubject(ip: string): string {
  if (!net.isIPv6(ip)) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.split("%")[0].split("::").map((part) => part.split(":").filter(Boolean));
  // A dotted IPv4 tail fills two of the eight groups.
  const tailGroups = (tail ?? []).flatMap((group) => (group.includes(".") ? ["0", "0"] : [group]));
  const zeros = Array<string>(tail ? 8 - head.length - tailGroups.length : 0).fill("0");
  const prefix = [...head, ...zeros, ...tailGroups].slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

function configuredAllowedOrigins(request: ApiRequest): Set<string> {
  const allowed = new Set<string>();
  const raw = process.env.ALLOWED_ORIGINS ?? "";
  for (const item of raw.split(",")) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))) {
        allowed.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries.
    }
  }

  const host = firstHeader(request.headers, "host")?.trim();
  if (host && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host)) {
    const protoHeader = firstHeader(request.headers, "x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const isLocalHost = host.startsWith("localhost:") || host.startsWith("127.0.0.1:") || host === "localhost" || host === "127.0.0.1";
    const proto = protoHeader === "http" && isLocalHost ? "http" : "https";
    allowed.add(`${proto}://${host}`);
  }
  return allowed;
}

export function isAllowedOrigin(origin: string, request: ApiRequest): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (configuredAllowedOrigins(request).has(parsed.origin)) return true;
  if (process.env.NODE_ENV !== "production" && parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
    return true;
  }
  return false;
}

export function setBaselineApiHeaders(response: ApiResponse): void {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  response.setHeader("Vary", "Origin");
}

function pruneLocalBuckets(now: number): void {
  if (localBuckets.size < MAX_LOCAL_BUCKETS) return;
  for (const [key, entry] of localBuckets) {
    if (entry.resetAt <= now) localBuckets.delete(key);
  }
  while (localBuckets.size >= MAX_LOCAL_BUCKETS) {
    const oldest = localBuckets.keys().next().value;
    if (oldest === undefined) break;
    localBuckets.delete(oldest);
  }
}

async function checkDistributedRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; remaining: number; resetMs: number } | null> {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!restUrl || !restToken) return null;

  let baseUrl: URL;
  try {
    baseUrl = new URL(restUrl);
  } catch {
    return null;
  }
  if (baseUrl.protocol !== "https:") return null;

  try {
    const endpoint = `${baseUrl.toString().replace(/\/$/, "")}/pipeline`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${restToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PTTL", key],
      ]),
      signal: AbortSignal.timeout(1_200),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as Array<{ result?: unknown }>;
    const count = typeof payload?.[0]?.result === "number" ? payload[0].result : null;
    let ttlMs = typeof payload?.[1]?.result === "number" ? payload[1].result : -1;
    if (count === null) return null;
    if (ttlMs < 0) {
      await fetch(`${restUrl.replace(/\/$/, "")}/pexpire/${encodeURIComponent(key)}/${windowMs}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${restToken}` },
        signal: AbortSignal.timeout(800),
      }).catch(() => undefined);
      ttlMs = windowMs;
    }
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetMs: Math.max(1_000, ttlMs),
    };
  } catch (error) {
    logApiFailure("rate-limit-store", error, Date.now());
    return null;
  }
}

function checkLocalRateLimit(key: string, limit: number, windowMs: number): { allowed: boolean; remaining: number; resetMs: number } {
  const now = Date.now();
  const existing = localBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    pruneLocalBuckets(now);
    localBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), resetMs: windowMs };
  }
  existing.count += 1;
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(0, limit - existing.count),
    resetMs: Math.max(1_000, existing.resetAt - now),
  };
}

export function clearRateLimitBuckets(): void {
  localBuckets.clear();
}

/**
 * Enforces baseline security headers, strict CORS, HTTP method allowlisting, and rate limiting.
 * Returns `true` when the request was already terminated (preflight, 405, or 429).
 */
export async function guardApiRequest(request: ApiRequest, response: ApiResponse, options: ApiSecurityOptions = {}): Promise<boolean> {
  setBaselineApiHeaders(response);

  const origin = firstHeader(request.headers, "origin")?.trim();
  const allowedMethods = options.methods ?? DEFAULT_METHODS;
  if (origin && isAllowedOrigin(origin, request)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Methods", allowedMethods.join(", "));
    response.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");
    response.setHeader("Access-Control-Max-Age", "600");
  }

  const method = (request.method ?? "GET").toUpperCase();
  if (method === "OPTIONS") {
    response.setHeader("Allow", allowedMethods.join(", "));
    response.setHeader("Cache-Control", "no-store");
    if (typeof response.end === "function") {
      response.status(204).end?.();
    } else {
      response.status(204).json({});
    }
    return true;
  }

  if (!allowedMethods.includes(method)) {
    response.setHeader("Allow", allowedMethods.join(", "));
    response.setHeader("Cache-Control", "no-store");
    response.status(405).json({ error: "Method not allowed" });
    return true;
  }

  if (options.rateLimit) {
    const { bucket, limit, windowMs } = options.rateLimit;
    const key = `rl:${bucket}:${rateLimitSubject(getClientIp(request))}`;
    const result = (await checkDistributedRateLimit(key, limit, windowMs)) ?? checkLocalRateLimit(key, limit, windowMs);
    response.setHeader("X-RateLimit-Limit", String(limit));
    response.setHeader("X-RateLimit-Remaining", String(result.remaining));
    if (!result.allowed) {
      response.setHeader("Retry-After", String(Math.ceil(result.resetMs / 1_000)));
      response.setHeader("Cache-Control", "no-store");
      response.status(429).json({ error: "Too many requests. Please try again shortly." });
      return true;
    }
  }

  return false;
}

export function singleQueryString(value: string | string[] | undefined): { valid: boolean; value: string | undefined } {
  if (value === undefined) return { valid: true, value: undefined };
  if (Array.isArray(value)) return { valid: false, value: undefined };
  return { valid: true, value };
}

export function isTruthyQueryFlag(value: string | string[] | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === "0" || normalized === "false" || normalized === "no") return false;
  if (normalized === "1" || normalized === "true") return true;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) && numeric > 0;
}
