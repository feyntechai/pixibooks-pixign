/**
 * Client-side image downscaler.
 *
 * Phones decode JPEGs at native resolution, so a 4-6K-pixel camera-roll photo
 * occupies >100 MB of bitmap memory once it's in an `<img>`. With 24+ photos
 * in the studio that easily exceeds the ~500 MB cap iOS Safari and Android
 * Chrome enforce per tab and silently kills it.
 *
 * Resizing every photo at intake to a max long edge of 2400 px (JPEG q=0.85)
 * cuts decoded memory ~5-10x while still producing >300 DPI prints at the
 * largest book size.
 */

const DEFAULT_MAX_EDGE = 2400;
const DEFAULT_QUALITY = 0.85;

export interface ResizeOptions {
  maxEdge?: number;
  quality?: number;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode image"));
    img.src = url;
  });
}

/** Result of resizing a single image. `width`/`height` are the *output*
 *  dimensions so callers can derive orientation without a second decode
 *  pass — that pass was the dominant memory-spike contributor on phones. */
export interface ResizedImage {
  file: File;
  width: number;
  height: number;
}

// HEIC/HEIF detection. Safari sometimes reports an empty MIME for files
// chosen out of the iOS picker, so we also fall back to extension sniffing.
export function isHeicFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/heic" || mime === "image/heif" || mime === "image/heic-sequence" || mime === "image/heif-sequence") {
    return true;
  }
  const name = (file.name || "").toLowerCase();
  return /\.(heic|heif)$/.test(name);
}

// Cheap UA sniff — Safari (desktop + iOS) can decode HEIC natively in a
// `<canvas>`, every other major browser cannot. We use this to skip the
// heavyweight heic2any decode on Safari since it adds ~1.5 MB of JS and a
// noticeable per-file CPU cost when the native path will work fine.
function isSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/Chrome|CriOS|FxiOS|EdgiOS|Edg|Android/i.test(ua)) return false;
  return /Safari/i.test(ua);
}

// Lazy-imported decoder. Kept module-scoped so we only download the
// ~1.5 MB heic2any bundle once even if the user picks 24 HEIC files.
let heic2anyPromise: Promise<typeof import("heic2any").default> | null = null;
function getHeicDecoder() {
  if (!heic2anyPromise) {
    heic2anyPromise = import("heic2any").then(m => m.default);
  }
  return heic2anyPromise;
}

// heic2any compiles libheif to a single WASM module with shared linear
// memory. Two concurrent decode calls will trample each other's heap and
// produce corrupt blobs or throw mid-flight — the symptom is "some HEICs
// upload, some don't" when a user drops a batch. Serialize every decode
// call through this global FIFO so only one runs at a time. The outer
// `mapWithConcurrency(2)` still parallelizes JPEG resizing; only the
// HEIC-specific decode step is single-threaded.
let heicDecodeChain: Promise<unknown> = Promise.resolve();
function withHeicLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = heicDecodeChain;
  const result = prev.catch(() => undefined).then(fn);
  // Don't let a rejection in `fn` poison the chain for the next caller.
  heicDecodeChain = result.catch(() => undefined);
  return result;
}

function jpegFileFromBlob(blob: Blob, original: File): File {
  const newName = (original.name || "photo").replace(/\.(heic|heif)$/i, ".jpg");
  return new File([blob], newName.endsWith(".jpg") ? newName : `${newName}.jpg`, {
    type: "image/jpeg",
    lastModified: original.lastModified,
  });
}

/**
 * Server-side HEIC/HEIF -> JPEG fallback. Used when the in-browser
 * `heic2any` decoder fails — most commonly with `ERR_LIBHEIF format not
 * supported` on the tiled-HEVC variant modern iPhones produce. The server
 * decodes those reliably via libvips/libheif (sharp).
 *
 * Throws if the server can't decode either, so callers can surface the
 * usual per-file "couldn't read this photo" outcome.
 *
 * On 401 we attempt one session refresh + retry — without this, a HEIC
 * batch dropped right as the auth cookie expires loses every fallback
 * request, since the route requires `requireUser()`.
 */
