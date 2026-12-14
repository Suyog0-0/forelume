export function sanitizeLogMessage(raw: string): string {
  return raw
    .replace(/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^:\s/@]+:[^@\s/]+@/gi, "$1://[REDACTED]:[REDACTED]@")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]")
    .replace(/([?&](?:api_key|apikey|token|secret|password)=)[^&\s]+/gi, "$1[REDACTED]")
    .slice(0, 300);
}

export function logApiFailure(operation: string, error: unknown, startedAt: number, context: Record<string, unknown> = {}): void {
  const value = error as { code?: unknown; message?: unknown; name?: unknown; cause?: { code?: unknown; message?: unknown } };
  const code = typeof value?.code === "string" ? value.code : typeof value?.cause?.code === "string" ? value.cause.code : null;
  const rawMessage = typeof value?.message === "string" ? value.message : "Unknown error";
  const message = sanitizeLogMessage(rawMessage);
  const phase = code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ECONNRESET" || code?.startsWith("08") || value?.name === "ConnectionError" || /connect(?:ion|ing).*tim(?:e|ed) out/i.test(rawMessage) ? "connection" : "query-or-processing";
  console.error(JSON.stringify({ operation, phase, latency_ms: Date.now() - startedAt, code, message, ...context }));
}
