export type PhotoUploadStatus = "pending" | "uploading" | "done" | "failed";
export type PhotoFailureKind = "network" | "auth" | null;

export interface QueuedPhoto {
  photoId: string;
  /** The original file we're uploading. Cleared (set to null) once the
   *  item reaches `done` so the underlying Blob can be GC'd. With 60+
   *  ~1.5 MB photos this otherwise keeps ~90 MB of Blob bytes alive in
   *  memory for the entire studio session, which on iOS Safari is
   *  enough to push the tab past its kill threshold the moment the
   *  studio mounts and starts decoding visible thumbnails. */
  file: File | null;
  /** Optional client-generated 512 px thumbnail. Sent alongside the
   *  original at stage time so the server can serve it back to resumed
   *  books from book-assets without re-resizing via `sharp`. Cleared
   *  alongside `file` once the item reaches `done`. */
  thumb: File | null;
  hash: string;
  status: PhotoUploadStatus;
  attempts: number;
  failureReason: string | null;
  failureKind: PhotoFailureKind;
  /** Per-fetch abort controller. Lets `kick()` forcibly abort and
   *  re-enqueue an in-flight upload whose underlying fetch was killed
   *  by tab backgrounding (the promise never resolves, so the active
   *  worker would otherwise leak its slot forever). */
  controller: AbortController | null;
  /** Wall-clock time the current "uploading" attempt started. Used to
   *  detect stale in-flight items that should be forcibly requeued. */
  startedAt: number;
}

export interface UploadProgress {
  total: number;
  done: number;
  uploading: number;
  failed: number;
  pending: number;
}

export interface PhotoStatusUpdate {
  photoId: string;
  hash: string;
  status: PhotoUploadStatus;
  failureReason: string | null;
}

type ProgressCallback = (progress: UploadProgress) => void;
type PhotoDoneCallback = (photoId: string, hash: string) => void;
type PhotoStatusCallback = (update: PhotoStatusUpdate) => void;
/**
 * Returns true if a fresh session was successfully obtained (queue may
 * retry the failing item), false if the user is no longer authenticated
 * (queue should mark items as failed with a "Please sign in again" reason).
 */
type SessionRefreshFn = () => Promise<boolean>;

// `enqueue` is called synchronously for every dropped file (60+ in a typical
// large batch), and each call awaits `computeFileHash` which materializes
// the whole file into an ArrayBuffer. Without serialization, 60 photos at
// ~3 MB each meant ~180 MB of ArrayBuffer copies all alive at once —
// enough to trip mobile Safari's tab-kill threshold. Serializing through
// a chain keeps peak memory at ~one file at a time without slowing the
// upload pipeline (which is concurrency-2 anyway, gated separately).
let hashChain: Promise<unknown> = Promise.resolve();
async function computeFileHash(file: File): Promise<string> {
  const prev = hashChain;
  const result = (async () => {
    try { await prev; } catch { /* prior failures shouldn't block us */ }
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
  })();
  hashChain = result.catch(() => undefined);
  return result;
}

const MAX_CONCURRENT = 2;
const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1000;
// `waitForCompletion` resolves when nothing has changed in the queue for
// this long. The previous flat 60s timeout abandoned slow-but-progressing
// uploads on weak mobile networks; this lets long batches finish as long
// as *some* item is still moving forward.
const DEFAULT_STALL_TIMEOUT_MS = 45_000;
// If an "uploading" item has been in flight longer than this, kick() treats
// it as zombie (its underlying fetch was almost certainly killed by the
// browser when the tab was backgrounded) and forcibly aborts + requeues it.
const IN_FLIGHT_STALE_MS = 30_000;

class UploadAuthError extends Error {
  constructor() {
    super("Upload auth expired");
    this.name = "UploadAuthError";
  }
}

