import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  try {
    const { email, password, name, phone } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "Password must be at least 6 characters" }, { status: 400 });
    }

    const normalizedEmail = String(email).toLowerCase().trim();

    // email_confirm: true skips Supabase's email-verification gate while we have no SMTP configured.
    // The on_auth_user_created trigger creates a public.profiles row automatically.
    const { data, error } = await supabaseAdmin().auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { name: name || null, phone: phone || null },
    });

    if (error || !data?.user) {
      const status = error?.message?.toLowerCase().includes("already") ? 409 : 400;
      return NextResponse.json({ error: error?.message || "Failed to create account" }, { status });
    }

    if (name || phone) {
      await db
        .update(profiles)
        .set({ name: name || null, phone: phone || null, updatedAt: new Date() })
        .where(eq(profiles.id, data.user.id));
    }

    return NextResponse.json({ id: data.user.id, email: normalizedEmail, name: name || null });
  } catch (e) {
    console.error("Signup error:", e);
    return NextResponse.json({ error: "Failed to create account" }, { status: 500 });
  }
}