async function convertHeicViaServer(file: File): Promise<File> {
  const buildForm = () => {
    const f = new FormData();
    f.append("photo", file, file.name || "photo.heic");
    if (file.name) f.append("fileName", file.name);
    return f;
  };
  const doFetch = () => fetch("/api/photos/heic-convert", {
    method: "POST",
    body: buildForm(),
    credentials: "same-origin",
  });

  let res = await doFetch();
  if (res.status === 401) {
    try {
      const { createSupabaseBrowserClient } = await import("@/lib/supabase/browser");
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data.session) {
        res = await doFetch();
      }
    } catch {
      // fall through with the original 401
    }
  }
  if (!res.ok) {
    throw new Error(`HEIC server convert failed: ${res.status}`);
  }
  const blob = await res.blob();
  if (!blob || blob.size === 0) throw new Error("HEIC server convert returned empty body");
  return jpegFileFromBlob(blob, file);
}

/**
 * Convert a HEIC/HEIF File to a JPEG File. Tries the in-browser `heic2any`
 * decoder first (fast, no network); on failure falls back to the
 * server-side endpoint, which uses libvips/libheif and decodes the
 * tiled-HEVC variant iPhones produce that `heic2any` can't read.
 *
 * Throws only if both paths fail so callers can surface a per-file
 * "couldn't read this photo" outcome instead of silently passing raw HEIC
 * bytes downstream (the server-side PDF generator treats unknown bytes as
 * JPEG and the resulting book is corrupted).
 */
async function convertHeicToJpeg(file: File): Promise<File> {
  try {
    const heic2any = await getHeicDecoder();
    // Serialize through the WASM lock — see `withHeicLock` for why.
    const out = await withHeicLock(() =>
      heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 }),
    );
    // heic2any returns Blob | Blob[] depending on whether the file is a
    // sequence. Take the first frame for sequences — books only embed stills.
    const blob = Array.isArray(out) ? out[0] : out;
    // Defensive: a corrupted heic2any pass can return a 0-byte or absurdly
    // small Blob without throwing. If we wrap that in a File and pass it
    // downstream the canvas decode will silently fail later, looking like
    // a generic "couldn't read photo" error. Treat it as a decode failure
    // here and route to the server fallback (sharp/libvips), which decodes
    // iPhone tiled-HEVC reliably.
    if (!blob || blob.size < 256) {
      throw new Error("HEIC decode produced empty or undersized output");
    }
    return jpegFileFromBlob(blob, file);
  } catch (err) {
    console.warn("[imageResize] heic2any failed, trying server fallback", err);
    return await convertHeicViaServer(file);
  }
}

/**
 * Returns a downscaled JPEG version of `file`, or `null` when the file is a
 * HEIC/HEIF that can't be decoded on this browser. For non-HEIC inputs that
 * fail to decode this still resolves with the original `file` (existing
 * behavior). Never throws.
 */
export async function resizeImageFile(
  file: File,
  opts: ResizeOptions = {},
): Promise<File | null> {
  const r = await resizeImageFileWithMeta(file, opts);
  return r ? r.file : null;
}

/**
 * Same as `resizeImageFile` but also returns the output dimensions so the
 * caller can avoid a second decode just to read width/height.
 *
 * Returns `null` when the input is HEIC/HEIF and we cannot produce a usable
 * JPEG from it (decoder failure, corrupt file, etc). For non-HEIC inputs
 * we still fall back to returning the original file unchanged so existing
 * callers don't regress.
 */
