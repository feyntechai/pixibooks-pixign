import type { BagItem } from "@/context/StudioContext";

function safeName(s: string): string {
  return (s || "book").replace(/[^a-z0-9-_]+/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "book";
}

interface BuildItemOpts {
  spineText: string;
}

function getContrastTextColor(hex: string): string {
  const h = (hex || "#000000").replace("#", "");
  if (h.length !== 6) return "#FFFFFF";
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? "#000000" : "#FFFFFF";
}

/**
 * Resolve a photo reference to a server-resolvable lookup key. We prefer
 * sha256 (looked up via photos.user_sha256 unique index on the server) and
 * fall back to a `photoId` extracted from `/api/books/photo?fileId=<uuid>`
 * URLs that are restored after a page reload.
 *
 * Returns null if the image isn't recoverable from the server (e.g. an
 * orphaned blob: URL with no upload-queue hash). The PDF route renders
 * those slots blank so the rest of the book still generates.
 */
export interface PhotoRef {
  sha256?: string;
  photoId?: string;
}

function resolvePhotoRef(
  photoId: string | null | undefined,
  url: string | null | undefined,
  hashes: Record<string, string>,
): PhotoRef | null {
  if (photoId && hashes[photoId]) return { sha256: hashes[photoId] };
  if (url) {
    // Match `/api/books/photo?fileId=<uuid>` (restored after reload).
    const m = /[?&](?:fileId|id)=([^&]+)/.exec(url);
    if (m) return { photoId: decodeURIComponent(m[1]) };
  }
  return null;
}

interface SlotPayload {
  ref: PhotoRef | null;
  transform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null;
}

interface CoverPhotoTransformPayload {
  scale: number;
  x: number;
  y: number;
  slotW?: number;
  slotH?: number;
  rotation?: number;
}

interface ImagePagePayload {
  layout: string;
  slots: SlotPayload[];
}

export interface BookPdfPayload {
  id: string;
  fileBase: string;
  cover: {
    size: string;
    pageCount: number;
    coverColor: string;
    coverTitle: string;
    coverFont: string;
    showYear: boolean;
    coverYear: string;
    coverPhoto: PhotoRef | null;
    coverPhotoTransform: CoverPhotoTransformPayload | null;
    coverMode: "split" | "full";
    titlePosition: "top" | "middle" | "bottom";
    coverTitleSize: "XS" | "S" | "M" | "L" | "XL";
    spineText: string;
    spineColor: string;
    spineTextColor: string;
    stickers: BagItem["stickers"];
  };
  interior: {
    size: string;
    coverColor: string;
    coverTitle: string;
    introTitle: string;
    coverFont: string;
    intro: {
      mode: "none" | "image" | "text";
      text: string;
      image: PhotoRef | null;
      imageTransform: CoverPhotoTransformPayload | null;
    };
    imagePages: ImagePagePayload[];
  };
}

/**
 * Description of an unresolved photo reference. Returned alongside the
 * payload so callers can fail loudly (rather than silently emitting a PDF
 * with blank slots) if the upload queue ran ahead of payload construction.
 */
export interface UnresolvedRef {
  bookId: string;
  /** Where in the book the unresolved reference lives. */
  kind: "cover" | "intro" | "interior";
  /** The client photo id that couldn't be resolved (if any). */
  photoId: string | null;
}

export function buildPdfPayloadForBag(
  bag: BagItem[],
  itemOpts: Record<string, BuildItemOpts>,
  photoHashes: Record<string, string>,
): { books: BookPdfPayload[]; unresolved: UnresolvedRef[] } {
  const unresolved: UnresolvedRef[] = [];
  const books: BookPdfPayload[] = bag.map((item) => {
    // Cover/intro: pass the stable client photo id alongside the URL so
    // hash-first resolution works for fresh uploads (where the URL is a
    // non-resolvable blob: URL but the upload-queue hash map *does* have an
    // entry keyed by the client photo id).
    const coverRef = item.coverPhotoUrl || item.coverPhotoId
      ? resolvePhotoRef(item.coverPhotoId, item.coverPhotoUrl, photoHashes)
      : null;
    if ((item.coverPhotoUrl || item.coverPhotoId) && !coverRef) {
      unresolved.push({ bookId: item.id, kind: "cover", photoId: item.coverPhotoId ?? null });
    }
    const introRef = item.introMode === "image" && (item.introImageUrl || item.introImageId)
      ? resolvePhotoRef(item.introImageId, item.introImageUrl, photoHashes)
      : null;
    if (item.introMode === "image" && (item.introImageUrl || item.introImageId) && !introRef) {
      unresolved.push({ bookId: item.id, kind: "intro", photoId: item.introImageId ?? null });
    }

    const imagePages: ImagePagePayload[] = [];
    for (const spread of item.spreads) {
      for (const side of ["leftPage", "rightPage"] as const) {
        const page = spread[side];
        const ids: string[] = page.photoIds || [];
        const transforms = (page as { transforms?: Record<number, { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number }> }).transforms || {};
        const slots: SlotPayload[] = ids.map((pid, idx) => {
          if (!pid) return { ref: null, transform: null };
          const photo = item.photos.find((p) => p.id === pid);
          if (!photo) return { ref: null, transform: null };
          const ref = resolvePhotoRef(pid, photo.url, photoHashes);
          if (!ref) {
            unresolved.push({ bookId: item.id, kind: "interior", photoId: pid });
          }
          return {
            ref,
            transform: transforms[idx] || null,
          };
        });
        imagePages.push({ layout: page.layout || "blank", slots });
      }
    }

    const effectiveIntroTitle = item.introTitleCustomized
      ? (item.introTitle || "")
      : (item.coverTitle || "");

    const opts = itemOpts[item.id] || { spineText: item.spineText };
    const spineText = (opts.spineText || item.spineText || "").trim();
    const fileBase = safeName(`${item.coverTitle || "book"}-${item.id}`);

    return {
      id: item.id,
      fileBase,
      cover: {
        size: item.size,
        pageCount: item.pageCount,
        coverColor: item.coverColor,
        coverTitle: item.coverTitle,
        coverFont: item.coverFont,
        showYear: item.showYear,
        coverYear: item.coverYear,
        coverPhoto: coverRef,
        coverPhotoTransform: item.coverPhotoTransform || null,
        coverMode: item.coverMode,
        titlePosition: item.titlePosition,
        coverTitleSize: item.coverTitleSize,
        spineText,
        spineColor: item.coverColor,
        spineTextColor: getContrastTextColor(item.coverColor),
        stickers: item.stickers || [],
      },
      interior: {
        size: item.size,
        coverColor: item.coverColor,
        coverTitle: item.coverTitle,
        introTitle: effectiveIntroTitle,
        coverFont: item.coverFont,
        intro: {
          mode: item.introMode,
          text: item.introText,
          image: introRef,
          imageTransform: item.introImageTransform || null,
        },
        imagePages,
      },
    };
  });

  return { books, unresolved };
}

export interface DownloadBagPdfsOptions {
  /**
   * Returns the latest `clientPhotoId -> sha256` snapshot from the studio
   * context. Called *after* `beforeRequest` so we observe hash entries
   * written by uploads that completed during the wait — capturing a snapshot
   * before the wait would miss those and produce blank slots in the PDF.
   */
  getPhotoHashes: () => Record<string, string>;
  /** Optional gate run before sending the request (e.g. wait for uploads). */
  beforeRequest?: () => Promise<void>;
}

export async function downloadBagPdfs(
  bag: BagItem[],
  itemOpts: Record<string, BuildItemOpts>,
  options: DownloadBagPdfsOptions,
): Promise<{ sizeBytes: number }> {
  if (options.beforeRequest) {
    await options.beforeRequest();
  }
  // Build payload AFTER the upload-wait gate so newly-completed hashes are
  // visible. Building before would race with `waitForUploads` and silently
  // emit blank slots for any photo whose upload finished during the wait.
  const payload = buildPdfPayloadForBag(bag, itemOpts, options.getPhotoHashes());
  if (payload.unresolved.length > 0) {
    // Fail loudly instead of generating a PDF with blank slots. The most
    // common cause is a still-running or failed upload — surfacing this lets
    // the user retry instead of being silently shipped a broken book.
    throw new Error(
      `${payload.unresolved.length} photo${payload.unresolved.length === 1 ? "" : "s"} couldn't be uploaded. Please try generating again in a moment.`,
    );
  }
  const res = await fetch("/api/books/pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "PDF generation failed" }));
    throw new Error(err.error || "PDF generation failed");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const cd = res.headers.get("Content-Disposition") || "";
  const m = /filename="?([^";]+)"?/i.exec(cd);
  a.download = m ? m[1] : `pixibooks-print-${Date.now()}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { sizeBytes: blob.size };
}
