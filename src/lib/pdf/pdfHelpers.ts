import fs from "fs";
import path from "path";
import { PDFFont, PDFPage, rgb, StandardFonts, PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { CROP_MARK_LENGTH_MM, CROP_MARK_STROKE_PT, MM_TO_PT } from "./pdfConstants";
import { COVER_FONTS, CoverFontId } from "@/lib/coverFonts";

export type { CoverFontId };

const PUBLIC_FONT_DIR = path.join(process.cwd(), "public", "fonts");

const customFontBytesCache = new Map<string, Uint8Array>();

function loadCustomFontBytes(fileName: string): Uint8Array {
  const cached = customFontBytesCache.get(fileName);
  if (cached) return cached;
  const bytes = fs.readFileSync(path.join(PUBLIC_FONT_DIR, fileName));
  const arr = new Uint8Array(bytes);
  customFontBytesCache.set(fileName, arr);
  return arr;
}

export interface EmbeddedFonts {
  serif: PDFFont;
  serifItalic: PDFFont;
  serifBold: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  custom: Partial<Record<CoverFontId, PDFFont>>;
}

export async function embedFonts(doc: PDFDocument, only?: CoverFontId): Promise<EmbeddedFonts> {
  doc.registerFontkit(fontkit);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const serifItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Only embed the one custom font the document actually uses. Embedding all of them
  // bloats the PDF AND risks one broken CFF table (e.g., a font with a malformed
  // subset descriptor) crashing the whole save. `subset: false` further avoids the
  // fontkit subset path that throws "RangeError: value out of bounds" on some OTFs.
  const custom: Partial<Record<CoverFontId, PDFFont>> = {};
  const target = only ? COVER_FONTS.find((f) => f.id === only) : null;
  if (target?.fontFile) {
    try {
      const bytes = loadCustomFontBytes(target.fontFile);
      custom[target.id] = await doc.embedFont(bytes, { subset: false });
    } catch (e) {
      // Font file missing, malformed, or fontkit choked: pickFont falls back to a
      // standard PDF font for this id.
      console.warn(`[embedFonts] skipping custom font "${target.id}":`, (e as Error).message);
    }
  }

  return { serif, serifItalic, serifBold, sans, sansBold, custom };
}

export function pickFont(
  fonts: EmbeddedFonts,
  id: CoverFontId
): { font: PDFFont; uppercase: boolean; tracking: number } {
  const customFont = fonts.custom[id];
  if (customFont) {
    switch (id) {
      case "cinzel":
      case "gill_sans":
        return { font: customFont, uppercase: true, tracking: 2 };
      case "garamond":
        return { font: customFont, uppercase: false, tracking: 0.5 };
      case "modern":
      case "aprila_extrabold":
      case "aprila_semibold":
        return { font: customFont, uppercase: false, tracking: 0.5 };
      default:
        return { font: customFont, uppercase: false, tracking: 0 };
    }
  }

  switch (id) {
    case "script":
      return { font: fonts.serifItalic, uppercase: false, tracking: 0 };
    case "modern":
      return { font: fonts.sans, uppercase: false, tracking: 0.5 };
    case "cinzel":
      return { font: fonts.sansBold, uppercase: true, tracking: 2 };
    case "garamond":
      return { font: fonts.serifItalic, uppercase: false, tracking: 0.5 };
    case "elegant":
    default:
      return { font: fonts.serif, uppercase: false, tracking: 0 };
  }
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  const r = parseInt(h.substring(0, 2), 16) / 255;
  const g = parseInt(h.substring(2, 4), 16) / 255;
  const b = parseInt(h.substring(4, 6), 16) / 255;
  return { r: isNaN(r) ? 0 : r, g: isNaN(g) ? 0 : g, b: isNaN(b) ? 0 : b };
}

export function contrastTextColor(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 0.5 ? "#F5EFE6" : "#3E2F2F";
}

// Draw text inside a centered horizontal box, wrapping by words.
export function drawTitleCentered(
  page: PDFPage,
  text: string,
  opts: {
    boxX: number;
    boxY: number;
    boxWidth: number;
    boxHeight: number;
    font: PDFFont;
    fontSize: number;
    color: { r: number; g: number; b: number };
    tracking?: number;
    uppercase?: boolean;
    valign?: "top" | "middle" | "bottom";
    lineHeightFactor?: number;
  }
) {
  const value = (opts.uppercase ? text.toUpperCase() : text) || "";
  const tracking = opts.tracking || 0;
  const lineHeight = opts.fontSize * (opts.lineHeightFactor || 1.2);
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  const measure = (s: string) => opts.font.widthOfTextAtSize(s, opts.fontSize) + Math.max(0, s.length - 1) * tracking;

  for (const w of words) {
    const candidate = cur ? cur + " " + w : w;
    if (measure(candidate) <= opts.boxWidth) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);

  const totalHeight = lines.length * lineHeight;
  const valign = opts.valign || "middle";
  let yStart: number;
  if (valign === "top") yStart = opts.boxY + opts.boxHeight - opts.fontSize;
  else if (valign === "bottom") yStart = opts.boxY + totalHeight - opts.fontSize;
  else yStart = opts.boxY + (opts.boxHeight + totalHeight) / 2 - opts.fontSize;

  const color = rgb(opts.color.r, opts.color.g, opts.color.b);
  for (let i = 0; i < lines.length; i++) {
    const lineWidth = measure(lines[i]);
    const x = opts.boxX + (opts.boxWidth - lineWidth) / 2;
    const y = yStart - i * lineHeight;
    if (tracking > 0) {
      let cx = x;
      const chars = Array.from(lines[i]);
      for (const ch of chars) {
        page.drawText(ch, { x: cx, y, size: opts.fontSize, font: opts.font, color });
        cx += opts.font.widthOfTextAtSize(ch, opts.fontSize) + tracking;
      }
    } else {
      page.drawText(lines[i], { x, y, size: opts.fontSize, font: opts.font, color });
    }
  }
}

export function drawCropMarks(
  page: PDFPage,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number
) {
  const len = CROP_MARK_LENGTH_MM * MM_TO_PT;
  const w = CROP_MARK_STROKE_PT;
  const c = rgb(0, 0, 0);
  const corners: Array<[number, number]> = [
    [trimX, trimY],
    [trimX + trimW, trimY],
    [trimX, trimY + trimH],
    [trimX + trimW, trimY + trimH],
  ];
  for (const [cx, cy] of corners) {
    // outward horizontal mark
    const hxStart = cx === trimX ? cx - len : cx;
    page.drawLine({ start: { x: hxStart, y: cy }, end: { x: hxStart + len, y: cy }, thickness: w, color: c });
    // outward vertical mark
    const vyStart = cy === trimY ? cy - len : cy;
    page.drawLine({ start: { x: cx, y: vyStart }, end: { x: cx, y: vyStart + len }, thickness: w, color: c });
  }
}
