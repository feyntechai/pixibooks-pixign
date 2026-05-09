import { NextRequest, NextResponse } from "next/server";
import { readEvents, clearEvents, bufferStats } from "@/lib/eventLog";

export const runtime = "nodejs";

// SECURITY NOTE: this endpoint is intentionally open during the active
// debugging window — the user wants the /logs viewer to load on any device
// without needing to type a secret. The URL is unlinked, but anyone who
// guesses /logs OR /api/logs can read the in-memory event buffer (user
// ids, filenames, error stacks, timings).
//
// Before public launch, restore the original auth check (see git history)
// or gate on `requireAdmin()` to limit access to the owner.

export async function GET(req: NextRequest) {
  const since = req.nextUrl.searchParams.get("since") || undefined;
  const category = req.nextUrl.searchParams.get("category") || undefined;
  const limitRaw = req.nextUrl.searchParams.get("limit");
  const limit = limitRaw ? Math.max(1, Math.min(2000, parseInt(limitRaw, 10) || 0)) : undefined;

  const events = readEvents({ since, category, limit });
  return NextResponse.json({
    events,
    stats: bufferStats(),
    server: { ts: new Date().toISOString() },
  });
}

export async function DELETE(_req: NextRequest) {
  clearEvents();
  return NextResponse.json({ ok: true });
}
