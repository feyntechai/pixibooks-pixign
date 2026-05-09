import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { photos } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import {
  uploadPhotoBlob,
  uploadClientPhotoThumb,
  sha256OfBuffer,
} from "@/lib/storage";
import { logEvent } from "@/lib/eventLog";

export const runtime = "nodejs";
export const maxDuration = 60;

// Cap so a buggy / hostile client can't waste storage by attaching a
// huge "thumb". The legitimate 512px JPEG is typically 30-80 KB; 300 KB
// gives generous headroom for landscape panoramas without inviting abuse.
const MAX_THUMB_BYTES = 300 * 1024;

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) {
    logEvent({ origin: "server", category: "photos.stage.unauth", message: "401 returned", user: null });
    return auth;
  }

  const start = Date.now();
  let form: FormData;
  try { form = await req.formData(); }
  catch {
    logEvent({ origin: "server", category: "photos.stage.error", message: "bad form data", user: auth.id });
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = form.get("photo");
  const clientHash = form.get("photoHash");
  const fileName = form.get("fileName");
  if (!(file instanceof Blob)) {
    logEvent({ origin: "server", category: "photos.stage.error", message: "missing photo field", user: auth.id });
    return NextResponse.json({ error: "Missing 'photo' field" }, { status: 400 });
  }

  const fileSize = file.size;
  const refName = typeof fileName === "string" ? fileName.slice(0, 40) : "?";

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    const sha256 = await sha256OfBuffer(buf);
    if (typeof clientHash === "string" && clientHash !== sha256) {
      logEvent({ origin: "server", category: "photos.stage.hashmismatch", message: "client hash != server hash", user: auth.id, ref: refName, extra: { clientHash, sha256 } });
    }

    const mime = file.type || "image/jpeg";

    // Dedupe: if (userId, sha256) already exists, return existing id without re-uploading.
    const existing = await db
      .select({ id: photos.id, bucketPath: photos.bucketPath })
      .from(photos)
      .where(and(eq(photos.userId, auth.id), eq(photos.sha256, sha256)))
      .limit(1);

    // Store the optional client-generated thumb so resumed-book opens
    // can serve it back without a server-side `sharp` resize. Best-effort:
    // any failure here is logged and swallowed — the original photo upload
    // (or dedupe) below is the authoritative success path. The proxy has
    // a lazy server-resize fallback if the thumb is missing.
    const thumbField = form.get("thumb");
    if (thumbField instanceof Blob && thumbField.size > 0) {
      if (thumbField.size > MAX_THUMB_BYTES) {
        logEvent({
          origin: "server",
          category: "photos.stage.thumb.oversize",
          message: `thumb skipped: ${thumbField.size}B > ${MAX_THUMB_BYTES}B`,
          user: auth.id,
          ref: sha256.slice(0, 12),
        });
      } else {
        try {
          const thumbBuf = Buffer.from(await thumbField.arrayBuffer());
          await uploadClientPhotoThumb({ userId: auth.id, sha256, data: thumbBuf });
        } catch (err) {
          logEvent({
            origin: "server",
            category: "photos.stage.thumb.fail",
            message: `thumb upload failed`,
            user: auth.id,
            ref: sha256.slice(0, 12),
            extra: { error: err instanceof Error ? err.message : String(err) },
          });
        }
      }
    }

    if (existing.length === 1) {
      logEvent({ origin: "server", category: "photos.stage.dedupe", message: `dedupe ${refName} (${fileSize}B)`, user: auth.id, ref: sha256.slice(0, 12), extra: { elapsedMs: Date.now() - start } });
      return NextResponse.json({ id: existing[0].id, sha256, isExisting: true, bucketPath: existing[0].bucketPath });
    }

    const { path } = await uploadPhotoBlob({ userId: auth.id, sha256, mime, data: buf });

    const [inserted] = await db
      .insert(photos)
      .values({
        userId: auth.id,
        sha256,
        bucketPath: path,
        originalFilename: typeof fileName === "string" ? fileName : null,
        mimeType: mime,
        sizeBytes: buf.byteLength,
      })
      .onConflictDoUpdate({
        target: [photos.userId, photos.sha256],
        set: { bucketPath: path, mimeType: mime, sizeBytes: buf.byteLength },
      })
      .returning({ id: photos.id, bucketPath: photos.bucketPath });

    logEvent({ origin: "server", category: "photos.stage.ok", message: `stored ${refName} (${fileSize}B)`, user: auth.id, ref: sha256.slice(0, 12), extra: { elapsedMs: Date.now() - start, mime } });
    return NextResponse.json({ id: inserted.id, sha256, isExisting: false, bucketPath: inserted.bucketPath });
  } catch (err) {
    logEvent({ origin: "server", category: "photos.stage.fail", message: `upload failed for ${refName}`, user: auth.id, extra: { elapsedMs: Date.now() - start, error: err instanceof Error ? err.message : String(err) } });
    throw err;
  }
}
