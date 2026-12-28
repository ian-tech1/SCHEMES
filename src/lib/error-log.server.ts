// Structured server error logging (names/codes only — never secrets,
// connection strings, or learner data). Ring buffer for health counts.
const MAX = 50;
const ring: { at: string; scope: string; code: string }[] = [];

export function logServerError(scope: string, err: unknown): void {
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code ?? "error")
      : err instanceof Error
        ? err.name
        : "error";
  ring.push({ at: new Date().toISOString(), scope, code });
  if (ring.length > MAX) ring.shift();
  console.error(`[schemes] ${scope} ${code}`);
}

export function recentErrorCount(windowMs = 15 * 60_000): number {
  const cutoff = Date.now() - windowMs;
  return ring.filter((e) => Date.parse(e.at) >= cutoff).length;
}
