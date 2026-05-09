import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { books, bookPhotos, photos } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { uploadPhotoBlob, sha256OfBuffer } from "@/lib/storage";
import { logEvent } from "@/lib/eventLog";

export const runtime = "nodejs";
export const maxDuration = 120;

type IncomingBookData = {
  id?: string;
  category?: string | null;
  size?: string | null;
  pageCount?: number;
  coverTitle?: string | null;
  coverColor?: string | null;
  titleColor?: string | null;
  coverFont?: string | null;
  coverMode?: string | null;
  titlePosition?: string | null;
  coverTitleSize?: string | null;
  showYear?: boolean;
  coverYear?: string | null;
  spineText?: string | null;
  weddingFunction?: string | null;
  customFunctionName?: string | null;
  spreads?: unknown[];
  photoIds?: string[];
  hasCoverPhoto?: boolean;
  coverPhotoId?: string | null;
  coverPhotoIsPortrait?: boolean;
  introMode?: string;
  introText?: string;
  introTitle?: string | null;
  introTitleCustomized?: boolean;
  introImageId?: string | null;
  introImageIsPortrait?: boolean;
  coverPhotoTransform?: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  introImageTransform?: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  stickers?: unknown[];
  stagedHashes?: Record<string, string>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Derive a stable v4-shaped UUID from a non-UUID legacy client id (e.g. "book_1746_abc").
// SHA-256(userId:clientId) → take 16 bytes → set version (0x4_) and variant (0x8_) bits.
// Same (user, clientId) always maps to the same UUID, so save-to-the-same-book is idempotent
// and the client never has to know the server changed its id format.
function legacyClientIdToUuid(userId: string, clientId: string): string {
  const h = createHash("sha256").update(`${userId}:${clientId}`).digest("hex");
  const v = ((parseInt(h.slice(12, 16), 16) & 0x0fff) | 0x4000).toString(16).padStart(4, "0");
  const w = ((parseInt(h.slice(16, 20), 16) & 0x3fff) | 0x8000).toString(16).padStart(4, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${v}-${w}-${h.slice(20, 32)}`;
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) {
    logEvent({ origin: "server", category: "books.save.unauth", message: "401 returned", user: null });
    return auth;
  }

  const start = Date.now();
  let form: FormData;
  try { form = await req.formData(); }
  catch {
    logEvent({ origin: "server", category: "books.save.error", message: "bad form data", user: auth.id });
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const bookDataRaw = form.get("bookData");
  if (typeof bookDataRaw !== "string") {
    logEvent({ origin: "server", category: "books.save.error", message: "missing bookData", user: auth.id });
    return NextResponse.json({ error: "Missing 'bookData'" }, { status: 400 });
  }

  let bookData: IncomingBookData;
  try { bookData = JSON.parse(bookDataRaw); }
  catch {
    logEvent({ origin: "server", category: "books.save.error", message: "invalid bookData JSON", user: auth.id });
    return NextResponse.json({ error: "Invalid 'bookData' JSON" }, { status: 400 });
  }
  const photoCount = Array.isArray(bookData.photoIds) ? bookData.photoIds.length : 0;
  const spreadCount = Array.isArray(bookData.spreads) ? bookData.spreads.length : 0;
  const blobCount = form.getAll("photos").length;
  logEvent({ origin: "server", category: "books.save.start", message: `book ${bookData.id?.slice(0, 8) ?? "?"} (${photoCount}p, ${spreadCount}s, ${blobCount}b)`, user: auth.id, ref: bookData.id?.slice(0, 12) });

  if (!bookData.id || typeof bookData.id !== "string" || bookData.id.length === 0) {
    return NextResponse.json({ error: "bookData.id required" }, { status: 400 });
  }
  // New books send a real UUID; legacy bag entries (pre-Phase-4b) sent strings like
  // "book_1746_abc". Map those to a deterministic UUID so the upsert keeps working.
  const bookId = UUID_RE.test(bookData.id) ? bookData.id : legacyClientIdToUuid(auth.id, bookData.id);

  // 1) Upload any blob files attached as 'photos'. Filename is the client-side photo id (or
  //    cover_<id>.jpg / intro_<id>.jpg). Build clientId → { sha256, photoId } as we go.
  const clientIdToHash = new Map<string, string>();
  const filePromises: Promise<void>[] = [];
  const uploadedHashes = new Map<string, { sha256: string; mime: string; size: number; filename: string | null }>();

  for (const entry of form.getAll("photos")) {
    if (!(entry instanceof Blob)) continue;
    filePromises.push((async () => {
      const buf = Buffer.from(await entry.arrayBuffer());
      const sha256 = await sha256OfBuffer(buf);
      const mime = entry.type || "image/jpeg";
      // entry can be a File with .name (in browsers) — used as the slot key.
      const filename = (entry as unknown as { name?: string }).name ?? null;
      uploadedHashes.set(sha256, { sha256, mime, size: buf.byteLength, filename });
      // Upload (idempotent — bucket upload uses upsert).
      await uploadPhotoBlob({ userId: auth.id, sha256, mime, data: buf });
      // Map filename → clientId. e.g. "abc-123.jpg" → "abc-123"
      if (filename) {
        const clientId = filename.replace(/\.(jpe?g|png|webp|heic|heif)$/i, "").replace(/^cover_|^intro_/, "");
        clientIdToHash.set(clientId, sha256);
      }
    })());
  }
  await Promise.all(filePromises);

  // 2) Merge in stagedHashes provided by client (filename → hash).
  if (bookData.stagedHashes) {
    for (const [filename, hash] of Object.entries(bookData.stagedHashes)) {
      if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) continue;
      const clientId = filename.replace(/\.(jpe?g|png|webp|heic|heif)$/i, "").replace(/^cover_|^intro_/, "");
      if (!clientIdToHash.has(clientId)) clientIdToHash.set(clientId, hash);
    }
  }

  // 3) Upsert photos rows for any newly-uploaded blobs.
  for (const meta of Array.from(uploadedHashes.values())) {
    await db
      .insert(photos)
      .values({
        userId: auth.id,
        sha256: meta.sha256,
        bucketPath: `${auth.id}/${meta.sha256}.${(meta.mime.split("/")[1] || "jpg").toLowerCase().replace("jpeg", "jpg")}`,
        originalFilename: meta.filename,
        mimeType: meta.mime,
        sizeBytes: meta.size,
      })
      .onConflictDoUpdate({
        target: [photos.userId, photos.sha256],
        set: { mimeType: meta.mime, sizeBytes: meta.size },
      });
  }

  // 4) Resolve every clientId in the book → photos.id by joining on (userId, sha256).
  const clientIdToPhotoId = new Map<string, string>();
  if (clientIdToHash.size > 0) {
    const allHashes = Array.from(new Set(clientIdToHash.values()));
    const rows = await db
      .select({ id: photos.id, sha256: photos.sha256 })
      .from(photos)
      .where(and(eq(photos.userId, auth.id), inArray(photos.sha256, allHashes)));
    const hashToId = new Map(rows.map((r) => [r.sha256, r.id]));
    for (const [clientId, hash] of Array.from(clientIdToHash.entries())) {
      const dbId = hashToId.get(hash);
      if (dbId) clientIdToPhotoId.set(clientId, dbId);
    }
  }

  // 4b) Preserve previously-known photo entries on transient hiccups.
  //
  //   The book_photos table is the canonical "photo manifest" for this book.
  //   Without this merge, a save where the client couldn't resolve the hash
  //   for some slots (e.g. the upload queue is mid-flight, a transient stage
  //   failure, a brief network blip while re-fetching a blob: URL) would
  //   silently drop those slots from the manifest below, deleting valid
  //   prior entries the client still wants to keep.
  //
  //   So: read existing rows (hard-error if the read itself fails — never
  //   treat it as "no prior manifest"), then for every slot key the client
  //   still wants (photoIds + cover/intro), fall back to the existing
  //   photoId when the current request didn't resolve one.
  let existingRows: { photoId: string; slotKey: string }[];
  try {
    existingRows = await db
      .select({ photoId: bookPhotos.photoId, slotKey: bookPhotos.slotKey })
      .from(bookPhotos)
      .where(eq(bookPhotos.bookId, bookId));
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[books.save] failed to read existing book_photos manifest", { bookId, error: errMsg });
    logEvent({ origin: "server", category: "books.save.fail", message: "manifest read failed", user: auth.id, ref: bookId.slice(0, 12), extra: { elapsedMs: Date.now() - start, error: errMsg } });
    return NextResponse.json(
      { error: "Couldn't read the existing photo list. Please retry." },
      { status: 503 },
    );
  }

  if (existingRows.length > 0) {
    const wantedSlots = new Set<string>();
    for (const id of bookData.photoIds || []) {
      if (typeof id === "string" && id.length > 0) wantedSlots.add(id);
    }
    if (bookData.coverPhotoId) wantedSlots.add(bookData.coverPhotoId);
    if (bookData.introImageId) wantedSlots.add(bookData.introImageId);

    const existingBySlot = new Map<string, string>();
    for (const r of existingRows) {
      if (r.slotKey) existingBySlot.set(r.slotKey, r.photoId);
    }
    for (const slot of Array.from(wantedSlots)) {
      if (!clientIdToPhotoId.has(slot)) {
        const prior = existingBySlot.get(slot);
        if (prior) clientIdToPhotoId.set(slot, prior);
      }
    }
  }

  // 5) Upsert the book row. layout_json stores the entire bookData payload (without
  //    stagedHashes — those are transport-only) so a future load can rehydrate exactly.
  const layoutPayload = { ...bookData };
  delete layoutPayload.stagedHashes;
  // Plus the resolved photo id map so the client doesn't have to recompute it on load.
  (layoutPayload as Record<string, unknown>).clientIdToPhotoId = Object.fromEntries(clientIdToPhotoId);

  await db
    .insert(books)
    .values({
      id: bookId,
      userId: auth.id,
      title: bookData.coverTitle ?? null,
      category: bookData.category ?? null,
      sizeKey: bookData.size ?? null,
      layoutJson: layoutPayload,
      coverConfig: {
        coverColor: bookData.coverColor,
        titleColor: bookData.titleColor,
        coverFont: bookData.coverFont,
        coverMode: bookData.coverMode,
        titlePosition: bookData.titlePosition,
        coverTitleSize: bookData.coverTitleSize,
        showYear: bookData.showYear,
        coverYear: bookData.coverYear,
      },
      spineConfig: { spineText: bookData.spineText ?? "" },
    })
    .onConflictDoUpdate({
      target: books.id,
      set: {
        title: bookData.coverTitle ?? null,
        category: bookData.category ?? null,
        sizeKey: bookData.size ?? null,
        layoutJson: layoutPayload,
        coverConfig: {
          coverColor: bookData.coverColor,
          titleColor: bookData.titleColor,
          coverFont: bookData.coverFont,
          coverMode: bookData.coverMode,
          titlePosition: bookData.titlePosition,
          coverTitleSize: bookData.coverTitleSize,
          showYear: bookData.showYear,
          coverYear: bookData.coverYear,
        },
        spineConfig: { spineText: bookData.spineText ?? "" },
        updatedAt: new Date(),
      },
    });

  // 6) Reset book_photos for this book: delete previous, insert current set.
  await db.delete(bookPhotos).where(eq(bookPhotos.bookId, bookId));
  if (clientIdToPhotoId.size > 0) {
    const seen = new Set<string>();
    const rows = Array.from(clientIdToPhotoId)
      .filter(([clientId, photoId]) => {
        const k = `${photoId}|${clientId}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map(([clientId, photoId]) => ({ bookId, photoId, slotKey: clientId }));
    await db.insert(bookPhotos).values(rows);
  }

  const savedAt = new Date().toISOString();
  logEvent({ origin: "server", category: "books.save.ok", message: `saved ${bookId.slice(0, 8)}`, user: auth.id, ref: bookId.slice(0, 12), extra: { elapsedMs: Date.now() - start, photoCount, spreadCount, blobCount } });
  return NextResponse.json({
    bookId,
    revisionToken: savedAt,
    photoMap: Object.fromEntries(clientIdToPhotoId),
  });
}
