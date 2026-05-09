import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { books, bookPhotos, photos } from "@/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BUCKETS } from "@/lib/storage";

// GET /api/books/:id  → returns the book row + a clientId → /api/books/photo URL map.
//                       Photo URLs go through our proxy (cookie-authed), not direct signed URLs,
//                       so the client never needs storage credentials.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: "Book id required" }, { status: 400 });

  const [book] = await db
    .select()
    .from(books)
    .where(and(eq(books.id, id), eq(books.userId, auth.id)))
    .limit(1);
  if (!book) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const refs = await db
    .select({ photoId: bookPhotos.photoId, slotKey: bookPhotos.slotKey })
    .from(bookPhotos)
    .where(eq(bookPhotos.bookId, id));

  const photoIds = Array.from(new Set(refs.map((r) => r.photoId)));
  let photoIdToPath = new Map<string, string>();
  if (photoIds.length > 0) {
    const rows = await db
      .select({ id: photos.id, bucketPath: photos.bucketPath })
      .from(photos)
      .where(inArray(photos.id, photoIds));
    photoIdToPath = new Map(rows.map((r) => [r.id, r.bucketPath]));
  }

  // slotKey → photo proxy URL. We point at the 1024px thumb tier so the
  // studio's gallery / spread / cover renders don't decode the original
  // 2400px JPEGs into RGBA — that was the dominant cause of mobile-Safari
  // OOM tab kills on saved books with 60+ photos. PDF generation continues
  // to read the originals server-side via book_photos → photos.bucket_path,
  // so print quality is unaffected.
  const photoUrls: Record<string, string> = {};
  for (const ref of refs) {
    if (photoIdToPath.has(ref.photoId)) {
      photoUrls[ref.slotKey] = `/api/books/photo?id=${ref.photoId}&w=1024`;
    }
  }

  return NextResponse.json({
    id: book.id,
    title: book.title,
    category: book.category,
    sizeKey: book.sizeKey,
    layoutJson: book.layoutJson,
    coverConfig: book.coverConfig,
    spineConfig: book.spineConfig,
    photoUrls,
    updatedAt: book.updatedAt,
  });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: "Book id required" }, { status: 400 });

  const result = await db
    .delete(books)
    .where(and(eq(books.id, id), eq(books.userId, auth.id)))
    .returning({ id: books.id, thumbnailPath: books.thumbnailPath });
  if (result.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Best-effort: remove this book's bucket objects. Supabase Storage
  // `remove()` takes exact object paths — a folder-style path with a
  // trailing slash matches nothing, so we list the prefix and delete
  // every object explicitly. Photos are user-scoped (sha256-deduped)
  // and may be referenced by other books, so we never touch the photos
  // bucket here.
  try {
    const storage = supabaseAdmin().storage.from(BUCKETS.bookAssets);
    const { data: listed } = await storage.list(`${auth.id}/${id}`, { limit: 100 });
    const paths = (listed ?? []).map((entry) => `${auth.id}/${id}/${entry.name}`);
    if (result[0].thumbnailPath && !paths.includes(result[0].thumbnailPath)) {
      paths.push(result[0].thumbnailPath);
    }
    if (paths.length > 0) await storage.remove(paths);
  } catch (e) {
    console.warn("[books/delete] non-fatal storage cleanup error", e);
  }

  return NextResponse.json({ success: true });
}
