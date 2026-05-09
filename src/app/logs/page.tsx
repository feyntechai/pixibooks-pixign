"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// Hidden diagnostic viewer. Not linked from anywhere — access by typing
// /logs into the URL bar. SECURITY: open to anyone who guesses the URL
// during the active debug window (per user request). Tighten before
// public launch — see comment in src/app/api/logs/route.ts.
//
// Polls /api/logs every 1.5s and renders the rolling event stream.
// Filter by category, auto-scroll to follow new events.

interface LogEvent {
  ts: string;
  origin: "client" | "server";
  category: string;
  message: string;
  extra?: unknown;
  user?: string | null;
  ref?: string;
}

const POLL_MS = 1500;

function colorFor(category: string): string {
  if (category.startsWith("error") || category.endsWith(".error") || category.endsWith(".fail")) return "#dc2626";
  if (category.startsWith("photos.") || category.startsWith("heic.")) return "#0369a1";
  if (category.startsWith("studio.") || category.startsWith("onboard.")) return "#7c2d12";
  if (category.startsWith("books.")) return "#9d174d";
  if (category.startsWith("upload.")) return "#1d4ed8";
  if (category.startsWith("save.")) return "#9a3412";
  return "#374151";
}

export default function LogsPage() {
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const lastTsRef = useRef<string>("");
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // Poll loop.
  useEffect(() => {
    if (paused) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const u = new URL("/api/logs", window.location.origin);
        if (lastTsRef.current) u.searchParams.set("since", lastTsRef.current);
        u.searchParams.set("limit", "500");
        const res = await fetch(u.toString());
        if (!res.ok) {
          setError(`HTTP ${res.status}`);
          return;
        }
        setError(null);
        const json = await res.json();
        const incoming: LogEvent[] = json.events || [];
        if (incoming.length > 0 && !cancelled) {
          lastTsRef.current = incoming[incoming.length - 1].ts;
          setEvents((prev) => {
            const merged = [...prev, ...incoming];
            return merged.length > 2000 ? merged.slice(-2000) : merged;
          });
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "fetch failed");
      }
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [paused]);

  // Auto-scroll to bottom on new events if enabled.
  useEffect(() => {
    if (!autoScroll) return;
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [events, autoScroll]);

  const filtered = useMemo(() => {
    if (!filter.trim()) return events;
    const q = filter.toLowerCase();
    return events.filter(
      (e) =>
        e.category.toLowerCase().includes(q) ||
        e.message.toLowerCase().includes(q) ||
        (e.ref || "").toLowerCase().includes(q),
    );
  }, [events, filter]);

  const clearLocal = () => {
    setEvents([]);
    lastTsRef.current = "";
  };

  const clearServer = async () => {
    if (!confirm("Clear all events on the server? This is global across all viewers.")) return;
    try {
      await fetch(`/api/logs`, { method: "DELETE" });
      clearLocal();
    } catch {
      /* noop */
    }
  };

  return (
    <div
      style={{
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        background: "#0b0d10",
        color: "#e5e7eb",
        height: "100dvh",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          padding: "6px 12px",
          background: "#7f1d1d",
          color: "#fee2e2",
          fontSize: 11,
          textAlign: "center",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        ⚠ Open access — anyone with this URL can read activity logs. Tighten before public launch.
      </div>
      <div
        style={{
          padding: "8px 12px",
          borderBottom: "1px solid #1f2937",
          background: "#111827",
          display: "flex",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
          fontSize: 12,
        }}
      >
        <strong style={{ color: "#f3f4f6" }}>logs</strong>
        <span style={{ color: error ? "#f87171" : "#9ca3af" }}>
          {error ? `! ${error}` : `${filtered.length} of ${events.length}`}
        </span>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="filter (category, message, ref)"
          style={{
            flex: 1,
            minWidth: 200,
            background: "#1f2937",
            color: "#e5e7eb",
            border: "1px solid #374151",
            borderRadius: 4,
            padding: "4px 8px",
            fontFamily: "inherit",
            fontSize: 12,
          }}
        />
        <button
          onClick={() => setPaused((p) => !p)}
          style={{ background: paused ? "#dc2626" : "#374151", color: "white", border: 0, borderRadius: 4, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}
        >
          {paused ? "resume" : "pause"}
        </button>
        <label style={{ fontSize: 12, color: "#9ca3af", display: "flex", alignItems: "center", gap: 4 }}>
          <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} />
          follow
        </label>
        <button
          onClick={clearLocal}
          style={{ background: "#374151", color: "white", border: 0, borderRadius: 4, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}
          title="Clear what this viewer is showing (server keeps history)"
        >
          clear view
        </button>
        <button
          onClick={clearServer}
          style={{ background: "#7f1d1d", color: "white", border: 0, borderRadius: 4, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}
          title="Clear the server's ring buffer for everyone"
        >
          clear server
        </button>
      </div>
      <div ref={scrollerRef} style={{ flex: 1, overflowY: "auto", padding: "8px 12px", fontSize: 12, lineHeight: 1.45 }}>
        {filtered.length === 0 ? (
          <div style={{ color: "#6b7280", padding: 24 }}>No events. Trigger an action and wait ~1.5s.</div>
        ) : (
          filtered.map((e, i) => (
            <div key={`${e.ts}-${i}`} style={{ display: "flex", gap: 8, paddingBottom: 2, alignItems: "baseline" }}>
              <span style={{ color: "#6b7280", whiteSpace: "nowrap" }}>{e.ts.slice(11, 23)}</span>
              <span style={{ color: e.origin === "server" ? "#34d399" : "#fbbf24", fontWeight: 600, minWidth: 56 }}>
                {e.origin}
              </span>
              <span style={{ color: colorFor(e.category), fontWeight: 600, minWidth: 160 }}>{e.category}</span>
              <span style={{ flex: 1, wordBreak: "break-word" }}>
                {e.message}
                {e.ref ? <span style={{ color: "#9ca3af" }}> [{e.ref}]</span> : null}
                {e.user ? <span style={{ color: "#9ca3af" }}> u={e.user.slice(0, 8)}</span> : null}
                {e.extra !== undefined && e.extra !== null ? (
                  <span style={{ color: "#9ca3af" }}>
                    {" "}
                    {typeof e.extra === "string" ? e.extra : JSON.stringify(e.extra)}
                  </span>
                ) : null}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
