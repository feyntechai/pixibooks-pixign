"use client";

import React from "react";
import { clientLog } from "@/lib/clientLog";

// Tiny POST helper. We use sendBeacon when available because most client
// errors happen right before the page is killed (esp. iOS Safari OOM kills),
// and beacons survive page unload while regular fetches are cancelled.
function postClientError(payload: {
  source: string;
  message: string;
  stack?: string;
  url?: string;
  userAgent?: string;
  extra?: unknown;
}) {
  // Mirror to the diagnostic /logs pipeline as well so tab-killed sessions
  // leave both a per-error record AND a chronologically-correct entry in
  // the rolling event stream.
  clientLog(`error.${payload.source}`, payload.message, {
    extra: { stack: payload.stack?.slice(0, 1500), url: payload.url, ua: payload.userAgent?.slice(0, 200), extra: payload.extra },
  });
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      const ok = navigator.sendBeacon("/api/log-client-error", blob);
      if (ok) return;
    }
    void fetch("/api/log-client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => { /* best-effort */ });
  } catch {
    /* swallow — never let the reporter itself throw */
  }
}

interface State {
  hasError: boolean;
  error: Error | null;
}

interface Props {
  children: React.ReactNode;
  // Optional fallback UI. If absent, render a minimal apology so the user
  // sees something other than a white screen.
  fallback?: React.ReactNode;
}

export class ClientErrorReporter extends React.Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    postClientError({
      source: "react-error-boundary",
      message: error?.message || String(error),
      stack: error?.stack || info?.componentStack || undefined,
      url: typeof window !== "undefined" ? window.location.href : undefined,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
      extra: { componentStack: info?.componentStack?.slice(0, 1500) },
    });
  }

  componentDidMount() {
    if (typeof window === "undefined") return;
    window.addEventListener("error", this.handleWindowError);
    window.addEventListener("unhandledrejection", this.handleRejection);
  }

  componentWillUnmount() {
    if (typeof window === "undefined") return;
    window.removeEventListener("error", this.handleWindowError);
    window.removeEventListener("unhandledrejection", this.handleRejection);
  }

  // Window-level uncaught errors — covers exceptions thrown outside React
  // (event handlers, async callbacks, image loads, etc).
  private handleWindowError = (e: ErrorEvent) => {
    postClientError({
      source: "window-error",
      message: e?.message || "(no message)",
      stack: e?.error?.stack,
      url: typeof window !== "undefined" ? window.location.href : undefined,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
      extra: { filename: e?.filename, lineno: e?.lineno, colno: e?.colno },
    });
  };

  // Unhandled promise rejections — the most common source of mobile
  // mystery-crashes (failed fetch, broken image decode, etc).
  private handleRejection = (e: PromiseRejectionEvent) => {
    const reason = e?.reason;
    const message =
      reason instanceof Error ? reason.message :
      typeof reason === "string" ? reason :
      (() => { try { return JSON.stringify(reason); } catch { return "(unserializable)"; } })();
    postClientError({
      source: "unhandled-rejection",
      message: message?.slice(0, 1000) || "(no message)",
      stack: reason instanceof Error ? reason.stack : undefined,
      url: typeof window !== "undefined" ? window.location.href : undefined,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
    });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6 text-brown font-serif">
          <div className="max-w-md text-center">
            <p className="text-xl mb-2">Something broke.</p>
            <p className="text-sm text-body-color mb-4">
              We&apos;ve logged what happened. Try reloading — if it keeps crashing,
              fewer photos at once usually helps on mobile.
            </p>
            <button
              onClick={() => { if (typeof window !== "undefined") window.location.reload(); }}
              className="bg-brown text-cream px-4 py-2 rounded-full text-sm hover:bg-[#2A1F1F]"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
