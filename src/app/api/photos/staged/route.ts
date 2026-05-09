import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { photos } from "@/db/schema";
import { eq } from "drizzle-orm";

// Phase 4 fills photos.bucketPath; for now returns the user's existing sha256 set so the
// client-side dedupe logic continues to work end-to-end.
export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const rows = await db
    .select({ sha256: photos.sha256, id: photos.id })
    .from(photos)
    .where(eq(photos.userId, auth.id));

  return NextResponse.json({ photos: rows });
}
