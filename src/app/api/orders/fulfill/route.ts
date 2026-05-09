import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";

// Phase 5: cron-driven fulfillment worker. Internal-only — guarded by APP_SECRET later.
// Until then, gate on admin so the route doesn't expose an unauthenticated 501
// surface that could be probed once the implementation lands.
export async function POST() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ error: "Fulfillment worker not yet implemented (Phase 5)" }, { status: 501 });
}
