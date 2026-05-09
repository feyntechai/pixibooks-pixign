import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function GET() {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const [user] = await db.select().from(profiles).where(eq(profiles.id, auth.id)).limit(1);
    if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

    return NextResponse.json({
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      image: null,
    });
  } catch (e) {
    console.error("Profile fetch error:", e);
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const { name, phone } = await req.json();
    const updateData: { name?: string | null; phone?: string | null; updatedAt: Date } = { updatedAt: new Date() };
    if (name !== undefined) updateData.name = name;
    if (phone !== undefined) updateData.phone = phone;

    const [updated] = await db
      .update(profiles)
      .set(updateData)
      .where(eq(profiles.id, auth.id))
      .returning();

    return NextResponse.json({ id: updated.id, email: updated.email, name: updated.name, phone: updated.phone });
  } catch (e) {
    console.error("Profile update error:", e);
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
