import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

// Used by Fly.io health checks. 200 only when the DB is reachable.
export async function GET() {
  try {
    await db.execute(sql`select 1 as ok`);
    return NextResponse.json({ ok: true, db: "ok" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 503 });
  }
}
