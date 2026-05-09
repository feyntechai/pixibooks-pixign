export const MM_TO_PT = 2.834645669;
export const IN_TO_PT = 72;

export const TRIM_SIZES_IN: Record<string, { width: number; height: number }> = {
  keepsake: { width: 6.25, height: 6.25 },
  story: { width: 9, height: 9 },
  journey: { width: 11.69, height: 8.27 },
};

// Bleed per edge for interior pages (3 mm on each side of the trim).
export const INTERIOR_BLEED_MM = 3;
// Bleed per edge for cover spread (3 mm on each side; task spec is 6 mm total on width / height).
export const COVER_BLEED_MM = 3;

// Crop mark length (mm) and stroke width (pt).
export const CROP_MARK_LENGTH_MM = 5;
export const CROP_MARK_STROKE_PT = 0.25;

// Spine width derived from page count.
// Tunable per-page paper thickness for a typical 150 gsm matte stock.
export const SPINE_MM_PER_PAGE = 0.15;
export const SPINE_MIN_MM = 4;

export function spineWidthMm(pageCount: number): number {
  return Math.max(SPINE_MIN_MM, pageCount * SPINE_MM_PER_PAGE);
}

export function trimSizePts(size: string): { width: number; height: number } {
  const t = TRIM_SIZES_IN[size] || TRIM_SIZES_IN.story;
  return { width: t.width * IN_TO_PT, height: t.height * IN_TO_PT };
}
