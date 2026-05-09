import { NextRequest, NextResponse } from "next/server";

// Captures unhandled client-side errors (React render errors, window
// `error` events, unhandled promise rejections) so Fly logs include a
// stack trace instead of just ECONNRESET aborts after the tab dies.
//
// Best-effort: this endpoint is non-essential. We never throw, never
// fail loudly — if the request itself is malformed we still return 200
// so the client doesn't queue retries that flood the server.
//
// Intentionally unauthenticated so we capture errors that fire before
// the user signs in — but that means anyone can post here, so we apply
// a tiny per-IP token bucket to keep abuse from spamming `fly logs`.

// In-memory token bucket. Acceptable for a single-region single-machine
// Fly app; if we scale horizontally this becomes per-instance and the
// effective limit grows linearly with machine count, which is fine for
// the threat model (we just don't want one bad actor to fill the log
// volume from one IP).
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_WINDOW = 30;
const buckets = new Map<string, { count: number; resetAt: number }>();

function allow(ip: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(ip);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    // Opportunistic cleanup so the map doesn't grow without bound.
    if (buckets.size > 1000) {
      buckets.forEach((v, k) => { if (v.resetAt < now) buckets.delete(k); });
    }
    return true;
  }
  if (bucket.count >= RATE_MAX_PER_WINDOW) return false;
  bucket.count++;
  return true;
}

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("fly-client-ip") || "unknown";
}

export async function POST(req: NextRequest) {
  if (!allow(clientIp(req))) {
    // Still return 200 so the client (which uses sendBeacon) doesn't retry.
    return NextResponse.json({ ok: true });
  }
  try {
    const body = await req.json().catch(() => null) as
      | { message?: unknown; stack?: unknown; url?: unknown; userAgent?: unknown; source?: unknown; extra?: unknown }
      | null;

    const message = typeof body?.message === "string" ? body.message.slice(0, 1000) : "(no message)";
    const stack = typeof body?.stack === "string" ? body.stack.slice(0, 4000) : "";
    const url = typeof body?.url === "string" ? body.url.slice(0, 500) : "";
    const ua = typeof body?.userAgent === "string" ? body.userAgent.slice(0, 300) : "";
    const source = typeof body?.source === "string" ? body.source.slice(0, 60) : "unknown";
    const extra = body?.extra ? JSON.stringify(body.extra).slice(0, 1500) : "";

    // Single console.error line per event so it's easy to grep in `fly logs`.
    console.error(
      "[client-error]",
      JSON.stringify({ source, message, url, ua, stack, extra }),
    );
  } catch {
    // swallow
  }
  return NextResponse.json({ ok: true });
}
