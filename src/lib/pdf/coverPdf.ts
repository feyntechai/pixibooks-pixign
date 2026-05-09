import { PDFDocument, rgb, PDFImage, degrees, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from "pdf-lib";
import fs from "node:fs/promises";
import path from "node:path";
import {
  COVER_BLEED_MM,
  IN_TO_PT,
  MM_TO_PT,
  TRIM_SIZES_IN,
  spineWidthMm,
} from "./pdfConstants";
import {
  CoverFontId,
  contrastTextColor,
  drawTitleCentered,
  embedFonts,
  hexToRgb,
  pickFont,
} from "./pdfHelpers";
import { getStickerById } from "../stickers";

/** Single placed sticker as it appears in the cover-PDF input. Geometry is
 *  fraction-based (relative to the trim cover face) so it survives any size
 *  change between save and render. */
export interface CoverPdfSticker {
  stickerId: string;
  face: "front" | "back";
  x: number;
  y: number;
  width: number;
  rotation: number;
  z: number;
}

/** Server-resolvable photo reference. Either `sha256` (preferred — looked up
 *  through photos.user_sha256_idx) or `photoId` (a photos.id UUID, used when
 *  a saved book has been re-loaded after a page reload). */
export interface PhotoRef {
  sha256?: string;
  photoId?: string;
}

export interface CoverPdfInput {
  size: string;
  pageCount: number;
  coverColor: string;
  coverTitle: string;
  coverFont: CoverFontId;
  showYear: boolean;
  coverYear: string;
  coverPhoto?: PhotoRef | null;
  /** Optional pan/zoom/rotate for the cover photo, mirroring page-slot transforms.
   *  When omitted, falls back to a centered cover-fit (Full Bleed) or contain (Split). */
  coverPhotoTransform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null;
  coverMode: "split" | "full";
  titlePosition?: "top" | "middle" | "bottom";
  coverTitleSize?: "XS" | "S" | "M" | "L" | "XL";
  spineText: string;
  spineColor?: string;
  spineTextColor?: string;
  stickers?: CoverPdfSticker[];
}

/** Async fetcher: resolve a `PhotoRef` to image bytes (or null if missing).
 *  The cover/interior generators call this once per image and discard the
 *  buffer immediately after pdf-lib has copied it into the document — that
 *  keeps server peak RSS bounded regardless of how many photos a book has. */
export type PhotoFetcher = (ref: PhotoRef) => Promise<Buffer | null>;

const TITLE_SIZE_FACTOR: Record<string, number> = {
  XS: 0.7, S: 0.85, M: 1.0, L: 1.2, XL: 1.4,
};

// In split mode the title band's height grows with the chosen title size so
// the printed cover matches the studio preview (which now uses the same
// fractions). The photo region takes the remaining space underneath.
const SPLIT_TITLE_FRAC: Record<string, number> = {
  XS: 0.24, S: 0.28, M: 0.32, L: 0.40, XL: 0.46,
};

async function embedImageBytes(doc: PDFDocument, bytes: Buffer | null): Promise<PDFImage | null> {
  if (!bytes || bytes.length < 4) return null;
  try {
    const head = bytes.slice(0, 4).toString("hex");
    if (head.startsWith("89504e47")) return await doc.embedPng(bytes);
    return await doc.embedJpg(bytes);
  } catch {
    return null;
  }
}

// Read a sticker PNG from public/stickers/. Same identical bytes are embedded
// once per sticker filename via a per-call cache keyed below in renderStickers.
async function readStickerBytes(filename: string): Promise<Buffer | null> {
  try {
    const fp = path.join(process.cwd(), "public", "stickers", filename);
    return await fs.readFile(fp);
  } catch {
    return null;
  }
}

/**
 * Draw stickers for one cover face. The face is the rectangle with bottom-left
 * at (faceX, faceY) and dimensions (trimW × trimH). Sticker geometry is in
 * CSS-style coords (top-left origin); we convert to pdf-lib's bottom-left
 * coords here and rotate around the sticker's center.
 */
async function renderStickers(
  doc: PDFDocument,
  page: import("pdf-lib").PDFPage,
  stickers: CoverPdfSticker[],
  face: "front" | "back",
  faceX: number,
  faceY: number,
  trimW: number,
  trimH: number,
  cache: Map<string, PDFImage>,
) {
  const onFace = stickers
    .filter(s => s.face === face)
    .slice()
    .sort((a, b) => a.z - b.z);

  for (const s of onFace) {
    const meta = getStickerById(s.stickerId);
    if (!meta) continue;

    let img = cache.get(meta.filename);
    if (!img) {
      const bytes = await readStickerBytes(meta.filename);
      if (!bytes) continue;
      try {
        img = await doc.embedPng(bytes);
      } catch {
        continue;
      }
      cache.set(meta.filename, img);
    }

    const wPt = s.width * trimW;
    if (wPt <= 0) continue;
    const aspect = img.height / img.width;
    const hPt = wPt * aspect;

    // Sticker center in pdf-lib coords (bottom-left origin).
    const cxCss = s.x * trimW;
    const cyCss = s.y * trimH;
    const cx = faceX + cxCss;
    const cy = faceY + (trimH - cyCss);

    // CSS rotation is clockwise; pdf-lib's `rotate` is counter-clockwise.
    const thetaPdf = -(s.rotation * Math.PI) / 180;
    const cosT = Math.cos(thetaPdf);
    const sinT = Math.sin(thetaPdf);

    // pdf-lib draws an image with its bottom-left at (x, y) and rotates the
    // whole image around that pivot. To make the rotation appear centered we
    // pick (x, y) such that the image's center ends up at (cx, cy) after
    // rotating around (x, y).
    const halfW = wPt / 2;
    const halfH = hPt / 2;
    const x = cx - halfW * cosT + halfH * sinT;
    const y = cy - halfW * sinT - halfH * cosT;

    page.drawImage(img, {
      x,
      y,
      width: wPt,
      height: hPt,
      rotate: degrees(-s.rotation),
    });
  }
}

function drawImageCover(
  page: import("pdf-lib").PDFPage,
  img: PDFImage,
  x: number,
  y: number,
  w: number,
  h: number,
  transform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null,
) {
  let drawW: number, drawH: number, dx: number, dy: number;
  const rotation = transform?.rotation ?? 0;

  if (transform && transform.slotW && transform.slotH && transform.scale > 0) {
    // Reproduce the studio's CSS transform inside the print slot. Studio:
    // image at natural size scaled by `scale`, top-left translated by (x, y) px
    // inside a (slotW × slotH) container, then rotated about the image's
    // center, then masked with overflow:hidden.
    const ratio = w / transform.slotW; // PDF pt per studio CSS px
    const sPdf = transform.scale * ratio;
    drawW = img.width * sPdf;
    drawH = img.height * sPdf;
    dx = x + transform.x * ratio;
    // Studio +y is downward in CSS; PDF +y is upward.
    dy = y + h - (transform.y * ratio + drawH);
  } else {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    drawW = w;
    drawH = h;
    dx = x;
    dy = y;
    if (imgRatio > boxRatio) {
      drawH = h;
      drawW = h * imgRatio;
      dx = x - (drawW - w) / 2;
    } else {
      drawW = w;
      drawH = w / imgRatio;
      dy = y - (drawH - h) / 2;
    }
  }

  // Clip to the slot rectangle so panned/zoomed/rotated photos cannot bleed
  // into adjacent regions of the cover (e.g. spine, back face).
  page.pushOperators(
    pushGraphicsState(),
    rectangle(x, y, w, h),
    clip(),
    endPath(),
  );

  if (rotation && rotation % 360 !== 0) {
    const thetaPdf = -(rotation * Math.PI) / 180;
    const cosT = Math.cos(thetaPdf);
    const sinT = Math.sin(thetaPdf);
    const halfW = drawW / 2;
    const halfH = drawH / 2;
    const cx = dx + halfW;
    const cy = dy + halfH;
    const drawX = cx - halfW * cosT + halfH * sinT;
    const drawY = cy - halfW * sinT - halfH * cosT;
    page.drawImage(img, { x: drawX, y: drawY, width: drawW, height: drawH, rotate: degrees(-rotation) });
  } else {
    page.drawImage(img, { x: dx, y: dy, width: drawW, height: drawH });
  }

  page.pushOperators(popGraphicsState());
}

function drawImageContain(
  page: import("pdf-lib").PDFPage,
  img: PDFImage,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let drawW = w;
  let drawH = h;
  if (imgRatio > boxRatio) {
    drawW = w;
    drawH = w / imgRatio;
  } else {
    drawH = h;
    drawW = h * imgRatio;
  }
  const dx = x + (w - drawW) / 2;
  const dy = y + (h - drawH) / 2;
  page.drawImage(img, { x: dx, y: dy, width: drawW, height: drawH });
}

export async function generateCoverPdf(
  input: CoverPdfInput,
  fetchPhoto?: PhotoFetcher,
): Promise<Uint8Array> {
  const trim = TRIM_SIZES_IN[input.size] || TRIM_SIZES_IN.story;
  const trimW = trim.width * IN_TO_PT;
  const trimH = trim.height * IN_TO_PT;
  const spineW = spineWidthMm(input.pageCount) * MM_TO_PT;
  const bleed = COVER_BLEED_MM * MM_TO_PT;

  const pageW = 2 * trimW + spineW + 2 * bleed;
  const pageH = trimH + 2 * bleed;

  const doc = await PDFDocument.create();
  const page = doc.addPage([pageW, pageH]);
  const fonts = await embedFonts(doc, input.coverFont);

  const bgColor = hexToRgb(input.coverColor);

  // Background fills the entire page including bleed.
  page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(bgColor.r, bgColor.g, bgColor.b) });

  // Spine background (use dedicated spine color if provided).
  const spineBg = hexToRgb(input.spineColor || input.coverColor);
  const spineX = bleed + trimW;
  page.drawRectangle({ x: spineX, y: 0, width: spineW, height: pageH, color: rgb(spineBg.r, spineBg.g, spineBg.b) });

  const frontX = bleed + trimW + spineW;
  const frontY = bleed;

  // Cover photo on front cover. Fetched lazily so the buffer is only alive
  // for the brief moment pdf-lib needs to copy its bytes into the document.
  let coverImg: PDFImage | null = null;
  if (input.coverPhoto && fetchPhoto) {
    const bytes = await fetchPhoto(input.coverPhoto);
    coverImg = await embedImageBytes(doc, bytes);
  }
  if (coverImg) {
    const cpt = input.coverPhotoTransform || null;
    if (input.coverMode === "full") {
      if (cpt && cpt.slotW && cpt.slotH && cpt.scale > 0) {
        // User-controlled framing: apply transform within the front-cover trim
        // rect (matches the studio canvas). Bleed is filled by the cover bg.
        drawImageCover(page, coverImg, frontX, frontY, trimW, trimH, cpt);
      } else {
        // Legacy fallback: extend image into right + top + bottom bleed too.
        drawImageCover(page, coverImg, frontX, 0, trimW + bleed, pageH);
      }
      // dark overlay for text legibility
      page.drawRectangle({ x: frontX, y: 0, width: trimW + bleed, height: pageH, color: rgb(0, 0, 0), opacity: 0.25 });
    } else {
      // Split: photo takes the bottom (1 - titleFrac) of the cover with an
      // inset, mirroring the studio preview's SPLIT_PHOTO_HEIGHT.
      const titleFrac = SPLIT_TITLE_FRAC[input.coverTitleSize || "M"] ?? 0.32;
      const inset = 14;
      const ph = trimH * (1 - titleFrac) - inset * 2;
      const pw = trimW - inset * 2;
      const px = frontX + inset;
      const py = frontY + inset;
      if (cpt && cpt.slotW && cpt.slotH && cpt.scale > 0) {
        // Cover-fit with user-controlled framing (studio uses overflow:hidden).
        drawImageCover(page, coverImg, px, py, pw, ph, cpt);
      } else {
        drawImageContain(page, coverImg, px, py, pw, ph);
      }
    }
  }

  // Title on front cover.
  const titleColor = { r: 1, g: 1, b: 1 };
  const titleSpec = pickFont(fonts, input.coverFont);
  const titleFracForArea = SPLIT_TITLE_FRAC[input.coverTitleSize || "M"] ?? 0.32;
  const titleArea = (input.coverMode === "split" && coverImg)
    ? { y: frontY + trimH * (1 - titleFracForArea), h: trimH * titleFracForArea }
    : { y: frontY, h: trimH };
  const sizeFactor = TITLE_SIZE_FACTOR[input.coverTitleSize || "M"] || 1.0;
  const fontSize = Math.min(trimW, trimH) * 0.075 * sizeFactor;
  const valign = (input.titlePosition === "top")
    ? "top"
    : (input.titlePosition === "bottom")
      ? "bottom"
      : "middle";
  drawTitleCentered(page, input.coverTitle || "", {
    boxX: frontX + 24,
    boxY: titleArea.y,
    boxWidth: trimW - 48,
    boxHeight: titleArea.h,
    font: titleSpec.font,
    fontSize,
    color: titleColor,
    tracking: titleSpec.tracking,
    uppercase: titleSpec.uppercase,
    valign,
  });

  if (input.showYear && input.coverYear) {
    const ySize = fontSize * 0.45;
    const yText = input.coverYear;
    const yWidth = fonts.serif.widthOfTextAtSize(yText, ySize);
    page.drawText(yText, {
      x: frontX + (trimW - yWidth) / 2,
      y: titleArea.y + 16,
      size: ySize,
      font: fonts.serif,
      color: rgb(1, 1, 1),
      opacity: 0.85,
    });
  }

  // Brand mark on back cover.
  const brand = "PIXIBOOKS";
  const brandSize = 8;
  const brandTracking = 2;
  const brandChars = Array.from(brand);
  const brandWidth =
    fonts.sansBold.widthOfTextAtSize(brand, brandSize) + (brandChars.length - 1) * brandTracking;
  let bx = bleed + (trimW - brandWidth) / 2;
  const by = bleed + 24;
  for (const ch of brandChars) {
    page.drawText(ch, {
      x: bx, y: by, size: brandSize, font: fonts.sansBold,
      color: rgb(1, 1, 1), opacity: 0.4,
    });
    bx += fonts.sansBold.widthOfTextAtSize(ch, brandSize) + brandTracking;
  }

  // Stickers — drawn on top of title/photo, in z-order per face. Each unique
  // sticker file is embedded only once even if used multiple times across both
  // faces (pdf-lib supports this transparently via the cache map).
  if (input.stickers && input.stickers.length > 0) {
    const stickerCache = new Map<string, PDFImage>();
    await renderStickers(doc, page, input.stickers, "back", bleed, frontY, trimW, trimH, stickerCache);
    await renderStickers(doc, page, input.stickers, "front", frontX, frontY, trimW, trimH, stickerCache);
  }

  // Spine text — drawn rotated 90°.
  if (input.spineText && spineW > 6) {
    const stColor = hexToRgb(input.spineTextColor || contrastTextColor(input.spineColor || input.coverColor));
    const spineFontSize = Math.min(spineW * 0.55, 14);
    const text = input.spineText;
    const textWidth = fonts.serif.widthOfTextAtSize(text, spineFontSize);
    // Rotate around spine center; place baseline at spine x center.
    const cx = spineX + spineW / 2 + spineFontSize / 3;
    const cy = pageH / 2 - textWidth / 2;
    page.drawText(text, {
      x: cx,
      y: cy,
      size: spineFontSize,
      font: fonts.serif,
      color: rgb(stColor.r, stColor.g, stColor.b),
      rotate: degrees(90),
    });
  }

  return await doc.save();
}
