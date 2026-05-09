import type { Metadata } from "next";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { ClientErrorReporter } from "@/components/ClientErrorReporter";
import "./globals.css";

export const metadata: Metadata = {
  title: "PixiBooks",
  description: "A premium photobook brand.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {/* Wraps the whole tree: catches React render errors, plus installs
            window.error and unhandledrejection listeners so mobile-Safari
            OOM kills, async fetch failures, and image-decode crashes leave
            a trace in `fly logs` via /api/log-client-error. Without this,
            a tab-process kill is invisible server-side. */}
        <ClientErrorReporter>
          <AuthProvider>{children}</AuthProvider>
        </ClientErrorReporter>
      </body>
    </html>
  );
}