export class UploadQueue {
  private queue: QueuedPhoto[] = [];
  private activeCount = 0;
  private onProgress: ProgressCallback | null = null;
  private onPhotoDone: PhotoDoneCallback | null = null;
  private onPhotoStatus: PhotoStatusCallback | null = null;
  private sessionRefresh: SessionRefreshFn | null = null;
  private preloadedHashes: Set<string> = new Set();
  private stopped = false;
  /** Bumped on every state transition / progress event. `waitForCompletion`
   *  uses this to detect "no progress for N seconds" instead of a flat
   *  timeout so slow but still-progressing uploads aren't abandoned. */
  private progressTick = 0;
  /** Set to true when a 401 has been refreshed but the user is genuinely
   *  signed out — used to short-circuit further upload attempts so we
   *  don't hammer the server. */
  private authBlocked = false;

  setProgressCallback(cb: ProgressCallback) {
    this.onProgress = cb;
  }

  setPhotoDoneCallback(cb: PhotoDoneCallback) {
    this.onPhotoDone = cb;
  }

  setPhotoStatusCallback(cb: PhotoStatusCallback) {
    this.onPhotoStatus = cb;
  }

  setSessionRefresh(fn: SessionRefreshFn) {
    this.sessionRefresh = fn;
  }

  setPreloadedHashes(hashes: string[]) {
    this.preloadedHashes = new Set(hashes);
  }

  getProgress(): UploadProgress {
    const total = this.queue.length;
    let done = 0, uploading = 0, failed = 0, pending = 0;
    for (const item of this.queue) {
      if (item.status === "done") done++;
      else if (item.status === "uploading") uploading++;
      else if (item.status === "failed") failed++;
      else pending++;
    }
    return { total, done, uploading, failed, pending };
  }

  async enqueue(photoId: string, file: File, thumb?: File | null): Promise<string> {
    const hash = await computeFileHash(file);

    const existing = this.queue.find(q => q.hash === hash);
    if (existing) {
      // Make sure the new alias id also gets a status snapshot so the UI
      // for the new thumbnail isn't stuck in "pending".
      this.emitStatus(photoId, hash, existing.status, existing.failureReason);
      return hash;
    }

    if (this.preloadedHashes.has(hash)) {
      const item: QueuedPhoto = {
        photoId, file, thumb: thumb ?? null, hash, status: "done", attempts: 0,
        failureReason: null, failureKind: null, controller: null, startedAt: 0,
      };
      this.queue.push(item);
      this.emitStatus(photoId, hash, "done", null);
      this.emitProgress();
      return hash;
    }

    this.queue.push({
      photoId, file, thumb: thumb ?? null, hash, status: "pending", attempts: 0,
      failureReason: null, failureKind: null, controller: null, startedAt: 0,
    });
    this.emitStatus(photoId, hash, "pending", null);
    this.emitProgress();
    this.processNext();
    return hash;
  }

  stop() {
    this.stopped = true;
  }

  resume() {
    this.stopped = false;
    this.kick();
  }

  /**
   * Re-enqueues failed items. By default only recoverable (network)
   * failures are retried — auth failures stay terminal until the user
   * explicitly retries via `retryPhoto(id)`, so the `online` event and
   * other ambient triggers can't hammer the server while the user is
   * still signed out. Pass { includeAuth: true } to also clear auth
   * failures (used by the per-photo retry button after sign-in).
   */
  retryFailed(opts: { includeAuth?: boolean } = {}) {
    let changed = false;
    for (const item of this.queue) {
      if (item.status !== "failed") continue;
      if (item.failureKind === "auth" && !opts.includeAuth) continue;
      item.status = "pending";
      item.attempts = 0;
      item.failureReason = null;
      item.failureKind = null;
      this.emitStatus(item.photoId, item.hash, "pending", null);
      changed = true;
    }
    if (changed) {
      if (opts.includeAuth) this.authBlocked = false;
      this.emitProgress();
    }
    this.kick();
  }