export async function resizeImageFileWithMeta(
  file: File,
  opts: ResizeOptions = {},
): Promise<ResizedImage | null> {
  const maxEdge = opts.maxEdge ?? DEFAULT_MAX_EDGE;
  const quality = opts.quality ?? DEFAULT_QUALITY;

  if (typeof window === "undefined") return { file, width: 0, height: 0 };

  const heic = isHeicFile(file);

  // For HEIC inputs we MUST hand the rest of the pipeline a JPEG — the
  // upload queue, the photos bucket, and the server-side PDF generator
  // all assume browser-readable image bytes, and they treat unknown bytes
  // as JPEG which silently corrupts the printed book.
  //
  // On non-Safari we always run heic2any first.
  // On Safari we *prefer* the native <img> decode (faster, no extra deps)
  // but if anything in the canvas re-encode pass below fails we fall back
  // to heic2any so we still produce a JPEG — never raw HEIC bytes.
  let working = file;
  if (heic && !isSafari()) {
    try {
      working = await convertHeicToJpeg(file);
    } catch (err) {
      console.warn("[imageResize] HEIC decode failed", err);
      return null;
    }
  }

  if (!working.type.startsWith("image/") && !heic) return { file: working, width: 0, height: 0 };
  // Canvas can't reliably re-encode these; pass through unchanged.
  if (working.type === "image/gif" || working.type === "image/svg+xml") {
    return { file: working, width: 0, height: 0 };
  }

  const url = URL.createObjectURL(working);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const img = await loadImage(url);
    const longEdge = Math.max(img.naturalWidth, img.naturalHeight);
    // For HEIC inputs we always force a canvas re-encode to JPEG, even
    // when the image is already smaller than `maxEdge`. Otherwise on
    // Safari (which decoded the HEIC natively into <img>) we'd return
    // the original HEIC `File` and the upload+PDF pipeline would see
    // raw HEIC bytes again.
    const needsReencode = longEdge > maxEdge || heic;
    if (!needsReencode) {
      return { file: working, width: img.naturalWidth, height: img.naturalHeight };
    }
    const scale = longEdge > maxEdge ? maxEdge / longEdge : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      // No 2D context. For non-HEIC inputs the original is still a
      // browser-readable image, so return it. For HEIC, falling through
      // to the heic2any fallback below is the only safe option.
      if (!heic) return { file: working, width: img.naturalWidth, height: img.naturalHeight };
      throw new Error("no 2d context for HEIC re-encode");
    }
    ctx.drawImage(img, 0, 0, w, h);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas!.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob) {
      if (!heic) return { file: working, width: img.naturalWidth, height: img.naturalHeight };
      throw new Error("toBlob produced null for HEIC");
    }

    const newName = working.name.replace(/\.(png|webp|heic|heif|bmp|tiff?)$/i, ".jpg") || "photo.jpg";
    const resizedFile = new File([blob], newName, {
      type: "image/jpeg",
      lastModified: working.lastModified,
    });
    return { file: resizedFile, width: w, height: h };
  } catch (err) {
    // HEIC fallback path. On Safari we tried the native <img> decode
    // first; if anything went wrong (image failed to load, canvas had
    // no context, toBlob returned null) we still must produce a JPEG —
    // raw HEIC bytes are never an acceptable downstream input. Try the
    // heic2any decoder once, and only return null if that also fails.
    if (heic && working === file) {
      try {
        const decoded = await convertHeicToJpeg(file);
        // Recurse once with the decoded JPEG. The recursive call will
        // hit the non-HEIC branch (no second heic2any call possible).
        return await resizeImageFileWithMeta(decoded, opts);
      } catch (fallbackErr) {
        console.warn("[imageResize] HEIC Safari fallback failed", fallbackErr);
        return null;
      }
    }
    if (heic) return null;
    console.warn("[imageResize] resize failed", err);
    return { file: working, width: 0, height: 0 };
  } finally {
    URL.revokeObjectURL(url);
    if (canvas) {
      // Hint to GC: drop the backing bitmap.
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Fetches a URL (blob:, data:, or http:) and converts it to a downscaled
 * JPEG File. Used when only a URL is available (e.g. test images served by
 * /api/dev-images/...).
 */
export async function urlToResizedFile(
  url: string,
  filename: string,
  opts: ResizeOptions = {},
): Promise<File | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const original = new File([blob], filename, { type: blob.type || "image/jpeg" });
    return await resizeImageFile(original, opts);
  } catch {
    return null;
  }
}

/**
 * Build a `Photo` from a `ResizedImage` and an object URL. Centralized so
 * the onboarding flow and the in-studio intake helper can't drift on how
 * orientation, dimensions, or ids are derived (a divergence here would
 * silently change layout behavior for one entry point but not the other).
 *
 * Imports the `Photo` type lazily-by-name to keep this module from
 * directly depending on the AutoFlowEngine surface — callers pass the
 * concrete shape via the generic.
 */
