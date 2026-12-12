export function logApiFailure(operation: string, error: unknown, startedAt: number, context: Record<string, unknown> = {}): void {
  const value = error as { code?: unknown; message?: unknown; name?: unknown; cause?: { code?: unknown; message?: unknown } };
  const code = typeof value?.code === "string" ? value.code : typeof value?.cause?.code === "string" ? value.cause.code : null;
  const message = typeof value?.message === "string" ? value.message : "Unknown error";
  const phase = code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ECONNRESET" || code?.startsWith("08") || value?.name === "ConnectionError" || /connect(?:ion|ing).*tim(?:e|ed) out/i.test(message) ? "connection" : "query-or-processing";
  console.error(JSON.stringify({ operation, phase, latency_ms: Date.now() - startedAt, code, message, ...context }));
}
