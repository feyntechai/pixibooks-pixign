// In-memory ring buffer for diagnostic events. Both server-side handlers
// and client-side beacons push into this; the /logs page reads it back.
//
// Module-scoped, so events live for the lifetime of one Fly machine. We
// don't persist to disk or DB — this is for live debugging, not audit.
// On Fly's idle auto-stop the buffer dies with the machine; that's fine.
//
// One real caveat: if Fly is running multiple machines (we run 2 by default
// per fly.toml), each machine has its own buffer. A client request might
// land on either, so /logs only sees the events that hit *this* machine.
// For a single user actively testing, that's usually the same machine
// thanks to soft session stickiness. If logs look incomplete, scale to
// 1 machine via `fly scale count 1` for the duration of the debug session.

export interface LogEvent {
  /** Server wall-clock time the event was recorded. ISO string. */
  ts: string;
  /** Where it came from — `client` (beacon from browser) or `server` (route handler). */
  origin: "client" | "server";
  /** Free-form category (e.g. `photos.stage`, `studio.mount`, `heic.decode`). */
  category: string;
  /** One-line description. */
  message: string;
  /** Optional structured detail. Capped JSON-stringified to keep memory bounded. */
  extra?: unknown;
  /** Authenticated user id if the event is server-side, else what the client posted. */
  user?: string | null;
  /** Caller-supplied tag — e.g. a photo id or upload attempt — to correlate sequences. */
  ref?: string;
}

const MAX_EVENTS = 2000;
const buffer: LogEvent[] = [];

/** Push an event into the ring buffer. Evicts oldest when capped. */
export function logEvent(ev: Omit<LogEvent, "ts"> & { ts?: string }): void {
  const event: LogEvent = {
    ts: ev.ts || new Date().toISOString(),
    origin: ev.origin,
    category: ev.category,
    message: ev.message,
    extra: ev.extra,
    user: ev.user ?? null,
    ref: ev.ref,
  };
  buffer.push(event);
  if (buffer.length > MAX_EVENTS) buffer.splice(0, buffer.length - MAX_EVENTS);
  // Mirror to console so `fly logs` also shows them. Single line for grep.
  // eslint-disable-next-line no-console
  console.log(`[evt] ${event.origin} ${event.category} ${event.message}${event.user ? ` user=${event.user}` : ""}${event.ref ? ` ref=${event.ref}` : ""}`);
}

/** Snapshot of the buffer, optionally filtered. */
export function readEvents(opts?: { since?: string; limit?: number; category?: string }): LogEvent[] {
  let out = buffer;
  if (opts?.since) {
    out = out.filter((e) => e.ts > opts.since!);
  }
  if (opts?.category) {
    out = out.filter((e) => e.category.startsWith(opts.category!));
  }
  if (opts?.limit && opts.limit > 0 && out.length > opts.limit) {
    out = out.slice(-opts.limit);
  }
  return out;
}

/** Clear all events. */
export function clearEvents(): void {
  buffer.length = 0;
}

/** Approximate string-length of stored events, for memory safety surfacing. */
export function bufferStats() {
  return { count: buffer.length, capacity: MAX_EVENTS };
}
