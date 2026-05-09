import {
  PDFDocument,
  PDFImage,
  PDFPage,
  rgb,
  pushGraphicsState,
  popGraphicsState,
  rectangle,
  clip,
  endPath,
  degrees,
} from "pdf-lib";
import {
  IN_TO_PT,
  INTERIOR_BLEED_MM,
  MM_TO_PT,
  TRIM_SIZES_IN,
} from "./pdfConstants";
import {
  CoverFontId,
  drawCropMarks,
  drawTitleCentered,
  embedFonts,
  hexToRgb,
  pickFont,
} from "./pdfHelpers";

/** Server-resolvable photo reference. See coverPdf.ts for full semantics. */
export interface PhotoRef {
  sha256?: string;
  photoId?: string;
}

export interface PhotoSlotData {
  ref: PhotoRef | null;
  transform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null;
}

interface PageSlotData {
  layout: string;
  slots: PhotoSlotData[];
}

export interface InteriorPdfInput {
  size: string;
  coverColor: string;
  coverTitle: string;
  /** Title to render on the intro page. Falls back to coverTitle. */
  introTitle?: string;
  coverFont: CoverFontId;
  // Background color for inside pages (defaults to white).
  pageBgColor?: string;
  intro: {
    mode: "none" | "image" | "text";
    text?: string;
    image?: PhotoRef | null;
    imageTransform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null;
  };
  // Pages flattened from spreads, with a photo reference (not bytes) per slot.
  imagePages: PageSlotData[];
}

/** Async fetcher: resolve a `PhotoRef` to image bytes (or null if missing).
 *  Buffers are released as soon as pdf-lib has copied them into the doc. */
export type PhotoFetcher = (ref: PhotoRef) => Promise<Buffer | null>;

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

