// Layout types — plain English to match the UI labels shown to the user
export type LayoutType = 
  | "blank"
  | "One Photo"
  | "Full Page"
  | "Side by Side"
  | "Stacked"
  | "Big + Small"
  | "One Big, Two Small"
  | "Four Photos"
  | "6 Photo Grid"
  | "9 Photo Grid";

export interface Photo {
  id: string;
  url: string;
  isPortrait: boolean;
  width?: number;
  height?: number;
  orientation?: "portrait" | "landscape" | "square";
}

export interface PhotoTransform {
  scale: number;
  x: number;
  y: number;
  // Optional: studio slot pixel dimensions when this transform was committed.
  // Used by the print PDF generator to reproduce framing at print resolution.
  slotW?: number;
  slotH?: number;
  // Optional: clockwise rotation in degrees (CSS-style). 0/90/180/270 in
  // practice — toolbar rotates by 90° per click. Rotation pivots around the
  // image's own (post-scale) center, so (x, y) continues to describe the
  // pre-rotation top-left of the scaled image inside the slot.
  rotation?: number;
}

export interface PageSlot {
  layout: LayoutType;
  photoIds: string[];
  transforms?: Record<number, PhotoTransform>; // slotIndex -> transform
}

export interface Spread {
  id: string;
  leftPage: PageSlot;
  rightPage: PageSlot;
}

// Determine orientation from photo data (uses width/height ratio if available, falls back to isPortrait)
function analyzeOrientation(photo: Photo): "portrait" | "landscape" | "square" {
  if (photo.width && photo.height) {
    const ratio = photo.width / photo.height;
    if (ratio > 1.2) return "landscape";
    if (ratio < 0.8) return "portrait";
    return "square";
  }
  // Fallback to the boolean flag set at upload time
  if (photo.orientation) return photo.orientation;
  return photo.isPortrait ? "portrait" : "landscape";
}

// Assign a layout string based on the set of photos going onto one page
function assignLayout(photosForPage: Photo[]): LayoutType {
  const count = photosForPage.length;

  if (count === 0) return "blank";

  if (count === 1) {
    const o = analyzeOrientation(photosForPage[0]);
    // Landscape photos look best full-bleed; portrait / square get a centred single-photo frame
    return o === "landscape" ? "Full Page" : "One Photo";
  }

  if (count === 2) {
    const orientations = photosForPage.map(analyzeOrientation);
    if (orientations.every(o => o === "portrait")) return "Side by Side";
    if (orientations.every(o => o === "landscape")) return "Stacked";
    return "Big + Small";
  }

  if (count === 3) return "One Big, Two Small";

  // count === 4
  return "Four Photos";
}

// Average-based photo distribution as specified
function buildPhotoCounts(totalPhotos: number, totalPages: number): number[] {
  const counts = Array(totalPages).fill(0);
  let remaining = totalPhotos;

  // Give every page at least 1 photo if we can
  for (let i = 0; i < totalPages && remaining > 0; i++) {
    counts[i] = 1;
    remaining--;
  }

  // Distribute the remaining photos across the pages.
  // Jump by 7 (a prime number) to scatter multi-photo layouts throughout the book visually.
  let index = 0;
  while (remaining > 0) {
    if (counts.every(c => c >= 3)) break; // max capacity 3

    if (counts[index] < 3) {
      counts[index]++;
      remaining--;
    }
    index = (index + 7) % totalPages;
  }

  return counts;
}

export function generateSmartSpreads(photos: Photo[], expectedPages: number = 24): Spread[] {
  const spreads: Spread[] = [];
  const maxSpreads = Math.ceil(expectedPages / 2);

  const counts = buildPhotoCounts(photos.length, expectedPages);

  let photoIndex = 0;

  for (let i = 0; i < maxSpreads; i++) {
    const leftPageIdx = i * 2;
    const rightPageIdx = i * 2 + 1;

    const leftCount = counts[leftPageIdx] ?? 0;
    const leftPhotos = photos.slice(photoIndex, photoIndex + leftCount);
    photoIndex += leftCount;

    const rightCount = counts[rightPageIdx] ?? 0;
    const rightPhotos = photos.slice(photoIndex, photoIndex + rightCount);
    photoIndex += rightCount;

    spreads.push({
      id: `spread_${i}`,
      leftPage: { layout: assignLayout(leftPhotos), photoIds: leftPhotos.map(p => p.id) },
      rightPage: { layout: assignLayout(rightPhotos), photoIds: rightPhotos.map(p => p.id) },
    });
  }

  return spreads;
}