  /**
   * Re-enqueue a single failed (or pending) item so the user can retry from
   * the per-photo "failed" badge without resetting the whole queue.
   */
  retryPhoto(photoId: string): boolean {
    const item = this.queue.find(q => q.photoId === photoId);
    if (!item) return false;
    if (item.status === "uploading") return true;
    if (item.status === "done") return true;
    item.status = "pending";
    item.attempts = 0;
    item.failureReason = null;
    item.failureKind = null;
    this.authBlocked = false;
    this.emitStatus(item.photoId, item.hash, "pending", null);
    this.emitProgress();
    this.processNext();
    return true;
  }

  /**
   * Re-kick the queue. Called on tab foreground / online events so any
   * items left stranded by a tab suspension are picked back up.
   *
   * Three things happen, in order:
   *  1. Every "uploading" item that has been in flight longer than
   *     `IN_FLIGHT_STALE_MS` is treated as zombie — its abort controller
   *     is fired (which releases the worker slot via the catch path)
   *     and the worker re-queues it without consuming a retry attempt.
   *     This recovers from the common case where iOS Safari pauses (and
   *     eventually kills) an in-flight fetch when the tab is backgrounded
   *     — the promise never settles, so without this the queue would
   *     deadlock with `activeCount > 0` and no progress.
   *  2. Every recoverable-failed item (network/transient errors, NOT
   *     auth failures) is reset to `pending` so the foreground recovery
   *     also un-sticks failures that occurred while the tab was hidden.
   *     Auth failures are left alone — only an explicit per-photo retry
   *     (after the user signs back in) clears them.
   *  3. Worker pumps are issued up to MAX_CONCURRENT.
   *
   * Safe to call repeatedly; `processNext` is reentrant-safe.
   */
  kick() {
    if (this.stopped) return;
    const now = Date.now();
    // 1) Abort stale in-flight items so the worker promise resolves,
    // releases its slot, and the catch path re-queues without burning
    // a retry attempt (see processNext()'s AbortError branch).
    for (const item of this.queue) {
      if (item.status !== "uploading") continue;
      const age = now - (item.startedAt || 0);
      // activeCount === 0 means we know there is no worker actually
      // running this item (zombie row from a prior page-render); always
      // treat as stale. Otherwise apply the IN_FLIGHT_STALE_MS threshold.
      if (this.activeCount === 0 || age > IN_FLIGHT_STALE_MS) {
        try { item.controller?.abort(); } catch { /* best effort */ }
        // If there is genuinely no worker (activeCount === 0), the abort
        // catch will never fire — manually downgrade so the item is
        // re-tried by the processNext pump below. Don't change status
        // when activeCount > 0 — the worker's AbortError branch will.
        if (this.activeCount === 0) {
          item.status = "pending";
          item.controller = null;
          this.emitStatus(item.photoId, item.hash, "pending", null);
        }
      }
    }
    // 2) Reset recoverable failures so foreground recovery un-sticks them.
    // Auth failures stay terminal until the user explicitly retries
    // (which clears authBlocked).
    if (!this.authBlocked) {
      let resetAny = false;
      for (const item of this.queue) {
        if (item.status === "failed" && item.failureKind === "network") {
          item.status = "pending";
          item.attempts = 0;
          item.failureReason = null;
          item.failureKind = null;
          this.emitStatus(item.photoId, item.hash, "pending", null);
          resetAny = true;
        }
      }
      if (resetAny) this.emitProgress();
    }
    // 3) Pump workers — processNext is reentrant-safe and will no-op
    // once MAX_CONCURRENT slots are filled.
    for (let i = 0; i < MAX_CONCURRENT; i++) this.processNext();
  }

  hasInProgress(): boolean {
    return this.queue.some(q => q.status === "uploading" || q.status === "pending");
  }

  hasFailed(): boolean {
    return this.queue.some(q => q.status === "failed");
  }