function drawImageCover(
  page: PDFPage,
  img: PDFImage,
  x: number,
  y: number,
  w: number,
  h: number,
  transform?: { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null
) {
  let dw: number, dh: number, dx: number, dy: number;
  const rotation = transform?.rotation ?? 0;

  if (transform && transform.slotW && transform.slotH && transform.scale > 0) {
    // Print-accurate parity: reproduce the studio's CSS transform inside the PDF slot.
    // Studio: image at natural size scaled by `scale`, top-left translated by (x, y) px
    // inside a (slotW × slotH) container, then rotated about the image's center,
    // then masked with overflow:hidden.
    const ratio = w / transform.slotW; // PDF pt per studio CSS px
    const sPdf = transform.scale * ratio;
    dw = img.width * sPdf;
    dh = img.height * sPdf;
    dx = x + transform.x * ratio;
    // Studio +y is downward in CSS; PDF +y is upward. Flip vertical anchor.
    dy = y + h - (transform.y * ratio + dh);
  } else {
    // Cover-fit fallback when no transform / slot metadata.
    const r = img.width / img.height;
    const br = w / h;
    dw = w; dh = h; dx = x; dy = y;
    if (r > br) { dh = h; dw = h * r; dx = x - (dw - w) / 2; }
    else { dw = w; dh = w / r; dy = y - (dh - h) / 2; }
  }

  // Clip drawing to slot bounds so images cannot overflow neighbouring slots.
  page.pushOperators(
    pushGraphicsState(),
    rectangle(x, y, w, h),
    clip(),
    endPath(),
  );

  if (rotation && rotation % 360 !== 0) {
    // Rotate the image around its own (post-scale) center. CSS rotation is
    // clockwise; pdf-lib's `rotate` is counter-clockwise. Same pivot trick
    // used by the cover sticker renderer.
    const thetaPdf = -(rotation * Math.PI) / 180;
    const cosT = Math.cos(thetaPdf);
    const sinT = Math.sin(thetaPdf);
    const halfW = dw / 2;
    const halfH = dh / 2;
    const cx = dx + halfW;
    const cy = dy + halfH;
    const drawX = cx - halfW * cosT + halfH * sinT;
    const drawY = cy - halfW * sinT - halfH * cosT;
    page.drawImage(img, { x: drawX, y: drawY, width: dw, height: dh, rotate: degrees(-rotation) });
  } else {
    page.drawImage(img, { x: dx, y: dy, width: dw, height: dh });
  }

  page.pushOperators(popGraphicsState());
}

function drawImageContain(page: PDFPage, img: PDFImage, x: number, y: number, w: number, h: number) {
  const r = img.width / img.height;
  const br = w / h;
  let dw = w, dh = h;
  if (r > br) { dw = w; dh = w / r; }
  else { dh = h; dw = h * r; }
  page.drawImage(img, { x: x + (w - dw) / 2, y: y + (h - dh) / 2, width: dw, height: dh });
}

interface SlotRect { x: number; y: number; w: number; h: number; }

function layoutSlots(layout: string, x: number, y: number, w: number, h: number, isJourney: boolean, slotCount: number): SlotRect[] {
  const gap = 2;
  const inset = layout === "Full Page" ? 0 : Math.min(w, h) * 0.05;
  const ix = x + inset, iy = y + inset, iw = w - inset * 2, ih = h - inset * 2;
  switch (layout) {
    case "blank": return [];
    case "One Photo":
    case "Full Page":
      return [{ x: ix, y: iy, w: iw, h: ih }];
    case "Side by Side":
      return [
        { x: ix, y: iy, w: (iw - gap) / 2, h: ih },
        { x: ix + (iw + gap) / 2, y: iy, w: (iw - gap) / 2, h: ih },
      ];
    case "Stacked":
      return [
        { x: ix, y: iy + (ih + gap) / 2, w: iw, h: (ih - gap) / 2 },
        { x: ix, y: iy, w: iw, h: (ih - gap) / 2 },
      ];
    case "Big + Small": {
      const bigH = ih * 0.65;
      const smallH = ih * 0.35 - gap;
      return [
        { x: ix, y: iy + smallH + gap, w: iw, h: bigH },
        { x: ix, y: iy, w: iw, h: smallH },
      ];
    }
    case "One Big, Two Small": {
      const bigW = iw * 0.6;
      const smallW = iw * 0.4 - gap;
      const smallH = (ih - gap) / 2;
      return [
        { x: ix, y: iy, w: bigW, h: ih },
        { x: ix + bigW + gap, y: iy + smallH + gap, w: smallW, h: smallH },
        { x: ix + bigW + gap, y: iy, w: smallW, h: smallH },
      ];
    }
    case "Four Photos": {
      const cw = (iw - gap) / 2;
      const ch = (ih - gap) / 2;
      // Order matches studio: top-left, top-right, bottom-left, bottom-right.
      return [
        { x: ix, y: iy + ch + gap, w: cw, h: ch },
        { x: ix + cw + gap, y: iy + ch + gap, w: cw, h: ch },
        { x: ix, y: iy, w: cw, h: ch },
        { x: ix + cw + gap, y: iy, w: cw, h: ch },
      ];
    }
    case "6 Photo Grid": {
      const cols = isJourney ? 3 : 2;
      const rows = isJourney ? 2 : 3;
      const cw = (iw - gap * (cols - 1)) / cols;
      const ch = (ih - gap * (rows - 1)) / rows;
      const out: SlotRect[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          out.push({ x: ix + c * (cw + gap), y: iy + (rows - 1 - r) * (ch + gap), w: cw, h: ch });
        }
      }
      return out;
    }
    case "9 Photo Grid": {
      const cols = 3, rows = 3;
      const cw = (iw - gap * (cols - 1)) / cols;
      const ch = (ih - gap * (rows - 1)) / rows;
      const out: SlotRect[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          out.push({ x: ix + c * (cw + gap), y: iy + (rows - 1 - r) * (ch + gap), w: cw, h: ch });
        }
      }
      return out;
    }
    default:
      return slotCount > 0 ? [{ x: ix, y: iy, w: iw, h: ih }] : [];
  }
}

