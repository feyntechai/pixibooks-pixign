import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth-server";
import {
  generateCoverPdf,
  type CoverPdfInput,
  type PhotoFetcher as CoverPhotoFetcher,
  type PhotoRef,
} from "@/lib/pdf/coverPdf";
import {
  generateInteriorPdf,
  type InteriorPdfInput,
  type PhotoFetcher as InteriorPhotoFetcher,
} from "@/lib/pdf/interiorPdf";
import { db } from "@/db";
import { photos } from "@/db/schema";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 120;

interface BookPayload {
  id: string;
  fileBase: string;
  cover: CoverPdfInput;
  interior: InteriorPdfInput;
}

/**
 * Build a per-request photo fetcher that resolves a `PhotoRef` (sha256 or
 * photoId) to image bytes streamed from Supabase Storage. Buffers are
 * intentionally not cached: the cover/interior PDF generators copy the bytes
 * into the document immediately, so retaining the buffer would defeat the
 * upload-first refactor that this route exists to enable. (If the same
 * photo appears in multiple slots inside one book, we re-download it; in
 * practice this is rare and the network cost is dwarfed by avoiding RSS
 * spikes that crash mobile generation.)
 *
 * Ownership is enforced through the photos table (userId scoped).
 */
function makePhotoFetcher(userId: string): CoverPhotoFetcher & InteriorPhotoFetcher {
  return async (ref: PhotoRef): Promise<Buffer | null> => {
    if (!ref) return null;
    let bucketPath: string | null = null;
    try {
      if (ref.sha256) {
        const [row] = await db
          .select({ bucketPath: photos.bucketPath })
          .from(photos)
          .where(and(eq(photos.userId, userId), eq(photos.sha256, ref.sha256)))
          .limit(1);
        bucketPath = row?.bucketPath ?? null;
      } else if (ref.photoId) {
        const [row] = await db
          .select({ bucketPath: photos.bucketPath })
          .from(photos)
          .where(and(eq(photos.userId, userId), eq(photos.id, ref.photoId)))
          .limit(1);
        bucketPath = row?.bucketPath ?? null;
      }
      if (!bucketPath) return null;
      const { data, error } = await supabaseAdmin().storage
        .from("photos")
        .download(bucketPath);
      if (error || !data) return null;
      const ab = await data.arrayBuffer();
      return Buffer.from(ab);
    } catch (e) {
      console.error("[books/pdf] fetcher failed", e);
      return null;
    }
  };
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  let body: { books?: BookPayload[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const books = Array.isArray(body.books) ? body.books : [];
  if (books.length === 0) {
    return NextResponse.json({ error: "books array is empty" }, { status: 400 });
  }

  const fetchPhoto = makePhotoFetcher(auth.id);
  const zip = new JSZip();

  for (const book of books) {
    if (!book?.id || !book?.fileBase || !book?.cover || !book?.interior) {
      return NextResponse.json({ error: `Malformed book payload (id=${book?.id ?? "?"})` }, { status: 400 });
    }
    try {
      // Sequential cover then interior — keeps peak server RSS bounded so we
      // don't recreate on the server the same OOM pattern we're fixing on
      // mobile clients. The two PDFs in a single book are small overhead;
      // sequential is the safe default.
      const coverBytes = await generateCoverPdf(book.cover, fetchPhoto);
      const interiorBytes = await generateInteriorPdf(book.interior, fetchPhoto);
      zip.file(`${book.fileBase}-cover.pdf`, coverBytes);
      zip.file(`${book.fileBase}-interior.pdf`, interiorBytes);
    } catch (e) {
      console.error(`[books/pdf] generation failed for ${book.id}`, e);
      return NextResponse.json(
        { error: `PDF generation failed for "${book.fileBase}": ${(e as Error).message}` },
        { status: 500 }
      );
    }
  }

  const zipBuffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  const filename = `pixibooks-print-${Date.now()}.zip`;
  return new NextResponse(new Blob([new Uint8Array(zipBuffer)], { type: "application/zip" }), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(zipBuffer.byteLength),
      "Cache-Control": "no-store",
    },
  });
}