  /**
   * Resolves once the queue has no pending or uploading items left.
   * Resolves immediately if the queue is already idle.
   *
   * Uses a *no-progress* timeout: as long as the queue is making any
   * forward progress (state transitions, item completions, retries),
   * the timer resets. This replaces the old flat 60s wall-clock timeout
   * that would abandon slow-but-still-uploading batches on weak mobile
   * networks. Only resolves to a rejection when the queue has been
   * silent for `stallTimeoutMs` consecutive milliseconds.
   *
   * NOTE: items in the failed terminal state count as "no longer in
   * progress" — callers should check hasFailed() afterwards.
   */
  waitForCompletion(stallTimeoutMs: number = DEFAULT_STALL_TIMEOUT_MS): Promise<void> {
    return new Promise((resolve, reject) => {
      let lastTick = this.progressTick;
      let lastChange = Date.now();
      const tick = () => {
        if (!this.hasInProgress()) {
          resolve();
          return;
        }
        if (this.progressTick !== lastTick) {
          lastTick = this.progressTick;
          lastChange = Date.now();
        }
        if (Date.now() - lastChange > stallTimeoutMs) {
          reject(new Error("Upload stalled — no progress for " + Math.round(stallTimeoutMs / 1000) + "s"));
          return;
        }
        setTimeout(tick, 250);
      };
      tick();
    });
  }

  getHashForPhotoId(photoId: string): string | undefined {
    return this.queue.find(q => q.photoId === photoId)?.hash;
  }

  isPhotoDone(photoId: string): boolean {
    const item = this.queue.find(q => q.photoId === photoId);
    return item?.status === "done" || false;
  }

  isHashDone(hash: string): boolean {
    const item = this.queue.find(q => q.hash === hash);
    return item?.status === "done" || this.preloadedHashes.has(hash);
  }

  getAllDoneHashes(): string[] {
    const hashes: string[] = [];
    for (const item of this.queue) {
      if (item.status === "done") hashes.push(item.hash);
    }
    return hashes;
  }

  /**
   * Snapshot of every queued photo's current status. Used by the UI to
   * render per-thumbnail badges (uploading / uploaded / failed) on first
   * mount, before any new status callback has fired.
   */
  getStatusSnapshot(): PhotoStatusUpdate[] {
    return this.queue.map(q => ({
      photoId: q.photoId,
      hash: q.hash,
      status: q.status,
      failureReason: q.failureReason,
    }));
  }

  private async processNext() {
    if (this.stopped) return;
    if (this.authBlocked) return;
    if (this.activeCount >= MAX_CONCURRENT) return;

    const next = this.queue.find(q => q.status === "pending");
    if (!next) return;

    next.status = "uploading";
    next.failureReason = null;
    next.failureKind = null;
    next.controller = new AbortController();
    next.startedAt = Date.now();
    this.activeCount++;
    this.emitStatus(next.photoId, next.hash, "uploading", null);
    this.emitProgress();

    let shouldRetryLater = false;
    try {
      await this.uploadOne(next, next.controller.signal);
      next.status = "done";
      next.controller = null;
      // Drop the File reference now that the bytes are safely on the server.
      // Each File pinned ~1-2 MB of Blob; with 60 photos that's ~90 MB held
      // in JS memory for the rest of the session unless we let it go here.
      // Retry-after-failure paths (retryPhoto/retryFailed) stay terminal once
      // we hit `done`, so this doesn't break recoverability. Release the
      // thumb alongside it so a 512px Blob isn't pinned per photo either.
      next.file = null;
      next.thumb = null;
      this.emitStatus(next.photoId, next.hash, "done", null);
      this.onPhotoDone?.(next.photoId, next.hash);
    } catch (err) {
      next.controller = null;
      const isAbort =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      if (isAbort) {
        // Forcibly aborted by kick() (tab-foreground recovery, etc).
        // Re-queue WITHOUT consuming a retry attempt so we don't burn
        // through MAX_RETRIES just because the user backgrounded the tab.
        next.status = "pending";
        this.emitStatus(next.photoId, next.hash, "pending", null);
        // Don't schedule our own delayed retry — kick() will pump.
      } else if (err instanceof UploadAuthError) {
        // Auth genuinely unrecoverable — don't burn retries hammering the
        // server. Mark this item failed with a clear sign-in message and
        // freeze the queue until the user retries (which clears authBlocked).
        next.status = "failed";
        next.failureReason = "Please sign in again to finish uploading.";
        next.failureKind = "auth";
        this.authBlocked = true;
        this.emitStatus(next.photoId, next.hash, "failed", next.failureReason);
        // Also fail every other pending item so the UI shows them as
        // recoverable-with-signin instead of pretending they're still queued.
        for (const item of this.queue) {
          if (item.status === "pending") {
            item.status = "failed";
            item.failureReason = "Please sign in again to finish uploading.";
            item.failureKind = "auth";
            this.emitStatus(item.photoId, item.hash, "failed", item.failureReason);
          }
        }
      } else {
        next.attempts++;
        if (next.attempts < MAX_RETRIES) {
          next.status = "pending";
          next.failureReason = null;
          next.failureKind = null;
          shouldRetryLater = true;
          this.emitStatus(next.photoId, next.hash, "pending", null);
          const delay = BASE_DELAY_MS * Math.pow(2, next.attempts - 1);
          setTimeout(() => this.processNext(), delay);
        } else {
          next.status = "failed";
          next.failureReason = err instanceof Error ? err.message : "Upload failed";
          // Mark recoverable so foreground recovery and retryFailed()
          // can un-stick transient network failures (auth failures take
          // a different path above and stay terminal).
          next.failureKind = "network";
          this.emitStatus(next.photoId, next.hash, "failed", next.failureReason);
        }
      }
    } finally {
      this.activeCount--;
      this.emitProgress();
      if (!shouldRetryLater) {
        this.processNext();
      }
    }
  }

