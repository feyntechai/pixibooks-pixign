import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { eq } from "drizzle-orm";

export type CurrentUser = {
  id: string;          // uuid (auth.users.id)
  email: string;
  name: string | null;
  phone: string | null;
  isAdmin: boolean;
};

/**
 * Returns the current authenticated user joined with their public.profiles row,
 * or null if no valid session. Reads the Supabase auth cookie via the SSR client
 * — DO NOT call this from a client component.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;

  const [profile] = await db
    .select({ id: profiles.id, email: profiles.email, name: profiles.name, phone: profiles.phone, isAdmin: profiles.isAdmin })
    .from(profiles)
    .where(eq(profiles.id, user.id))
    .limit(1);

  if (!profile) return null;

  return {
    id: profile.id,
    email: profile.email,
    name: profile.name,
    phone: profile.phone,
    isAdmin: profile.isAdmin,
  };
}

/**
 * Helper for API routes — returns the current user, or a 401 JSON response.
 * Usage:
 *   const auth = await requireUser(); if (auth instanceof NextResponse) return auth;
 *   // auth is CurrentUser here
 */
export async function requireUser(): Promise<CurrentUser | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  return user;
}

/**
 * Same as requireUser but additionally enforces isAdmin. Returns 403 if user is not admin.
 */
export async function requireAdmin(): Promise<CurrentUser | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!user.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return user;
}