export interface ResizedPhotoLike {
  id: string;
  url: string;
  isPortrait: boolean;
  width?: number;
  height?: number;
  orientation?: "landscape" | "portrait" | "square";
}

export function photoFromResizedImage(r: ResizedImage, url: string): ResizedPhotoLike {
  const w = r.width || 0;
  const h = r.height || 0;
  const id = Math.random().toString(36).substring(7);
  if (!w || !h) {
    return { id, url, isPortrait: true, orientation: "portrait" };
  }
  return {
    id,
    url,
    isPortrait: h > w,
    width: w,
    height: h,
    orientation: w / h > 1.2 ? "landscape" : h / w > 1.2 ? "portrait" : "square",
  };
}

/**
 * Build a small JPEG thumbnail from an already-resized image.
 *
 * Why: showing the full ~2400 px JPEG inside the studio's filmstrip and
 * spread previews means iOS Safari decodes each one to a ~23 MB RGBA
 * bitmap on first paint. Multiply by N visible thumbs and we blow the
 * per-tab memory cap and the OS kills the page. By generating a 400 px
 * companion file we cut display memory ~30x while still keeping the
 * full-resolution file around to upload to the server (the PDF
 * generator reads from the server, never from the browser).
 *
 * Returns null if the input can't be decoded — caller should fall back
 * to the full file in that case.
 */
export async function generateSmallThumbnail(
  file: File,
  // 512px max-edge gives a little quality headroom over the previous 400px
  // for cover preview and fullscreen spread rendering on resumed books,
  // while staying well under the iOS Safari decode-RGBA budget. The studio
  // uploads this thumb alongside the original so resumed books can serve
  // the same compressed bytes the new-book studio already shows in-session.
  maxEdge = 512,
  quality = 0.7,
): Promise<File | null> {
  if (typeof window === "undefined") return null;
  if (!file.type.startsWith("image/")) return null;
  if (file.type === "image/gif" || file.type === "image/svg+xml") return null;
  const url = URL.createObjectURL(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const img = await loadImage(url);
    const longEdge = Math.max(img.naturalWidth, img.naturalHeight);
    if (longEdge <= maxEdge) {
      // Already small enough — don't bother re-encoding, but still take a copy
      // so caller's references to `file` and the thumbnail are independent.
      const buf = await file.arrayBuffer();
      return new File([buf], file.name.replace(/\.[a-z]+$/i, ".thumb.jpg"), {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    }
    const scale = maxEdge / longEdge;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas!.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob) return null;
    return new File([blob], file.name.replace(/\.[a-z]+$/i, ".thumb.jpg"), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/** Same as `urlToResizedFile` but returns dimensions too. */
export async function urlToResizedImage(
  url: string,
  filename: string,
  opts: ResizeOptions = {},
): Promise<ResizedImage | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const original = new File([blob], filename, { type: blob.type || "image/jpeg" });
    return await resizeImageFileWithMeta(original, opts);
  } catch {
    return null;
  }
}

/**
 * True if a File is something we can intake as a photo. Accepts anything
 * with an `image/*` MIME, plus `.heic` / `.heif` files whose MIME the
 * browser left blank (common on Safari + Android drag-and-drop).
 */
export function isAcceptableImageFile(file: File): boolean {
  if (file.type && file.type.startsWith("image/")) return true;
  return /\.(heic|heif)$/i.test(file.name || "");
}

/**
 * Bounded-concurrency map. Runs at most `limit` invocations of `worker` in
 * flight at a time — critical on phones where doing an unbounded
 * `Promise.all` of canvas decode/resize jobs can OOM the tab the same way
 * the old base64 PDF payload did. Default of 2 matches the upload queue.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const safeLimit = Math.max(1, Math.min(limit | 0, items.length || 1));
  let next = 0;
  async function pump() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  }
  const runners: Promise<void>[] = [];
  for (let i = 0; i < safeLimit; i++) runners.push(pump());
  await Promise.all(runners);
  return results;
}
