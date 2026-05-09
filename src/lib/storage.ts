import { supabaseAdmin } from "@/lib/supabase/admin";

export const BUCKETS = {
  photos: "photos",
  bookAssets: "book-assets",
  orderPdfs: "order-pdfs",
} as const;

const PHOTO_EXT_FROM_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

export function photoExtFromMime(mime: string): string {
  return PHOTO_EXT_FROM_MIME[mime.toLowerCase()] ?? "jpg";
}

export function photoBucketPath(userId: string, sha256: string, mime: string): string {
  return `${userId}/${sha256}.${photoExtFromMime(mime)}`;
}

/** Uploads a photo blob to the photos bucket. Returns the path. Idempotent on (userId, sha256). */
export async function uploadPhotoBlob(args: {
  userId: string;
  sha256: string;
  mime: string;
  data: Buffer | ArrayBuffer | Blob;
}): Promise<{ path: string }> {
  const path = photoBucketPath(args.userId, args.sha256, args.mime);
  const { error } = await supabaseAdmin().storage.from(BUCKETS.photos).upload(path, args.data as ArrayBuffer | Blob, {
    contentType: args.mime,
    upsert: true,
    cacheControl: "31536000",
  });
  if (error) throw new Error(`storage upload failed: ${error.message}`);
  return { path };
}

/** Returns a short-lived signed URL for a private bucket object. */
export async function getSignedPhotoUrl(path: string, ttlSec = 300): Promise<string> {
  const { data, error } = await supabaseAdmin().storage.from(BUCKETS.photos).createSignedUrl(path, ttlSec);
  if (error || !data?.signedUrl) throw new Error(`sign url failed: ${error?.message}`);
  return data.signedUrl;
}

export async function getSignedOrderPdfUrl(path: string, ttlSec = 600): Promise<string> {
  const { data, error } = await supabaseAdmin().storage.from(BUCKETS.orderPdfs).createSignedUrl(path, ttlSec);
  if (error || !data?.signedUrl) throw new Error(`sign url failed: ${error?.message}`);
  return data.signedUrl;
}

export async function deletePhotoObject(path: string): Promise<void> {
  await supabaseAdmin().storage.from(BUCKETS.photos).remove([path]);
}

// ── Photo thumbnails (book-assets bucket) ─────────────────────────────────
//
// The studio renders photos as <img> elements at modest on-screen sizes
// (filmstrip ~64px, spread slots ~400-600px). Decoding the original 2400px
// JPEG into RGBA in mobile Safari's image cache is the dominant cause of
// OS-level tab kills on iPhones loading saved books with 60+ photos.
//
// We resize lazily on first request (cached afterwards) into a per-user
// `photo-thumbs/` prefix on the existing book-assets bucket. PDF generation
// continues to read the originals — quality where it matters, modest
// memory everywhere else.

const ALLOWED_THUMB_WIDTHS = [256, 512, 1024] as const;
export type ThumbWidth = typeof ALLOWED_THUMB_WIDTHS[number];

export function isAllowedThumbWidth(w: unknown): w is ThumbWidth {
  return typeof w === "number" && (ALLOWED_THUMB_WIDTHS as readonly number[]).includes(w);
}

export function bookAssetThumbPath(userId: string, sha256: string, width: ThumbWidth): string {
  return `${userId}/photo-thumbs/${sha256}_w${width}.jpg`;
}

/**
 * Canonical path for the client-generated thumbnail uploaded alongside the
 * original photo at stage time (no width suffix). The studio already
 * generates a 512 px thumb client-side via `generateSmallThumbnail` for
 * its in-session display; uploading it here lets resumed books reuse it
 * without server-side `sharp` resizing on cold open. The lazy server-side
 * thumb path (with `_w{width}` suffix) is kept as a backfill for photos
 * uploaded before this feature shipped.
 */
export function clientPhotoThumbPath(userId: string, sha256: string): string {
  return `${userId}/photo-thumbs/${sha256}.jpg`;
}

export async function getSignedBookAssetUrl(path: string, ttlSec = 300): Promise<string> {
  const { data, error } = await supabaseAdmin().storage.from(BUCKETS.bookAssets).createSignedUrl(path, ttlSec);
  if (error || !data?.signedUrl) throw new Error(`sign book-asset url failed: ${error?.message ?? "unknown"}`);
  return data.signedUrl;
}

/**
 * Probe whether an object exists in the book-assets bucket. Supabase Storage
 * has no HEAD endpoint; `list()` with `search` plus a single-result limit is
 * the cheapest existence probe available.
 */
export async function bookAssetExists(path: string): Promise<boolean> {
  const slashIdx = path.lastIndexOf("/");
  const dir = slashIdx >= 0 ? path.slice(0, slashIdx) : "";
  const name = slashIdx >= 0 ? path.slice(slashIdx + 1) : path;
  const { data, error } = await supabaseAdmin().storage.from(BUCKETS.bookAssets).list(dir, {
    limit: 1,
    search: name,
  });
  if (error) return false;
  return Array.isArray(data) && data.some((e) => e.name === name);
}

export async function uploadBookAssetThumb(args: {
  userId: string;
  sha256: string;
  width: ThumbWidth;
  data: Buffer;
}): Promise<{ path: string }> {
  const path = bookAssetThumbPath(args.userId, args.sha256, args.width);
  const { error } = await supabaseAdmin().storage.from(BUCKETS.bookAssets).upload(path, args.data, {
    contentType: "image/jpeg",
    upsert: true,
    cacheControl: "31536000",
  });
  if (error) throw new Error(`thumb upload failed: ${error.message}`);
  return { path };
}

/** Upload a client-generated thumbnail to the canonical (no-width) path. */
export async function uploadClientPhotoThumb(args: {
  userId: string;
  sha256: string;
  data: Buffer | ArrayBuffer | Blob;
}): Promise<{ path: string }> {
  const path = clientPhotoThumbPath(args.userId, args.sha256);
  const { error } = await supabaseAdmin().storage.from(BUCKETS.bookAssets).upload(
    path,
    args.data as ArrayBuffer | Blob,
    {
      contentType: "image/jpeg",
      upsert: true,
      cacheControl: "31536000",
    },
  );
  if (error) throw new Error(`client thumb upload failed: ${error.message}`);
  return { path };
}

/** Download original photo bytes from the photos bucket. */
export async function downloadPhotoOriginal(bucketPath: string): Promise<Buffer> {
  const { data, error } = await supabaseAdmin().storage.from(BUCKETS.photos).download(bucketPath);
  if (error || !data) throw new Error(`photo download failed: ${error?.message ?? "no data"}`);
  return Buffer.from(await data.arrayBuffer());
}

/** Server-side sha256 — used as a defensive check against client-supplied hashes. */
export async function sha256OfBuffer(buf: Buffer | ArrayBuffer): Promise<string> {
  const { createHash } = await import("node:crypto");
  const h = createHash("sha256");
  h.update(Buffer.isBuffer(buf) ? buf : Buffer.from(buf as ArrayBuffer));
  return h.digest("hex");
}
