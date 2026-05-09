import { NextRequest, NextResponse } from "next/server";
import { logEvent } from "@/lib/eventLog";

// Generic client-side event ingest. Used by `src/lib/clientLog.ts` to
// stream diagnostic events into the server-side ring buffer, which the
// hidden `/logs` page reads back. Always returns 200 so client beacons
// (sendBeacon) don't queue retries that flood the server.
//
// Intentionally unauthenticated so we capture events that fire before
// the user signs in — but rate-limited per-IP to keep abuse from filling
// the buffer with garbage. The /logs reader is the gate that requires a
// secret; ingest just records what comes in.

export const runtime = "nodejs";

const RATE_WINDOW_MS = 5_000;
const RATE_MAX_PER_WINDOW = 200; // generous: up to 40 events/sec/IP
const buckets = new Map<string, { count: number; resetAt: number }>();

function allow(ip: string): boolean {
  const now = Date.now();
  const b = buckets.get(ip);
  if (!b || b.resetAt < now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    if (buckets.size > 5000) {
      buckets.forEach((v, k) => { if (v.resetAt < now) buckets.delete(k); });
    }
    return true;
  }
  if (b.count >= RATE_MAX_PER_WINDOW) return false;
  b.count++;
  return true;
}

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("fly-client-ip") || "unknown";
}

interface IncomingEvent {
  category?: unknown;
  message?: unknown;
  extra?: unknown;
  ref?: unknown;
  user?: unknown;
  ts?: unknown;
}

function coerce(ev: IncomingEvent) {
  const category = typeof ev.category === "string" ? ev.category.slice(0, 60) : "client.unknown";
  const message = typeof ev.message === "string" ? ev.message.slice(0, 500) : "";
  const ref = typeof ev.ref === "string" ? ev.ref.slice(0, 80) : undefined;
  const user = typeof ev.user === "string" ? ev.user.slice(0, 80) : null;
  const ts = typeof ev.ts === "string" ? ev.ts.slice(0, 40) : undefined;
  // Cap extra payload by stringifying with a hard limit.
  let extra: unknown = undefined;
  if (ev.extra !== undefined && ev.extra !== null) {
    try {
      const s = JSON.stringify(ev.extra);
      extra = s.length > 4000 ? s.slice(0, 4000) + "…(truncated)" : ev.extra;
    } catch {
      extra = "(unserializable)";
    }
  }
  return { category, message, ref, user, ts, extra };
}

export async function POST(req: NextRequest) {
  if (!allow(clientIp(req))) return NextResponse.json({ ok: true });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: true });
  }
  // Accept either a single event or an array (so a client can flush a buffer).
  const items: IncomingEvent[] = Array.isArray(body) ? body : [body as IncomingEvent];
  for (const raw of items.slice(0, 50)) {
    const c = coerce(raw);
    logEvent({
      origin: "client",
      category: c.category,
      message: c.message,
      ref: c.ref,
      user: c.user,
      extra: c.extra,
      ts: c.ts,
    });
  }
  return NextResponse.json({ ok: true });
}
