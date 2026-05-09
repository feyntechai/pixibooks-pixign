"use client";

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import type { Session as SupabaseSession, User as SupabaseUser } from "@supabase/supabase-js";

export type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  image: string | null;
};

export type Session = { user: SessionUser; expires: string };

type Status = "loading" | "authenticated" | "unauthenticated";

type Ctx = {
  data: Session | null;
  status: Status;
  refresh: () => Promise<void>;
  update: (patch: Partial<Pick<SessionUser, "name" | "phone">>) => Promise<void>;
};

const SessionContext = createContext<Ctx | null>(null);

function userFromSupabase(sUser: SupabaseUser, profile: Partial<SessionUser> | null, expiresAt?: number): Session {
  const meta = (sUser.user_metadata ?? {}) as Record<string, unknown>;
  return {
    user: {
      id: sUser.id,
      email: sUser.email ?? profile?.email ?? "",
      name: profile?.name ?? (typeof meta.name === "string" ? (meta.name as string) : null),
      phone: profile?.phone ?? (typeof meta.phone === "string" ? (meta.phone as string) : null),
      image: profile?.image ?? (typeof meta.avatar_url === "string" ? (meta.avatar_url as string) : null),
    },
    expires: expiresAt ? new Date(expiresAt * 1000).toISOString() : new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  };
}

async function fetchProfile(): Promise<Partial<SessionUser> | null> {
  try {
    const res = await fetch("/api/user/profile", { cache: "no-store" });
    if (!res.ok) return null;
    const j = await res.json();
    return { name: j.name ?? null, phone: j.phone ?? null, email: j.email, image: j.image ?? null };
  } catch {
    return null;
  }
}

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const [supabase] = useState(() => createSupabaseBrowserClient());
  const [data, setData] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>("loading");

  const apply = async (sSession: SupabaseSession | null) => {
    if (!sSession?.user) {
      setData(null);
      setStatus("unauthenticated");
      return;
    }
    const profile = await fetchProfile();
    setData(userFromSupabase(sSession.user, profile, sSession.expires_at ?? undefined));
    setStatus("authenticated");
  };

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data: { session } }) => { if (mounted) apply(session); });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) apply(session);
    });
    return () => { mounted = false; sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const refresh = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    await apply(session);
  };

  const update = async (patch: Partial<Pick<SessionUser, "name" | "phone">>) => {
    if (!data) return;
    setData({ ...data, user: { ...data.user, ...patch } });
  };

  return createElement(SessionContext.Provider, { value: { data, status, refresh, update } }, children);
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    return { data: null, status: "loading" as Status, update: async () => {} };
  }
  return { data: ctx.data, status: ctx.status, update: ctx.update };
}

export type SignInOptions = { redirect?: boolean; callbackUrl?: string; email?: string; password?: string };
export type SignInResult = { ok: boolean; error?: string };

export async function signIn(provider: "credentials" | "google", options: SignInOptions = {}): Promise<SignInResult | undefined> {
  const supabase = createSupabaseBrowserClient();

  if (provider === "credentials") {
    const { error } = await supabase.auth.signInWithPassword({
      email: options.email ?? "",
      password: options.password ?? "",
    });
    if (error) return { ok: false, error: error.message };
    if (options.redirect !== false && options.callbackUrl) {
      window.location.assign(options.callbackUrl);
    }
    return { ok: true };
  }

  if (provider === "google") {
    const callback = options.callbackUrl ?? window.location.href;
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(callback)}`;
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }
}

export async function signOut(options: { callbackUrl?: string } = {}): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  await supabase.auth.signOut();
  if (options.callbackUrl) window.location.assign(options.callbackUrl);
  else window.location.reload();
}
