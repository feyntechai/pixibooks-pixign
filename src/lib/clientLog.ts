// Tiny client-side logger. Forwards diagnostic events to /api/log-event
// using `navigator.sendBeacon` so events survive the most violent failure
// modes — tab process kills, page navigations, page unload — which is
// exactly when we most want them. Falls back to keepalive fetch on
// browsers that don't support sendBeacon (rare).
//
// Mirrors to console.log for local dev visibility.

export type ClientLogPayload = {
  category: string;
  message: string;
  ref?: string;
  user?: string;
  extra?: unknown;
};

let cachedSession: string | null = null;
function sessionId(): string {
  if (cachedSession) return cachedSession;
  if (typeof window === "undefined") return "ssr";
  try {
    const k = "pixibooks_log_session";
    const existing = sessionStorage.getItem(k);
    if (existing) {
      cachedSession = existing;
      return existing;
    }
    const fresh = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem(k, fresh);
    cachedSession = fresh;
    return fresh;
  } catch {
    return "anon";
  }
}

function postEvent(payload: ClientLogPayload) {
  if (typeof window === "undefined") return;
  const body = JSON.stringify({
    ...payload,
    ts: new Date().toISOString(),
    extra: payload.extra
      ? { ...(typeof payload.extra === "object" && payload.extra !== null ? payload.extra : { value: payload.extra }), session: sessionId() }
      : { session: sessionId() },
  });
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      const ok = navigator.sendBeacon("/api/log-event", blob);
      if (ok) return;
    }
    void fetch("/api/log-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => { /* best-effort */ });
  } catch {
    /* never throw from a logger */
  }
}

/** Fire-and-forget. */
export function clientLog(category: string, message: string, opts?: Omit<ClientLogPayload, "category" | "message">): void {
  // Mirror to console for in-browser debugging.
  // eslint-disable-next-line no-console
  console.log(`[clog] ${category} ${message}`, opts?.extra ?? "");
  postEvent({
    category,
    message,
    ref: opts?.ref,
    user: opts?.user,
    extra: opts?.extra,
  });
}

/** Convenience for timed work — returns a `done(extra?)` you call when finished. */
export function startTimer(category: string, message: string, opts?: { ref?: string }) {
  const start = Date.now();
  clientLog(`${category}.start`, message, opts);
  return (suffix?: string, extra?: unknown) => {
    const elapsedMs = Date.now() - start;
    clientLog(`${category}.${suffix ?? "done"}`, message, {
      ref: opts?.ref,
      extra: { elapsedMs, ...(typeof extra === "object" && extra !== null ? extra : {}) },
    });
  };
}