export async function generateInteriorPdf(
  input: InteriorPdfInput,
  fetchPhoto?: PhotoFetcher,
): Promise<Uint8Array> {
  const trim = TRIM_SIZES_IN[input.size] || TRIM_SIZES_IN.story;
  const trimW = trim.width * IN_TO_PT;
  const trimH = trim.height * IN_TO_PT;
  const bleed = INTERIOR_BLEED_MM * MM_TO_PT;
  const pageW = trimW + 2 * bleed;
  const pageH = trimH + 2 * bleed;
  const trimX = bleed;
  const trimY = bleed;
  const isJourney = input.size === "journey";

  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc, input.coverFont);
  const pageBg = hexToRgb(input.pageBgColor || "#FFFFFF");
  const titleSpec = pickFont(fonts, input.coverFont);

  const drawBlankPage = () => {
    const p = doc.addPage([pageW, pageH]);
    p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(pageBg.r, pageBg.g, pageBg.b) });
    drawCropMarks(p, trimX, trimY, trimW, trimH);
  };

  // 1. Inside front cover blank.
  drawBlankPage();

  // 2. Intro page (right-hand): title + image OR text.
  {
    const p = doc.addPage([pageW, pageH]);
    const cover = hexToRgb(input.coverColor);
    p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(cover.r, cover.g, cover.b) });
    const titleH = trimH * 0.28;
    const titleY = trimY + trimH - titleH;
    const fontSize = Math.min(trimW, trimH) * 0.07;
    const introTitleText =
      typeof input.introTitle === "string" ? input.introTitle : (input.coverTitle || "");
    drawTitleCentered(p, introTitleText, {
      boxX: trimX + 24,
      boxY: titleY,
      boxWidth: trimW - 48,
      boxHeight: titleH,
      font: titleSpec.font,
      fontSize,
      color: { r: 1, g: 1, b: 1 },
      tracking: titleSpec.tracking,
      uppercase: titleSpec.uppercase,
      valign: "middle",
    });

    const contentY = trimY + 16;
    const contentH = trimH - titleH - 32;
    const contentX = trimX + 24;
    const contentW = trimW - 48;

    if (input.intro.mode === "image" && input.intro.image && fetchPhoto) {
      const bytes = await fetchPhoto(input.intro.image);
      const img = await embedImageBytes(doc, bytes);
      if (img) {
        // Mirror the studio: when the user has framed the intro image with
        // pan/zoom/rotate, reproduce that transform with cover-fit semantics
        // (matches layout-page slots). Falls back to the legacy contain-fit
        // when no transform is recorded — preserves existing books that were
        // saved before the intro image became editable.
        if (input.intro.imageTransform && (input.intro.imageTransform.scale ?? 0) > 0) {
          drawImageCover(p, img, contentX, contentY, contentW, contentH, input.intro.imageTransform);
        } else {
          drawImageContain(p, img, contentX, contentY, contentW, contentH);
        }
      }
    } else if (input.intro.mode === "text" && input.intro.text) {
      const bodySize = Math.min(trimW, trimH) * 0.035;
      drawTitleCentered(p, input.intro.text, {
        boxX: contentX,
        boxY: contentY,
        boxWidth: contentW,
        boxHeight: contentH,
        font: titleSpec.font,
        fontSize: bodySize,
        color: { r: 1, g: 1, b: 1 },
        tracking: 0,
        uppercase: false,
        valign: "middle",
        lineHeightFactor: 1.4,
      });
    }

    drawCropMarks(p, trimX, trimY, trimW, trimH);
  }

  // 3. Image pages.
  for (const page of input.imagePages) {
    const p = doc.addPage([pageW, pageH]);
    p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: rgb(pageBg.r, pageBg.g, pageBg.b) });
    const slotRects = layoutSlots(page.layout, trimX, trimY, trimW, trimH, isJourney, page.slots.length);
    for (let i = 0; i < slotRects.length && i < page.slots.length; i++) {
      const slot = page.slots[i];
      if (!slot?.ref || !fetchPhoto) continue;
      // Sequential fetch: keep at most one image's bytes in memory at a time.
      const bytes = await fetchPhoto(slot.ref);
      const img = await embedImageBytes(doc, bytes);
      if (!img) continue;
      const r = slotRects[i];
      drawImageCover(p, img, r.x, r.y, r.w, r.h, slot.transform);
    }
    drawCropMarks(p, trimX, trimY, trimW, trimH);
  }

  // 4. Blank behind last image page.
  drawBlankPage();
  // 5. Inside back cover blank.
  drawBlankPage();

  return await doc.save();
}
