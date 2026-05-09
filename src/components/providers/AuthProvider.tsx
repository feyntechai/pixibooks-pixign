"use client";

import { ReactNode } from "react";
import { AuthSessionProvider } from "@/lib/auth-client";

export function AuthProvider({ children }: { children: ReactNode }) {
  return <AuthSessionProvider>{children}</AuthSessionProvider>;
}
