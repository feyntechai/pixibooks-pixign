import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { photos } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import {
  getSignedPhotoUrl,
  getSignedBookAssetUrl,
  bookAssetExists,
  bookAssetThumbPath,
  clientPhotoThumbPath,
  downloadPhotoOriginal,
  uploadBookAssetThumb,
  isAllowedThumbWidth,
  type ThumbWidth,
} from "@/lib/storage";

export const runtime = "nodejs";

// In-process dedup: when a book opens with 60 photos, the browser kicks
// off ~6+ image requests in parallel for the same user. Without this,
// every cold-cache thumb would download + resize the original N times.
// First caller claims the path; the rest await the same promise.
const inflightThumbs = new Map<string, Promise<void>>();

// Bound concurrent sharp resizes so a 60-photo first-open can't OOM the
// 1024 MB Fly machine. Each resize transiently uses ~50-100 MB of RSS;
// at 3 in flight we stay under ~300 MB even with HEIC conversion or PDF
// generation running alongside. Excess requests queue here, not in libuv.
const MAX_CONCURRENT_GENERATIONS = 3;
let concurrentGenerations = 0;
const generationQueue: Array<() => void> = [];

async function withGenerationSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (concurrentGenerations >= MAX_CONCURRENT_GENERATIONS) {
    await new Promise<void>((resolve) => generationQueue.push(resolve));
  }
  concurrentGenerations++;
  try {
    return await fn();
  } finally {
    concurrentGenerations--;
    const next = generationQueue.shift();
    if (next) next();
  }
}

async function ensureThumb(
  userId: string,
  sha256: string,
  width: ThumbWidth,
  originalPath: string,
): Promise<void> {
  const thumbPath = bookAssetThumbPath(userId, sha256, width);
  const existing = inflightThumbs.get(thumbPath);
  if (existing) return existing;

  const promise = (async () => {
    try {
      if (await bookAssetExists(thumbPath)) return;

      await withGenerationSlot(async () => {
        // Re-check inside the slot — another caller may have generated it
        // while we were waiting in the queue.
        if (await bookAssetExists(thumbPath)) return;

        const original = await downloadPhotoOriginal(originalPath);
        const sharp = (await import("sharp")).default;
        const thumb = await sharp(original)
          .rotate() // honor EXIF orientation; the original may be rotated
          .resize({ width, withoutEnlargement: true, fit: "inside" })
          .jpeg({ quality: 75, mozjpeg: true })
          .toBuffer();
        await uploadBookAssetThumb({ userId, sha256, width, data: thumb });
      });
    } finally {
      inflightThumbs.delete(thumbPath);
    }
  })();

  inflightThumbs.set(thumbPath, promise);
  return promise;
}

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const url = new URL(req.url);
  // Accept either ?id= (new) or ?fileId= (legacy parameter name retained for client-side compatibility).
  const photoId = url.searchParams.get("id") ?? url.searchParams.get("fileId");
  if (!photoId) return NextResponse.json({ error: "Missing photo id" }, { status: 400 });

  // Optional thumb tier. When absent, we redirect to the original — used
  // by PDF generation paths and as the fallback if thumb generation fails.
  const widthRaw = url.searchParams.get("w");
  let width: ThumbWidth | null = null;
  if (widthRaw !== null) {
    const parsed = Number.parseInt(widthRaw, 10);
    if (!isAllowedThumbWidth(parsed)) {
      return NextResponse.json(
        { error: "Invalid width — allowed: 256, 512, 1024" },
        { status: 400 },
      );
    }
    width = parsed;
  }

  // Ownership check + grab sha256 in one query so we don't pay for two.
  const [row] = await db
    .select({ bucketPath: photos.bucketPath, sha256: photos.sha256 })
    .from(photos)
    .where(and(eq(photos.id, photoId), eq(photos.userId, auth.id)))
    .limit(1);

  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Full-res path — used by server-side PDF generation and as the lossless
  // escape hatch for any client surface that opts out of thumbs.
  if (width === null) {
    const signedUrl = await getSignedPhotoUrl(row.bucketPath, 300);
    return NextResponse.redirect(signedUrl, 302);
  }

  // Fast path: a client-uploaded thumbnail (uploaded alongside the
  // original at stage time, ~512 px JPEG q=0.7) is the canonical thumb
  // for any post-deploy photo. The studio already generates this thumb
  // for in-session display, so storing it lets resumed books reuse the
  // same compressed bytes — no server-side `sharp` work needed.
  // The width parameter is honored on the URL for forward compatibility
  // (and for the lazy-fallback backfill below) but the client thumb
  // itself is one canonical resolution; that's intentional.
  const clientPath = clientPhotoThumbPath(auth.id, row.sha256);
  try {
    if (await bookAssetExists(clientPath)) {
      const signedUrl = await getSignedBookAssetUrl(clientPath, 300);
      return NextResponse.redirect(signedUrl, 302);
    }
  } catch (err) {
    // existence probe failure is non-fatal — fall through to server resize
    console.warn("[photo proxy] client-thumb probe failed", {
      photoId: photoId.slice(0, 8),
      err: err instanceof Error ? err.message : String(err),
    });
  }

  // Backfill path: photo uploaded before the client-thumb feature shipped.
  // Lazy-generate a server-side thumb and cache it. On any failure (storage
  // error, sharp crash, network blip), serve the original instead so the
  // studio still functions — just with the heavier memory profile.
  try {
    await ensureThumb(auth.id, row.sha256, width, row.bucketPath);
    const thumbPath = bookAssetThumbPath(auth.id, row.sha256, width);
    const signedUrl = await getSignedBookAssetUrl(thumbPath, 300);
    return NextResponse.redirect(signedUrl, 302);
  } catch (err) {
    console.warn("[photo proxy] thumb generation failed, falling back to original", {
      photoId: photoId.slice(0, 8),
      width,
      err: err instanceof Error ? err.message : String(err),
    });
    const signedUrl = await getSignedPhotoUrl(row.bucketPath, 300);
    return NextResponse.redirect(signedUrl, 302);
  }
}
