import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";

// Phase 9: create Razorpay order. For now, payments are deferred.
export async function POST() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ error: "Razorpay deferred to Phase 9" }, { status: 501 });
}