  private async uploadOne(item: QueuedPhoto, signal: AbortSignal, isAuthRetry = false): Promise<void> {
    if (!item.file) {
      // Defensive: file was already released. Treat as terminal-success
      // since we'd only reach this branch if the item was previously done.
      return;
    }
    const formData = new FormData();
    formData.append("photo", item.file);
    formData.append("photoHash", item.hash);
    formData.append("fileName", item.file.name || `${item.photoId}.jpg`);
    // Optional 512px client thumb. The server stores it under the canonical
    // photo-thumbs path so resumed-book opens don't have to spin up a sharp
    // resize per photo. Best-effort: a missing or oversized thumb doesn't
    // fail the photo upload (server side handles graceful skip).
    if (item.thumb) {
      formData.append("thumb", item.thumb);
    }

    let res: Response;
    try {
      res = await fetch("/api/photos/stage", {
        method: "POST",
        body: formData,
        signal,
      });
    } catch (networkErr) {
      // Re-throw AbortError as-is so the worker can detect it cleanly.
      if (
        (networkErr instanceof DOMException && networkErr.name === "AbortError") ||
        (networkErr instanceof Error && networkErr.name === "AbortError")
      ) {
        throw networkErr;
      }
      // Network-level failure (offline, dropped connection, suspended
      // request after backgrounding) — treat as a retryable error.
      throw new Error("Network error: " + (networkErr instanceof Error ? networkErr.message : "request failed"));
    }

    if (res.status === 401) {
      // Don't loop forever if the very next request also 401s.
      if (isAuthRetry) throw new UploadAuthError();
      const refreshed = this.sessionRefresh ? await this.sessionRefresh() : false;
      if (!refreshed) throw new UploadAuthError();
      // One free retry — does not consume `attempts`.
      return this.uploadOne(item, signal, true);
    }

    if (!res.ok) {
      throw new Error(`Upload failed: ${res.status}`);
    }
  }

  private emitProgress() {
    this.progressTick++;
    this.onProgress?.(this.getProgress());
  }

  private emitStatus(photoId: string, hash: string, status: PhotoUploadStatus, failureReason: string | null) {
    this.progressTick++;
    this.onPhotoStatus?.({ photoId, hash, status, failureReason });
  }
}

export { computeFileHash };
