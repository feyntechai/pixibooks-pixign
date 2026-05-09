"use client";

import { createContext, useContext, useState, ReactNode, useEffect, useCallback, useRef } from "react";
import { useSession } from "@/lib/auth-client";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { Photo, Spread, LayoutType, PhotoTransform, generateSmartSpreads } from "@/lib/AutoFlowEngine";
import { UploadQueue, UploadProgress, PhotoUploadStatus, PhotoStatusUpdate } from "@/lib/uploadQueue";
import { DEFAULT_COVER_COLOR, DEFAULT_TITLE_COLOR } from "@/lib/coverColors";
import { CoverFontId, DEFAULT_COVER_FONT, isCoverFontId } from "@/lib/coverFonts";
import { isHeicFile, photoFromResizedImage, resizeImageFileWithMeta, generateSmallThumbnail } from "@/lib/imageResize";
import { clientLog } from "@/lib/clientLog";

// On phones, doing an unbounded `Promise.all` of canvas decode/resize jobs
// holds N native-resolution bitmaps in memory at the same time and OOMs the
// tab. 2 in flight matches the upload queue's default and is safe.
const INTAKE_RESIZE_CONCURRENCY = 2;

export type BookSaveStatus = "idle" | "saving" | "saved" | "error";

export interface BookSaveState {
  status: BookSaveStatus;
  lastSavedAt: number | null;
  error: string | null;
  /** ISO timestamp returned by /api/books/save — handed to the order
   *  routes so the server can verify the latest save actually persisted
   *  to Drive (not just an older one). */
  revisionToken: string | null;
}

const AUTO_SAVE_DEBOUNCE_MS = 1500;

function newBookId(): string {
  // Server route /api/books/save validates this as a UUID (matches the books.id uuid column),
  // and reuses it as the row's primary key for idempotent upsert.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback for ancient runtimes — RFC 4122 v4 hand-rolled. Not used in modern browsers.
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  const buf = new Uint8Array(16);
  for (let i = 0; i < 16; i++) buf[i] = Math.floor(Math.random() * 256);
  buf[6] = (buf[6] & 0x0f) | 0x40;
  buf[8] = (buf[8] & 0x3f) | 0x80;
  return `${hex(buf[0])}${hex(buf[1])}${hex(buf[2])}${hex(buf[3])}-${hex(buf[4])}${hex(buf[5])}-${hex(buf[6])}${hex(buf[7])}-${hex(buf[8])}${hex(buf[9])}-${hex(buf[10])}${hex(buf[11])}${hex(buf[12])}${hex(buf[13])}${hex(buf[14])}${hex(buf[15])}`;
}

export type BookSize = "keepsake" | "story" | "journey";

export type ThemeVariant = "elegant" | "pastel" | "minimalist";

export const bookSizeConfig: Record<BookSize, { label: string; ratio: number; dimensions: string }> = {
  keepsake: { label: "The Keepsake", ratio: 1, dimensions: "6.25 × 6.25 inch" },
  story:    { label: "The Story",    ratio: 1, dimensions: "9 × 9 inch" },
  journey:  { label: "The Journey",  ratio: 297 / 210, dimensions: "A4 Landscape" },
};

/**
 * One placed sticker on a cover face. All geometry is stored as fractions of
 * the cover face dimensions so the same data renders correctly in the
 * on-screen preview and the full-resolution print PDF.
 *
 *   x, y     center position as a fraction of the cover face (0–1, top-left origin)
 *   width    sticker width as a fraction of the cover face width
 *   rotation rotation in CSS-style degrees (clockwise)
 *   z        relative layer order on this face (higher = on top)
 */
export interface StickerInstance {
  id: string;
  stickerId: string;
  face: "front" | "back";
  x: number;
  y: number;
  width: number;
  rotation: number;
  z: number;
}

export interface BagItem {
  id: string;
  category: string;
  functionName: string;
  size: BookSize;
  pageCount: number;
  price: number;
  coverTitle: string;
  coverColor: string;
  titleColor: string;
  coverFont: CoverFontId;
  coverMode: "split" | "full";
  titlePosition: "top" | "middle" | "bottom";
  coverTitleSize: "XS" | "S" | "M" | "L" | "XL";
  showYear: boolean;
  coverYear: string;
  coverPhotoUrl: string | null;
  // Stable client-side photo id for the cover image. Kept on the bag item so
  // the PDF payload builder can resolve it against the upload-queue hash map
  // even when `coverPhotoUrl` is a non-resolvable blob: URL.
  coverPhotoId: string | null;
  spreads: Spread[];
  photos: Photo[];
  spineText: string;
  weddingFunction: string;
  customFunctionName: string;
  introMode: "none" | "image" | "text";
  introText: string;
  introImageUrl: string | null;
  // See `coverPhotoId` — same purpose for the intro image.
  introImageId: string | null;
  introImageIsPortrait: boolean;
  // Editable intro page title. When `introTitleCustomized` is false, the
  // intro page mirrors `coverTitle` everywhere it's rendered (preview + PDF).
  // The first user edit flips the flag to true and the two titles diverge.
  introTitle: string;
  introTitleCustomized: boolean;
  // Optional pan/zoom/rotate transform for the front-cover photo. Mirrors
  // page-slot transforms; null means "use the legacy auto-fit".
  coverPhotoTransform: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  // Same shape as coverPhotoTransform — pan/zoom/rotate for the intro page
  // image. null means "use the legacy contain-fit fallback".
  introImageTransform: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  stickers: StickerInstance[];
}

interface StudioState {
  onboardingComplete: boolean;
  setOnboardingComplete: (val: boolean) => void;

  // Per-book auto-save state. The current book being edited is keyed by
  // currentBookId; bag items have their own entries keyed by bag item id.
  currentBookId: string;
  bookSaveStates: Record<string, BookSaveState>;
  /**
   * Combined live status for the book currently being edited. Reflects both
   * the auto-save state and any in-flight photo uploads — used to drive the
   * persistent status indicator in the studio.
   */
  currentBookSaveStatus: BookSaveStatus;
  currentBookSaveError: string | null;
  currentBookLastSavedAt: number | null;
  /**
   * Force an immediate save of the currently-edited book. Returns when the
   * save resolves; throws on failure. Used by the Retry action.
   */
  retryCurrentBookSave: () => Promise<void>;
  /**
   * Re-save a specific bag item by id. The book must be loaded into the
   * studio (loadBookFromBag) for this to have data — otherwise it acts on
   * the currently loaded book if ids match. Returns when the save resolves.
   */
  retryBookSave: (bookId: string) => Promise<void>;
  /**
   * Wait for any pending or in-flight auto-save (and the photo upload queue)
   * to settle, then run one more save. Resolves when the current book is
   * fully synced to Drive. Throws on failure.
   */
  flushCurrentBookSave: () => Promise<void>;
  /**
   * Force-sync every book in the bag (and the currently-loaded book) to
   * Drive before payment. Returns:
   *  - `failed`: bag items whose latest save did not succeed (checkout
   *    must block payment if non-empty),
   *  - `revisions`: per-book revisionToken (savedAt ISO) handed to
   *    /api/orders/create so the server can verify the latest save
   *    actually persisted to Drive.
   */
  flushAllBagBooks: () => Promise<{
    failed: { id: string; title: string }[];
    revisions: Record<string, string>;
  }>;

  loadSavedBookFromSession: () => boolean;

  category: string;
  setCategory: (cat: string) => void;
  selectedSize: BookSize;
  setSize: (size: BookSize) => void;
  computedTheme: ThemeVariant;

  photos: Photo[];
  addPhotos: (
    newPhotos: Photo[],
    files?: File[],
    opts?: { insertAtIndex?: number; skipSpreadRegen?: boolean },
    thumbs?: (File | null)[],
  ) => void;
  removePhoto: (id: string) => void;
  uploadProgress: UploadProgress | null;
  /**
   * Stage an arbitrary photo (e.g. cover or intro image) through the same
   * upload queue used for gallery photos. Returns the sha256 hash so callers
   * can later look up the persisted photo row by `(userId, sha256)`.
   * Resolves immediately if the file is already known; never throws.
   */
  stageAuxPhoto: (photoId: string, file: File) => Promise<string | null>;
  /**
   * Canonical intake path for raw user-picked files — resizes each file
   * (max 2400px JPEG q=0.85) with bounded concurrency, derives `Photo`
   * objects from the resize output (no second decode pass), and pipes
   * everything through `addPhotos` + the upload queue. All in-studio
   * upload UIs must use this instead of building `Photo` objects from raw
   * files directly, otherwise mobile devices reintroduce the OOM crashes
   * we are trying to prevent.
   */
  intakeRawFiles: (files: File[]) => Promise<Photo[]>;
  /**
   * Transient toast set by `intakeRawFiles` when one or more user-picked
   * files couldn't be read (today, undecodable HEIC/HEIF). Surfaced by a
   * single `MobileToast` mounted in CreatePage so every intake entry
   * point — onboarding, gallery add, slot add, slot replace — gets the
   * same friendly "couldn't read this photo" feedback without each call
   * site needing its own toast plumbing.
   */
  intakeToast: string | null;
  clearIntakeToast: () => void;
  /**
   * Progress of the in-flight raw-file intake (resize/HEIC decoding).
   * `null` when no intake is running. Additive across overlapping calls so
   * picking a second batch while the first is still decoding shows a
   * combined total. Used by the "Preparing X of Y photos…" prepare bar.
   */
  intakeProgress: { done: number; total: number } | null;
  /**
   * Returns a snapshot of `clientPhotoId -> sha256` for every photo the
   * upload queue has accepted in this session. Used by the PDF download
   * flow to send hashes (instead of base64 image bodies) to the server.
   */
  getPhotoHashSnapshot: () => Record<string, string>;
  /**
   * Wait for any pending/in-flight uploads to drain. Resolves on success,
   * rejects on timeout. Used to gate the Generate-PDF flow so we never send
   * a PDF request while photos are still being uploaded.
   */
  waitForUploads: (timeoutMs?: number) => Promise<void>;
  // Authoritative read of the upload queue's failed state. Use this instead
  // of the `uploadsFailed` boolean below when a value captured before an
  // `await` could be stale (e.g. inside a click handler that calls
  // `waitForUploads` first).
  hasUploadFailures: () => boolean;
  /** True if any photo upload is still pending or in flight. */
  uploadsInFlight: boolean;
  /** True if any photo upload finished in the failed terminal state. */
  uploadsFailed: boolean;
  /**
   * Per-photo upload status (and human-readable failure reason when the
   * status is "failed"). Keyed by client photo id. Populated by the
   * upload queue's status callback and surfaced on each thumbnail.
   */
  photoUploadStatuses: Record<string, { status: PhotoUploadStatus; reason: string | null }>;
  /**
   * Re-enqueue a single failed photo. Used by the per-thumbnail "retry"
   * affordance so the user doesn't have to re-import the whole batch
   * after a transient failure (e.g. a single 500 from the photos route).
   */
  retryPhotoUpload: (photoId: string) => void;

  bookSpreads: Spread[];
  setBookSpreads: React.Dispatch<React.SetStateAction<Spread[]>>;
  updateSpreadLayout: (spreadIndex: number, side: "leftPage" | "rightPage", layout: LayoutType) => void;
  swapPhotoToSlot: (photoId: string, spreadIndex: number, side: "leftPage" | "rightPage", slotIndex: number) => void;
  updatePhotoTransform: (spreadIndex: number, side: "leftPage" | "rightPage", slotIndex: number, transform: PhotoTransform) => void;

  coverTitle: string;
  setCoverTitle: (title: string) => void;
  coverColor: string;
  setCoverColor: (color: string) => void;
  titleColor: string;
  setTitleColor: (color: string) => void;
  coverFont: CoverFontId;
  setCoverFont: (font: CoverFontId) => void;
  showYear: boolean;
  setShowYear: (show: boolean) => void;
  coverYear: string;
  setCoverYear: (year: string) => void;

  spineText: string;
  setSpineText: (text: string) => void;
  spineColor: string;
  spineTextColor: string;

  coverPhoto: Photo | null;
  setCoverPhoto: (p: Photo | null) => void;
  coverMode: "split" | "full";
  setCoverMode: (m: "split" | "full") => void;
  titlePosition: "top" | "middle" | "bottom";
  setTitlePosition: (p: "top" | "middle" | "bottom") => void;
  coverTitleSize: "XS" | "S" | "M" | "L" | "XL";
  setCoverTitleSize: (size: "XS" | "S" | "M" | "L" | "XL") => void;

  currentSpread: number;
  setCurrentSpread: (spread: number) => void;
  pageCount: number;
  setPageCount: (count: number) => void;
  totalPrice: number;
  currentItemPrice: number;
  clearSlot: (spreadIdx: number, side: "leftPage" | "rightPage", slotIdx: number) => void;

  weddingFunction: string;
  setWeddingFunction: (f: string) => void;
  customFunctionName: string;
  setCustomFunctionName: (name: string) => void;
  
  introMode: "none" | "image" | "text";
  setIntroMode: (m: "none" | "image" | "text") => void;
  introText: string;
  setIntroText: (t: string) => void;
  introImage: Photo | null;
  setIntroImage: (p: Photo | null) => void;
  // Editable intro page title. Until the user edits it for the first time
  // (introTitleCustomized=false), the effective title mirrors `coverTitle`.
  introTitle: string;
  introTitleCustomized: boolean;
  // The string that should actually be rendered (mirror or custom).
  effectiveIntroTitle: string;
  // First call flips `introTitleCustomized` to true, breaking the mirror.
  setIntroTitle: (t: string) => void;
  // Re-link the intro title to follow `coverTitle` again.
  resetIntroTitleToCoverTitle: () => void;

  // Pan/zoom/rotate for the front-cover photo (mirrors page-slot transforms).
  coverPhotoTransform: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  setCoverPhotoTransform: (
    t:
      | {
          scale: number;
          x: number;
          y: number;
          slotW?: number;
          slotH?: number;
          rotation?: number;
        }
      | null,
  ) => void;

  // Pan/zoom/rotate for the intro page image (mirrors coverPhotoTransform).
  introImageTransform: {
    scale: number;
    x: number;
    y: number;
    slotW?: number;
    slotH?: number;
    rotation?: number;
  } | null;
  setIntroImageTransform: (
    t:
      | {
          scale: number;
          x: number;
          y: number;
          slotW?: number;
          slotH?: number;
          rotation?: number;
        }
      | null,
  ) => void;
  coverSubview: "cover" | "intro";
  setCoverSubview: (v: "cover" | "intro") => void;

  showCheckout: boolean;
  setShowCheckout: (val: boolean) => void;
  bag: BagItem[];
  addCurrentBookToBag: () => void;
  removeFromBag: (id: string) => void;
  loadBookFromBag: (id: string) => void;
  updateBagItemSpine: (id: string, spineText: string) => void;
  editingBagItemId: string | null;
  resetStudioForNewBook: () => void;

  // Cover stickers — placed on the front and/or back cover faces. See
  // StickerInstance for the geometry model. These operations also drive the
  // existing auto-save flow so changes are persisted to Drive.
  stickers: StickerInstance[];
  addSticker: (stickerId: string, face: "front" | "back") => string;
  updateSticker: (id: string, partial: Partial<Omit<StickerInstance, "id">>) => void;
  removeSticker: (id: string) => void;
  bringStickerForward: (id: string) => void;
  sendStickerBack: (id: string) => void;
}

const StudioContext = createContext<StudioState | undefined>(undefined);

const CATEGORY_THEME_MAP: Record<string, ThemeVariant> = {
  "My Pregnancy Journey": "pastel",
  "Newborn & First Year": "pastel",
  "Childhood Adventures": "pastel",
  "Travel Memories": "minimalist",
  "Birthday Collection": "pastel",
  "Other Special Memories": "minimalist",
  "Wedding/Anniversary": "elegant",
  "Festivals": "pastel",
};

const DEFAULT_CATEGORY_STYLES: Record<string, { color: string, title: string }> = {
  "Wedding": { color: "#F5EDE0", title: "Our Wedding" },
  "Anniversary": { color: "#E2D5F0", title: "Our Anniversary" },
  "Travel": { color: "#C8ECD3", title: "Our Adventures" },
  "Pregnancy": { color: "#FADADD", title: "My Pregnancy" },
  "Family": { color: "#CDE7F5", title: "Family Moments" },
  "Baby's First Year": { color: "#FFF1B8", title: "Baby's First Year" },
  "Birthday": { color: "#FFD9B3", title: "Birthday Memories" },
  "Everyday Magic": { color: "#D9BFE5", title: "Everyday Magic" },
  "Wedding/Anniversary": { color: "#E2D5F0", title: "Our Wedding" },
  "Travel Memories": { color: "#C8ECD3", title: "Our Adventures" },
  "Newborn & First Year": { color: "#FADADD", title: "Baby's First Year" },
  "My Pregnancy Journey": { color: "#FADADD", title: "My Pregnancy" },
  "Childhood Adventures": { color: "#FFF1B8", title: "Childhood Adventures" },
  "Birthday Collection": { color: "#FFD9B3", title: "Birthday Memories" },
  "Festivals": { color: "#FFC4B5", title: "Festive Joy" },
  "Other Special Memories": { color: "#F5EDE0", title: "Special Memories" },
};

function getContrastTextColor(hex: string): string {
  const color = hex.charAt(0) === '#' ? hex.substring(1, 7) : hex;
  const r = parseInt(color.substring(0, 2), 16) || 0;
  const g = parseInt(color.substring(2, 4), 16) || 0;
  const b = parseInt(color.substring(4, 6), 16) || 0;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 128 ? "#F5EFE6" : "#3E2F2F";
}

const BAG_STORAGE_KEY = "pixibooks_bag";
// Per-book save state mirror — keyed by book id (bag item id or current draft id).
// Exported so other surfaces (e.g. /my-books) can read the same status without
// having to mount the StudioProvider. See `loadSaveStatesFromStorage`.
export const SAVE_STATES_STORAGE_KEY = "pixibooks_save_states";
// 7 days. Long enough to cover a user coming back to finish a draft after a
// few days, short enough that stale entries can't grow unbounded.
const SAVE_STATES_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Window during which a persisted "saving" status is still treated as in
// flight on rehydrate. Beyond this, the save was almost certainly interrupted
// (tab closed, device sleep, network drop), so we downgrade to "idle" to
// avoid pinning the UI on a stuck spinner forever.
const SAVING_FRESHNESS_MS = 60 * 1000;

interface PersistedSaveState {
  status: BookSaveStatus;
  lastSavedAt: number | null;
  revisionToken: string | null;
  persistedAt: number;
}

/**
 * Read the persisted save-state map from localStorage. Used both by the
 * provider on mount (to rehydrate the in-memory map) and by /my-books (to
 * render badges before the next auto-save fires). Drops entries past TTL.
 */
export function loadSaveStatesFromStorage(): Record<string, BookSaveState> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SAVE_STATES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, PersistedSaveState>;
    const now = Date.now();
    const out: Record<string, BookSaveState> = {};
    for (const [id, v] of Object.entries(parsed || {})) {
      if (!v || typeof v !== "object") continue;
      if (typeof v.persistedAt === "number" && now - v.persistedAt > SAVE_STATES_TTL_MS) continue;
      // Restore "saving" only when it was persisted very recently — that
      // covers the "user reloads while a save is mid-flight" case so the
      // /my-books badge can correctly read "Saving…". Older "saving"
      // entries are downgraded to "idle" because the save almost certainly
      // never completed (tab closed, sleep, network drop) and we don't
      // want a permanently stuck spinner.
      const rawStatus = (v.status as BookSaveStatus | undefined) || "idle";
      const persistedAt = typeof v.persistedAt === "number" ? v.persistedAt : 0;
      const savingIsFresh =
        rawStatus === "saving" && now - persistedAt <= SAVING_FRESHNESS_MS;
      const status: BookSaveStatus =
        rawStatus === "saving" && !savingIsFresh ? "idle" : rawStatus;
      out[id] = {
        status,
        lastSavedAt: typeof v.lastSavedAt === "number" ? v.lastSavedAt : null,
        // Never restore error blobs from storage — only the status label.
        error: null,
        revisionToken: typeof v.revisionToken === "string" ? v.revisionToken : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function saveSaveStatesToStorage(
  states: Record<string, BookSaveState>,
  validIds: Set<string>,
) {
  if (typeof window === "undefined") return;
  try {
    const now = Date.now();
    const out: Record<string, PersistedSaveState> = {};
    for (const [id, v] of Object.entries(states)) {
      if (!validIds.has(id)) continue;
      out[id] = {
        status: v.status,
        lastSavedAt: v.lastSavedAt,
        revisionToken: v.revisionToken,
        persistedAt: now,
      };
    }
    localStorage.setItem(SAVE_STATES_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // quota exceeded or other storage error — silently ignore
  }
}

function loadBagFromStorage(): BagItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(BAG_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as BagItem[];
  } catch {
    return [];
  }
}

function saveBagToStorage(bag: BagItem[]) {
  if (typeof window === "undefined") return;
  try {
    const serializable = bag.map(item => ({
      ...item,
      coverPhotoUrl: item.coverPhotoUrl && item.coverPhotoUrl.startsWith("blob:") ? null : item.coverPhotoUrl,
      photos: item.photos.map(p => ({ ...p, url: p.url.startsWith("blob:") ? "" : p.url })),
    }));
    localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // quota exceeded or other storage error — silently ignore
  }
}

export const StudioProvider = ({ children }: { children: ReactNode }) => {
  const { data: session } = useSession();
  const isAuthed = !!session?.user;

  const [onboardingComplete, setOnboardingComplete] = useState(false);

  const [category, setCategoryState] = useState("Everyday Magic");
  const [selectedSize, setSize] = useState<BookSize>("story");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [bookSpreads, setBookSpreads] = useState<Spread[]>([]);

  const [coverTitle, setCoverTitle] = useState("");
  const [coverColor, setCoverColor] = useState(DEFAULT_COVER_COLOR);
  const [titleColor, setTitleColor] = useState(DEFAULT_TITLE_COLOR);
  const [coverFont, setCoverFont] = useState<CoverFontId>(DEFAULT_COVER_FONT);
  const [showYear, setShowYear] = useState(false);
  const [coverYear, setCoverYear] = useState(new Date().getFullYear().toString());

  const [spineText, setSpineText] = useState("");
  const spineColor = coverColor;
  const spineTextColor = getContrastTextColor(spineColor);

  const [currentSpread, setCurrentSpread] = useState(1);
  const [pageCount, setPageCountRaw] = useState(24);

  const setPageCount = (count: number) => {
    setPageCountRaw(count);
    const newSpreadCount = Math.ceil(count / 2);
    setBookSpreads(prev => {
      if (prev.length < newSpreadCount) {
        const extended = [...prev];
        for (let i = prev.length; i < newSpreadCount; i++) {
          extended.push({
            id: `spread_${i}`,
            leftPage: { layout: 'blank', photoIds: [] },
            rightPage: { layout: 'blank', photoIds: [] },
          });
        }
        return extended;
      } else if (prev.length > newSpreadCount) {
        return prev.slice(0, newSpreadCount);
      }
      return prev;
    });
    setCurrentSpread(prev => Math.min(prev, newSpreadCount));
  };

  const [coverPhoto, setCoverPhoto] = useState<Photo | null>(null);
  const [coverMode, setCoverMode] = useState<"split" | "full">("split");
  const [titlePosition, setTitlePosition] = useState<"top" | "middle" | "bottom">("middle");
  const [coverTitleSize, setCoverTitleSize] = useState<"XS" | "S" | "M" | "L" | "XL">("M");

  const [weddingFunction, setWeddingFunction] = useState("None");
  const [customFunctionName, setCustomFunctionName] = useState("");
  const [introMode, setIntroMode] = useState<"none" | "image" | "text">("none");
  const [introText, setIntroText] = useState("");
  const [introImage, setIntroImage] = useState<Photo | null>(null);
  const [introTitle, setIntroTitleState] = useState("");
  const [introTitleCustomized, setIntroTitleCustomized] = useState(false);
  const [coverPhotoTransform, setCoverPhotoTransform] = useState<
    { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null
  >(null);
  const [introImageTransform, setIntroImageTransform] = useState<
    { scale: number; x: number; y: number; slotW?: number; slotH?: number; rotation?: number } | null
  >(null);

  const setIntroTitle = useCallback((t: string) => {
    setIntroTitleState(t);
    setIntroTitleCustomized(true);
  }, []);
  const resetIntroTitleToCoverTitle = useCallback(() => {
    setIntroTitleState("");
    setIntroTitleCustomized(false);
  }, []);
  const effectiveIntroTitle = introTitleCustomized ? introTitle : coverTitle;
  const [coverSubview, setCoverSubview] = useState<"cover" | "intro">("cover");
  const [showCheckout, setShowCheckout] = useState(false);
  const [bag, setBag] = useState<BagItem[]>([]);
  const [editingBagItemId, setEditingBagItemId] = useState<string | null>(null);
  const [stickers, setStickers] = useState<StickerInstance[]>([]);

  // Stable id for the book currently loaded in the studio. Reset on new book,
  // overwritten when loading from bag. We use this (not editingBagItemId) as
  // the Drive folder key so a single editing session never spawns multiple
  // folders, and so a new draft can also be auto-saved before it's in the bag.
  const [currentBookId, setCurrentBookId] = useState<string>(() => newBookId());

  // Per-book save state map. Keys: bag item ids and the in-flight currentBookId.
  // Initialized synchronously from localStorage so the first paint of /create,
  // the bag, and the studio shows the correct status immediately on reload.
  const [bookSaveStates, setBookSaveStates] = useState<Record<string, BookSaveState>>(
    () => loadSaveStatesFromStorage(),
  );

  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [photoUploadStatuses, setPhotoUploadStatuses] = useState<
    Record<string, { status: PhotoUploadStatus; reason: string | null }>
  >({});
  const uploadQueueRef = useRef<UploadQueue | null>(null);
  // Single browser supabase client used by the upload queue to refresh the
  // session when a /api/photos/stage call comes back 401. Created lazily so
  // SSR doesn't try to instantiate it.
  const supabaseRef = useRef<ReturnType<typeof createSupabaseBrowserClient> | null>(null);
  // Tracks every blob: URL minted in this provider so we can revoke them on
  // unmount. Each unrevoked blob URL pins its decoded bitmap in memory — at
  // 24 high-res photos that's enough to push iOS Safari past its tab-kill
  // threshold and force a hard reload that lands on the onboarding modal.
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const trackBlobUrl = useCallback((url: string | null | undefined) => {
    if (url && url.startsWith("blob:")) blobUrlsRef.current.add(url);
  }, []);
  const photoHashMapRef = useRef<Map<string, string>>(new Map());
  const hashMapInitialized = useRef(false);
  if (!hashMapInitialized.current && typeof window !== "undefined") {
    hashMapInitialized.current = true;
    try {
      const stored = sessionStorage.getItem("pixibooks_photo_hashes");
      if (stored) {
        photoHashMapRef.current = new Map(JSON.parse(stored));
      }
    } catch {}
  }
  const bagInitialized = useRef(false);

  const persistHashMap = useCallback(() => {
    try {
      const entries = Array.from(photoHashMapRef.current.entries());
      sessionStorage.setItem("pixibooks_photo_hashes", JSON.stringify(entries));
    } catch {}
  }, []);

  // Coalesce per-photo status callbacks across a 100ms window. The upload
  // queue can fire pending → uploading → done in rapid succession for each
  // of 60+ photos; without batching, every transition triggered a setState
  // that re-rendered the full studio tree, and the cumulative React work
  // was a primary contributor to the mobile-Safari OOM kill the user hit.
  const pendingStatusUpdatesRef = useRef<PhotoStatusUpdate[]>([]);
  const statusFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushStatusUpdates = useCallback(() => {
    statusFlushTimerRef.current = null;
    const updates = pendingStatusUpdatesRef.current;
    if (updates.length === 0) return;
    pendingStatusUpdatesRef.current = [];
    // Surface anything noteworthy (failures, completions) in the diagnostic
    // log so /logs can show the full upload timeline. Don't log every
    // pending→uploading transition — that would be very chatty for a 60-
    // photo batch — but emit one event per terminal state.
    for (const u of updates) {
      if (u.status === "done") {
        clientLog("upload.done", "photo upload ok", { ref: u.hash.slice(0, 12) });
      } else if (u.status === "failed") {
        clientLog("upload.fail", u.failureReason || "upload failed", { ref: u.hash.slice(0, 12), extra: { reason: u.failureReason } });
      }
    }
    setPhotoUploadStatuses(prev => {
      let next = prev;
      let changed = false;
      for (const u of updates) {
        const existing = next[u.photoId];
        if (existing && existing.status === u.status && existing.reason === u.failureReason) continue;
        if (!changed) { next = { ...prev }; changed = true; }
        next[u.photoId] = { status: u.status, reason: u.failureReason };
      }
      return changed ? next : prev;
    });
  }, []);

  if (!uploadQueueRef.current) {
    uploadQueueRef.current = new UploadQueue();
    uploadQueueRef.current.setProgressCallback((p) => {
      setUploadProgress(p.total > 0 ? p : null);
    });
    uploadQueueRef.current.setPhotoStatusCallback((update) => {
      pendingStatusUpdatesRef.current.push(update);
      if (statusFlushTimerRef.current === null) {
        statusFlushTimerRef.current = setTimeout(flushStatusUpdates, 100);
      }
    });
    // Wire up the session refresh path so a 401 from /api/photos/stage
    // (mid-queue auth expiry) gets one free retry against a fresh session
    // before the item is marked failed. Returns false when the user is
    // truly signed out so the queue stops hammering the server.
    uploadQueueRef.current.setSessionRefresh(async () => {
      try {
        if (typeof window === "undefined") return false;
        if (!supabaseRef.current) supabaseRef.current = createSupabaseBrowserClient();
        const { data, error } = await supabaseRef.current.auth.refreshSession();
        if (error || !data.session) return false;
        return true;
      } catch {
        return false;
      }
    });
  }

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (uploadQueueRef.current?.hasInProgress()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // Revoke every tracked blob URL when the studio provider unmounts (i.e.
  // user navigates away from /create). Without this, Safari keeps each
  // photo's decoded bitmap alive until the underlying File is GC'd —
  // which it can't be while React state still references the Photo
  // objects, leading to cumulative memory pressure across sessions.
  useEffect(() => {
    const tracked = blobUrlsRef.current;
    return () => {
      tracked.forEach((url) => {
        try { URL.revokeObjectURL(url); } catch { /* best-effort */ }
      });
      tracked.clear();
    };
  }, []);

  useEffect(() => {
    const onOnline = () => {
      uploadQueueRef.current?.retryFailed();
    };
    // Tab returning to the foreground / window regaining focus: re-kick
    // the queue. Mobile browsers (especially iOS Safari) routinely freeze
    // in-flight fetches when the tab is backgrounded — those promises
    // never resolve and the queued items would otherwise stay stuck in
    // "uploading" forever. `kick()` downgrades zombie items back to
    // pending and pumps fresh workers.
    const onVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      uploadQueueRef.current?.kick();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/photos/staged")
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!cancelled && data?.hashes) {
          uploadQueueRef.current?.setPreloadedHashes(data.hashes);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!bagInitialized.current) {
      bagInitialized.current = true;
      const stored = loadBagFromStorage();
      if (stored.length > 0) setBag(stored);
    }
  }, []);

  useEffect(() => {
    if (bagInitialized.current) {
      saveBagToStorage(bag);
    }
  }, [bag]);

  // Mirror bookSaveStates -> localStorage. Only persist entries for ids the
  // user could still meaningfully come back to: every bag item, plus the
  // currently-loaded draft. Anything else (e.g. a stale draft id whose bag
  // item was removed) is evicted on the next write so storage stays bounded.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const valid = new Set<string>();
    valid.add(currentBookId);
    for (const item of bag) valid.add(item.id);
    saveSaveStatesToStorage(bookSaveStates, valid);
  }, [bookSaveStates, bag, currentBookId]);

  const setCategory = (cat: string) => {
    setCategoryState(cat);
    const defaults = DEFAULT_CATEGORY_STYLES[cat];
    if (defaults) {
      setCoverColor(defaults.color);
      setCoverTitle(defaults.title);
    }
  };

  const computedTheme = CATEGORY_THEME_MAP[category] || "minimalist";

  const basePrices = {
    keepsake: 2000,
    story: 2800,
    journey: 3600,
  };

  const extraPages = Math.max(0, pageCount - 24);
  const PRICE_PER_EXTRA_SET: Record<BookSize, number> = {
    keepsake: 100,
    story: 150,
    journey: 200,
  };
  const pricePerExtraSet = PRICE_PER_EXTRA_SET[selectedSize];
  const currentItemPrice = basePrices[selectedSize] + (extraPages / 4) * pricePerExtraSet;

  const bagTotal = bag.reduce((sum, item) => sum + item.price, 0);
  const totalPrice = bagTotal + currentItemPrice;

  // ─── Auto-save controller ────────────────────────────────────────────────
  //
  // Replaces the old manual "Save" button. The controller debounces layout
  // changes, coalesces overlapping requests, and exposes per-book status so
  // the UI can render Saving / Saved / Save failed.
  //
  // We always read the latest book state via a ref instead of capturing it
  // in a useCallback dependency list — that way the save effect has stable
  // identity and we don't re-trigger save loops just because a callback
  // changed identity.

  const liveBookRef = useRef({
    currentBookId,
    isAuthed,
    category,
    selectedSize,
    pageCount,
    coverTitle,
    coverColor,
    titleColor,
    coverFont,
    coverMode,
    titlePosition,
    coverTitleSize,
    showYear,
    coverYear,
    spineText,
    weddingFunction,
    customFunctionName,
    spreads: bookSpreads,
    photos,
    coverPhoto,
    coverPhotoTransform,
    introMode,
    introText,
    introImage,
    introImageTransform,
    introTitle,
    introTitleCustomized,
    stickers,
  });
  liveBookRef.current = {
    currentBookId,
    isAuthed,
    category,
    selectedSize,
    pageCount,
    coverTitle,
    coverColor,
    titleColor,
    coverFont,
    coverMode,
    titlePosition,
    coverTitleSize,
    showYear,
    coverYear,
    spineText,
    weddingFunction,
    customFunctionName,
    spreads: bookSpreads,
    photos,
    coverPhoto,
    coverPhotoTransform,
    introMode,
    introText,
    introImage,
    introImageTransform,
    introTitle,
    introTitleCustomized,
    stickers,
  };

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<string | null> | null>(null);
  const pendingRef = useRef(false);

  const updateBookSaveState = useCallback(
    (bookId: string, partial: Partial<BookSaveState>) => {
      setBookSaveStates(prev => {
        const previous: BookSaveState = prev[bookId] || {
          status: "idle",
          lastSavedAt: null,
          error: null,
          revisionToken: null,
        };
        return { ...prev, [bookId]: { ...previous, ...partial } };
      });
    },
    [],
  );

  const performSave = useCallback(async (): Promise<string | null> => {
    const live = liveBookRef.current;
    if (!live.isAuthed) return null;

    const bookId = live.currentBookId;
    updateBookSaveState(bookId, { status: "saving", error: null });

    try {
      const hasCoverPhoto = live.coverPhoto?.url ? true : false;
      const coverPhotoId = live.coverPhoto?.id || null;

      const stagedHashMap: Record<string, string> = {};
      for (const photo of live.photos) {
        const hash = photoHashMapRef.current.get(photo.id);
        if (hash && uploadQueueRef.current?.isHashDone(hash)) {
          stagedHashMap[`${photo.id}.jpg`] = hash;
        }
      }
      if (live.coverPhoto?.id) {
        const coverHash = photoHashMapRef.current.get(live.coverPhoto.id);
        if (coverHash && uploadQueueRef.current?.isHashDone(coverHash)) {
          stagedHashMap[`cover_${live.coverPhoto.id}.jpg`] = coverHash;
        }
      }

      const bookData = {
        id: bookId,
        category: live.category,
        size: live.selectedSize,
        pageCount: live.pageCount,
        coverTitle: live.coverTitle || "My Book",
        coverColor: live.coverColor,
        titleColor: live.titleColor,
        coverFont: live.coverFont,
        coverMode: live.coverMode,
        titlePosition: live.titlePosition,
        coverTitleSize: live.coverTitleSize,
        showYear: live.showYear,
        coverYear: live.coverYear,
        spineText: live.spineText,
        weddingFunction: live.weddingFunction,
        customFunctionName: live.customFunctionName,
        spreads: live.spreads,
        photoIds: live.photos.map(p => p.id),
        hasCoverPhoto,
        coverPhotoId,
        coverPhotoIsPortrait: live.coverPhoto?.isPortrait || false,
        introMode: live.introMode,
        introText: live.introText,
        introTitle: live.introTitle,
        introTitleCustomized: live.introTitleCustomized,
        introImageId: live.introImage?.id || null,
        introImageIsPortrait: live.introImage?.isPortrait || false,
        introImageTransform: live.introImageTransform,
        coverPhotoTransform: live.coverPhotoTransform,
        stickers: live.stickers,
        stagedHashes: stagedHashMap,
      };

      const formData = new FormData();
      formData.append("bookData", JSON.stringify(bookData));

      for (const photo of live.photos) {
        if (stagedHashMap[`${photo.id}.jpg`]) continue;
        if (photo.url && photo.url.startsWith("blob:")) {
          try {
            const response = await fetch(photo.url);
            const blob = await response.blob();
            formData.append("photos", blob, `${photo.id}.jpg`);
          } catch {
            // best effort — re-fetch may fail if the blob URL was revoked.
          }
        }
      }

      if (live.coverPhoto?.url && live.coverPhoto.url.startsWith("blob:")) {
        if (!stagedHashMap[`cover_${live.coverPhoto.id}.jpg`]) {
          try {
            const response = await fetch(live.coverPhoto.url);
            const blob = await response.blob();
            formData.append("photos", blob, `cover_${live.coverPhoto.id}.jpg`);
          } catch {
            // ignore
          }
        }
      }

      if (live.introImage?.url && (live.introImage.url.startsWith("blob:") || live.introImage.url.startsWith("data:"))) {
        if (!stagedHashMap[`intro_${live.introImage.id}.jpg`]) {
          try {
            const response = await fetch(live.introImage.url);
            const blob = await response.blob();
            formData.append("photos", blob, `intro_${live.introImage.id}.jpg`);
          } catch {
            // ignore
          }
        }
      }

      const saveStart = Date.now();
      let blobAttachCount = 0;
      try {
        formData.forEach((v, k) => { if (k === "photos") blobAttachCount++; });
      } catch { /* noop */ }
      clientLog("save.client.fetch.start", `POST /api/books/save (${blobAttachCount} blobs)`, { ref: bookId.slice(0, 12) });
      let res: Response;
      try {
        res = await fetch("/api/books/save", { method: "POST", body: formData });
      } catch (networkErr) {
        const errMsg = networkErr instanceof Error ? networkErr.message : String(networkErr);
        console.error("[studio.save] network error reaching /api/books/save", { bookId, error: errMsg });
        clientLog("save.client.fetch.netfail", errMsg, { ref: bookId.slice(0, 12), extra: { elapsedMs: Date.now() - saveStart } });
        throw new Error("Couldn't reach the server — check your connection and retry.");
      }
      clientLog("save.client.fetch.response", `HTTP ${res.status}`, { ref: bookId.slice(0, 12), extra: { elapsedMs: Date.now() - saveStart, status: res.status } });
      if (!res.ok) {
        if (res.status === 401) {
          // Not signed in — silently ignore so the indicator returns to idle.
          updateBookSaveState(bookId, { status: "idle", error: null });
          return null;
        }
        const errData = await res.json().catch(() => ({ error: "" }));
        console.error("[studio.save] save failed", {
          bookId,
          status: res.status,
          serverError: errData.error || null,
        });
        if (res.status === 503) {
          throw new Error("Cloud storage isn't reachable on the server right now.");
        }
        throw new Error(errData.error || `Save failed (HTTP ${res.status})`);
      }

      // Capture the revisionToken (savedAt ISO timestamp) returned by the
      // server so the order routes can verify the latest save persisted.
      const okData = await res.json().catch(() => ({} as { revisionToken?: string }));
      const revisionToken =
        typeof okData.revisionToken === "string" ? okData.revisionToken : null;

      updateBookSaveState(bookId, {
        status: "saved",
        lastSavedAt: Date.now(),
        error: null,
        revisionToken,
      });
      return revisionToken;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save to Drive";
      updateBookSaveState(bookId, { status: "error", error: message });
      throw err;
    }
  }, [updateBookSaveState]);

  const runSaveCycle = useCallback(async (): Promise<string | null> => {
    if (inFlightRef.current) {
      // a save is already running; mark another pass as needed and chain
      pendingRef.current = true;
      try {
        await inFlightRef.current;
      } catch {
        // swallow — caller of runSaveCycle handles errors via state
      }
      // the trailing pass is scheduled by the in-flight save's finally block
      // — but if we're already chained, just trigger a fresh run
      if (pendingRef.current) {
        pendingRef.current = false;
        return runSaveCycle();
      }
      return null;
    }

    pendingRef.current = false;
    const p = performSave().finally(() => {
      inFlightRef.current = null;
      if (pendingRef.current) {
        pendingRef.current = false;
        // Schedule another save without blocking the original caller.
        scheduleAutoSaveRef.current?.(0);
      }
    });
    inFlightRef.current = p;
    return p;
  }, [performSave]);

  const scheduleAutoSaveRef = useRef<((delay?: number) => void) | null>(null);

  const scheduleAutoSave = useCallback(
    (delay: number = AUTO_SAVE_DEBOUNCE_MS) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        if (inFlightRef.current) {
          // already running; mark trailing pass and let the chain handle it
          pendingRef.current = true;
          return;
        }
        runSaveCycle().catch(() => {
          // errors are reflected in bookSaveStates; nothing else to do here.
        });
      }, Math.max(0, delay));
    },
    [runSaveCycle],
  );

  scheduleAutoSaveRef.current = scheduleAutoSave;

  // Debounced auto-save: any meaningful change to book content triggers a
  // debounced save. We start the moment the user begins customizing —
  // adding photos, building layouts, OR editing text/title/spine — so
  // text-only edits aren't lost while waiting for a media upload.
  useEffect(() => {
    if (!isAuthed) return;
    const hasContent =
      photos.length > 0 ||
      !!coverPhoto ||
      !!introImage ||
      bookSpreads.length > 0 ||
      stickers.length > 0 ||
      (coverTitle && coverTitle.trim().length > 0) ||
      (spineText && spineText.trim().length > 0) ||
      (introMode !== "none" && introText && introText.trim().length > 0);
    if (!hasContent) return;
    scheduleAutoSave();
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [
    isAuthed, scheduleAutoSave,
    currentBookId, category, selectedSize, pageCount, coverTitle, coverColor,
    coverFont, coverMode, titlePosition, coverTitleSize, showYear, coverYear,
    spineText, weddingFunction, customFunctionName, bookSpreads, photos,
    coverPhoto, coverPhotoTransform, introMode, introText, introImage,
    introImageTransform, introTitle, introTitleCustomized, stickers,
  ]);

  // When background photo uploads finish, re-save so the photo-manifest in
  // Drive switches over to the staged hashes (avoids re-uploading blobs).
  const lastUploadDoneRef = useRef(0);
  useEffect(() => {
    if (!isAuthed) return;
    const done = uploadProgress?.done ?? 0;
    const inProgress = (uploadProgress?.uploading ?? 0) + (uploadProgress?.pending ?? 0);
    if (done > lastUploadDoneRef.current && inProgress === 0) {
      lastUploadDoneRef.current = done;
      scheduleAutoSave(300);
    } else if (done > lastUploadDoneRef.current) {
      lastUploadDoneRef.current = done;
    }
  }, [isAuthed, uploadProgress, scheduleAutoSave]);

  const flushCurrentBookSave = useCallback(async (): Promise<void> => {
    // 1) Wait for in-flight uploads (best effort — failed ones stay failed)
    try {
      await uploadQueueRef.current?.waitForCompletion(60_000);
    } catch {
      // upload queue timed out — surface as a save error below
      updateBookSaveState(liveBookRef.current.currentBookId, {
        status: "error",
        error: "Photos are taking too long to upload. Please retry.",
      });
      throw new Error("Photo upload timed out");
    }
    // 2) Cancel any pending debounce — we want to flush right now
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    // 3) Wait for the in-flight save (if any) to finish
    if (inFlightRef.current) {
      try { await inFlightRef.current; } catch { /* surfaced via state */ }
    }
    // 4) Run one final synchronous save so the latest layout is on Drive
    await runSaveCycle();
  }, [runSaveCycle, updateBookSaveState]);

  const retryCurrentBookSave = useCallback(async (): Promise<void> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await runSaveCycle();
  }, [runSaveCycle]);

  const retryBookSave = useCallback(async (bookId: string): Promise<void> => {
    if (bookId === liveBookRef.current.currentBookId) {
      await retryCurrentBookSave();
      return;
    }
    // The book isn't currently loaded in the studio — load it from the bag,
    // then save. We can't load + save synchronously inside a stable callback
    // because loadBookFromBag relies on React state. Surface a clearer hint.
    updateBookSaveState(bookId, {
      status: "error",
      error: "Open this book to retry the save.",
    });
  }, [retryCurrentBookSave, updateBookSaveState]);

  // Combine save state + upload activity into the user-facing status.
  const currentSaveState = bookSaveStates[currentBookId];
  const uploadInProgress =
    !!uploadProgress && (uploadProgress.uploading > 0 || uploadProgress.pending > 0);
  const uploadFailed = !!uploadProgress && uploadProgress.failed > 0;

  let currentBookSaveStatus: BookSaveStatus;
  let currentBookSaveError: string | null = currentSaveState?.error ?? null;
  if (currentSaveState?.status === "error" || uploadFailed) {
    currentBookSaveStatus = "error";
    if (!currentBookSaveError && uploadFailed) {
      currentBookSaveError = "Some photos didn't upload. Please retry.";
    }
  } else if (currentSaveState?.status === "saving" || uploadInProgress) {
    currentBookSaveStatus = "saving";
  } else if (currentSaveState?.status === "saved") {
    currentBookSaveStatus = "saved";
  } else {
    currentBookSaveStatus = "idle";
  }
  const currentBookLastSavedAt = currentSaveState?.lastSavedAt ?? null;

  // Refs that follow `bag` and `bookSaveStates` so flushAllBagBooks (a stable
  // callback used by checkout) always sees the latest values without needing
  // to be recreated on every change.
  const bagRef = useRef<BagItem[]>([]);
  const bookSaveStatesRef = useRef<Record<string, BookSaveState>>({});
  bagRef.current = bag;
  bookSaveStatesRef.current = bookSaveStates;

  // Save a single bag item directly to Drive. Uses the cached photo hashes
  // (built up by the upload queue while photos were being added) so we don't
  // need the original File objects — the save endpoint will merge our
  // bookData + stagedHashes with the existing photo-manifest.json in Drive.
  // This is what `flushAllBagBooks` uses to guarantee every bag item is
  // synced before payment, even bag items the user hasn't re-opened.
  // Returns the server-issued revisionToken (savedAt ISO timestamp).
  const saveBagItemDirect = useCallback(async (item: BagItem): Promise<string | null> => {
    const stagedHashMap: Record<string, string> = {};
    for (const p of item.photos) {
      const h = photoHashMapRef.current.get(p.id);
      if (h && uploadQueueRef.current?.isHashDone(h)) {
        stagedHashMap[`${p.id}.jpg`] = h;
      }
    }

    const bookData = {
      id: item.id,
      category: item.category,
      size: item.size,
      pageCount: item.pageCount,
      coverTitle: item.coverTitle || "My Book",
      coverColor: item.coverColor,
      titleColor: item.titleColor || DEFAULT_TITLE_COLOR,
      coverFont: item.coverFont,
      coverMode: item.coverMode,
      titlePosition: item.titlePosition,
      coverTitleSize: item.coverTitleSize,
      showYear: item.showYear,
      coverYear: item.coverYear,
      spineText: item.spineText,
      weddingFunction: item.weddingFunction,
      customFunctionName: item.customFunctionName,
      spreads: item.spreads,
      photoIds: item.photos.map(p => p.id),
      hasCoverPhoto: !!item.coverPhotoUrl,
      // Forward the BagItem's tracked aux-photo ids so a re-save preserves
      // them in the persisted bookData (server-side photo-manifest merge
      // depends on these for the upload-first PDF flow to find cover/intro
      // images by their stable client id after a reload).
      coverPhotoId: item.coverPhotoId ?? null,
      coverPhotoIsPortrait: false,
      introMode: item.introMode || "none",
      introText: item.introText || "",
      introTitle: item.introTitle || "",
      introTitleCustomized: !!item.introTitleCustomized,
      introImageId: item.introImageId ?? null,
      introImageIsPortrait: !!item.introImageIsPortrait,
      introImageTransform: item.introImageTransform || null,
      coverPhotoTransform: item.coverPhotoTransform || null,
      stickers: item.stickers || [],
      stagedHashes: stagedHashMap,
    };

    const fd = new FormData();
    fd.append("bookData", JSON.stringify(bookData));

    // Re-upload any blob: URL photos that aren't yet known-staged. This
    // covers the case where a photo was added but the upload queue hadn't
    // finished by the time the user added the book to the bag.
    for (const p of item.photos) {
      if (stagedHashMap[`${p.id}.jpg`]) continue;
      if (p.url && p.url.startsWith("blob:")) {
        try {
          const r = await fetch(p.url);
          const blob = await r.blob();
          fd.append("photos", blob, `${p.id}.jpg`);
        } catch {
          // blob URL may have been revoked — fall through; existing manifest
          // in Drive will still cover the photo if it was uploaded earlier.
        }
      }
    }

    let res: Response;
    try {
      res = await fetch("/api/books/save", { method: "POST", body: fd });
    } catch {
      throw new Error("Couldn't reach the server — check your connection.");
    }
    if (!res.ok) {
      if (res.status === 503) {
        throw new Error("Cloud storage isn't reachable on the server right now.");
      }
      const err = await res.json().catch(() => ({ error: "" }));
      throw new Error(err.error || `Save failed (HTTP ${res.status})`);
    }
    const okData = await res.json().catch(() => ({} as { revisionToken?: string }));
    return typeof okData.revisionToken === "string" ? okData.revisionToken : null;
  }, []);

  // Force-sync every book in the bag (and the currently-loaded book if
  // different) before payment. Returns:
  //   - `failed`: bag items whose save did not succeed (block payment).
  //   - `revisions`: per-book revisionToken (savedAt) from the most recent
  //                  successful save — handed to /api/orders/create so the
  //                  server can verify the latest save persisted to Drive.
  // We track failures synchronously (not via React state) because state
  // updates may not have flushed by the time the caller inspects results.
  const flushAllBagBooks = useCallback(
    async (): Promise<{
      failed: { id: string; title: string }[];
      revisions: Record<string, string>;
    }> => {
      // 1) Wait for any in-flight photo uploads to drain.
      try {
        await uploadQueueRef.current?.waitForCompletion(60_000);
      } catch {
        // Upload timed out — fall through; the per-book save below will
        // re-fetch blob URLs as best effort and report failures.
      }

      // 2) Cancel any pending debounce so it doesn't race us.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      // 3) Wait for the in-flight save (if any) to complete. If it threw,
      // record the rejection synchronously so we don't lose the failure.
      let inFlightFailed = false;
      const inFlightBookId = liveBookRef.current.currentBookId;
      if (inFlightRef.current) {
        try { await inFlightRef.current; } catch { inFlightFailed = true; }
      }

      // 4) Save the currently-loaded book (if it has any meaningful content,
      // including text-only edits). This catches edits that happened just
      // before checkout that weren't yet flushed. We capture both rejection
      // AND the new revisionToken synchronously here rather than reading
      // back via React state (which may not have flushed yet).
      const live = liveBookRef.current;
      const currentHasContent =
        live.photos.length > 0 ||
        !!live.coverPhoto ||
        !!live.introImage ||
        live.spreads.length > 0 ||
        live.stickers.length > 0 ||
        !!(live.coverTitle && live.coverTitle.trim().length > 0) ||
        !!(live.spineText && live.spineText.trim().length > 0) ||
        (live.introMode !== "none" && !!live.introText && live.introText.trim().length > 0);
      let currentSaveFailed = false;
      let currentRevisionToken: string | null = null;
      const currentBookId = live.currentBookId;
      if (currentHasContent && live.isAuthed) {
        try {
          currentRevisionToken = await runSaveCycle();
        } catch {
          currentSaveFailed = true;
        }
      }

      // 5) Save every bag item, tracking failures synchronously per-iteration
      // (not via state) so caller's failed[] + revisions are authoritative.
      const failed: { id: string; title: string }[] = [];
      const revisions: Record<string, string> = {};
      for (const item of bagRef.current) {
        if (item.id === currentBookId) {
          // Synchronously surface any current-book failure detected above
          // (either from the still-in-flight save or our just-now runSaveCycle).
          const liveFailed =
            currentSaveFailed ||
            (inFlightFailed && item.id === inFlightBookId);
          if (liveFailed) {
            failed.push({ id: item.id, title: item.coverTitle });
            continue;
          }
          // Use the token we just captured directly (avoids state-flush race).
          // Fall back to ref state for the case where the current book was
          // already saved earlier and runSaveCycle was a no-op (e.g. nothing
          // changed since the last debounce ran).
          const tok =
            currentRevisionToken ??
            bookSaveStatesRef.current[item.id]?.revisionToken ??
            null;
          if (tok) {
            revisions[item.id] = tok;
          } else {
            failed.push({ id: item.id, title: item.coverTitle });
          }
          continue;
        }
        // Other bag items: force-save fresh from BagItem snapshot.
        updateBookSaveState(item.id, { status: "saving", error: null });
        try {
          const tok = await saveBagItemDirect(item);
          if (!tok) {
            updateBookSaveState(item.id, {
              status: "error",
              error: "Server didn't return a revision token.",
            });
            failed.push({ id: item.id, title: item.coverTitle });
            continue;
          }
          updateBookSaveState(item.id, {
            status: "saved",
            lastSavedAt: Date.now(),
            error: null,
            revisionToken: tok,
          });
          revisions[item.id] = tok;
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Save failed";
          updateBookSaveState(item.id, { status: "error", error: msg });
          failed.push({ id: item.id, title: item.coverTitle });
        }
      }
      return { failed, revisions };
    },
    [runSaveCycle, saveBagItemDirect, updateBookSaveState],
  );

  const loadSavedBookFromSession = useCallback((): boolean => {
    if (typeof window === "undefined") return false;
    try {
      const raw = sessionStorage.getItem("pixibooks_load_book");
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (data.category) setCategoryState(data.category);
      if (data.size) setSize(data.size as BookSize);
      if (data.pageCount) setPageCount(data.pageCount);
      if (data.coverTitle) setCoverTitle(data.coverTitle);
      if (data.coverColor) setCoverColor(data.coverColor);
      if (typeof data.titleColor === "string" && data.titleColor) {
        setTitleColor(data.titleColor);
      } else {
        setTitleColor(DEFAULT_TITLE_COLOR);
      }
      if (data.coverFont && isCoverFontId(data.coverFont)) setCoverFont(data.coverFont);
      if (data.coverMode) setCoverMode(data.coverMode);
      if (data.titlePosition) setTitlePosition(data.titlePosition);
      if (data.coverTitleSize) setCoverTitleSize(data.coverTitleSize);
      if (data.showYear !== undefined) setShowYear(data.showYear);
      if (data.coverYear) setCoverYear(data.coverYear);
      if (data.spineText) setSpineText(data.spineText);
      if (data.weddingFunction) setWeddingFunction(data.weddingFunction);
      if (data.customFunctionName) setCustomFunctionName(data.customFunctionName);
      if (data.spreads) setBookSpreads(data.spreads);

      const photoUrls: Record<string, string> = (data.photoUrls && typeof data.photoUrls === "object")
        ? data.photoUrls
        : {};
      const photoIds: string[] = Array.isArray(data.photoIds) ? data.photoIds : [];

      if (photoIds.length > 0 && Object.keys(photoUrls).length === 0) {
        console.warn(
          "[studio.load] saved book has photoIds but no photoUrls map — gallery will be empty",
          { bookId: data.id, photoIdCount: photoIds.length },
        );
      }

      if (photoIds.length > 0) {
        const restoredPhotos: Photo[] = [];
        for (const id of photoIds) {
          if (typeof id !== "string" || !id) continue;
          const url = photoUrls[id];
          if (!url) continue;
          // isPortrait isn't persisted per-gallery-photo today; default to false.
          restoredPhotos.push({ id, url, isPortrait: false });
        }
        setPhotos(restoredPhotos);
      }

      if (data.hasCoverPhoto && data.coverPhotoId) {
        const url = photoUrls[data.coverPhotoId];
        if (url) {
          setCoverPhoto({
            id: data.coverPhotoId,
            url,
            isPortrait: data.coverPhotoIsPortrait || false,
          });
        }
      }

      if (Array.isArray(data.stickers)) {
        // Restore the stickers array verbatim — the geometry is fraction-based
        // so it survives any cover-size changes between save and load.
        setStickers(data.stickers as StickerInstance[]);
      } else {
        setStickers([]);
      }

      if (data.introMode) setIntroMode(data.introMode);
      if (typeof data.introText === "string") setIntroText(data.introText);
      if (typeof data.introTitle === "string") setIntroTitleState(data.introTitle);
      if (typeof data.introTitleCustomized === "boolean") {
        setIntroTitleCustomized(data.introTitleCustomized);
      }
      if (data.coverPhotoTransform && typeof data.coverPhotoTransform === "object") {
        setCoverPhotoTransform(data.coverPhotoTransform);
      } else {
        setCoverPhotoTransform(null);
      }
      if (data.introImageTransform && typeof data.introImageTransform === "object") {
        setIntroImageTransform(data.introImageTransform);
      } else {
        setIntroImageTransform(null);
      }
      if (data.introImageId) {
        const url = photoUrls[data.introImageId];
        if (url) {
          setIntroImage({
            id: data.introImageId,
            url,
            isPortrait: data.introImageIsPortrait || false,
          });
        }
      }

      // Restoring a saved book — adopt its id so subsequent auto-saves
      // continue updating the same Drive folder.
      if (typeof data.id === "string" && data.id) {
        setCurrentBookId(data.id);
      }

      setOnboardingComplete(true);
      // Remove the load payload only after a successful restore. If the OS
      // kills the tab mid-load (mobile Safari OOM), removing earlier would
      // destroy the only copy and the next reload would land on the upload
      // modal with no way to retry.
      sessionStorage.removeItem("pixibooks_load_book");
      return true;
    } catch (err) {
      console.error("[studio.load] failed", err);
      clientLog(
        "studio.load.fail",
        err instanceof Error ? err.message : String(err),
      );
      return false;
    }
  }, []);

  // Synchronously fire a save for the *current* book if a debounced save is
  // pending — this prevents pending edits from being silently dropped when
  // the user switches books (loadBookFromBag) or starts a new draft.
  const flushPendingDebounceForCurrentBook = useCallback(() => {
    if (!saveTimerRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    if (!liveBookRef.current.isAuthed) return;
    const live = liveBookRef.current;
    // Match the broader auto-save trigger so text/layout-only edits aren't
    // silently dropped when the user switches books with a pending debounce.
    const hasContent =
      live.photos.length > 0 ||
      !!live.coverPhoto ||
      !!live.introImage ||
      live.spreads.length > 0 ||
      live.stickers.length > 0 ||
      !!(live.coverTitle && live.coverTitle.trim().length > 0) ||
      !!(live.spineText && live.spineText.trim().length > 0) ||
      (live.introMode !== "none" && !!live.introText && live.introText.trim().length > 0);
    if (!hasContent) return;
    if (inFlightRef.current) {
      pendingRef.current = true;
    } else {
      runSaveCycle().catch(() => {
        // surfaced via bookSaveStates
      });
    }
  }, [runSaveCycle]);

  const resetStudioForNewBook = useCallback(() => {
    // If a debounced save is pending, fire it now with the OLD state captured
    // synchronously — otherwise the user's last edits would be lost when we
    // swap currentBookId to a fresh draft.
    flushPendingDebounceForCurrentBook();
    setCategoryState("Everyday Magic");
    setSize("story");
    setPhotos([]);
    setBookSpreads([]);
    setCoverTitle("");
    setCoverColor(DEFAULT_COVER_COLOR);
    setTitleColor(DEFAULT_TITLE_COLOR);
    setCoverFont(DEFAULT_COVER_FONT);
    setShowYear(false);
    setCoverYear(new Date().getFullYear().toString());
    setSpineText("");
    setCurrentSpread(1);
    setPageCount(24);
    setCoverPhoto(null);
    setCoverMode("split");
    setTitlePosition("middle");
    setCoverTitleSize("M");
    setWeddingFunction("None");
    setCustomFunctionName("");
    setIntroMode("none");
    setIntroText("");
    setIntroImage(null);
    setIntroImageTransform(null);
    setIntroTitleState("");
    setIntroTitleCustomized(false);
    setCoverPhotoTransform(null);
    setStickers([]);
    setCoverSubview("cover");
    setEditingBagItemId(null);
    setCurrentBookId(newBookId());
  }, []);

  const addCurrentBookToBag = useCallback(() => {
    // Trigger an immediate save BEFORE we lose the current state by resetting.
    // performSave reads liveBookRef synchronously at its first line so the
    // current OLD state + currentBookId are captured even though we reset
    // the studio right after this call.
    flushPendingDebounceForCurrentBook();
    // Even if no debounce was pending, kick off one extra save to make
    // absolutely sure the bag item lands in Drive (covers the case where
    // the user clicks ADD TO BAG without making any edits since the last
    // successful save — which is a no-op for the endpoint but sets the
    // status pill to "Saved" again).
    if (liveBookRef.current.isAuthed && !saveTimerRef.current) {
      const hasContent =
        liveBookRef.current.photos.length > 0 ||
        !!liveBookRef.current.coverPhoto ||
        !!liveBookRef.current.introImage ||
        liveBookRef.current.stickers.length > 0;
      if (hasContent && !inFlightRef.current) {
        runSaveCycle().catch(() => {
          // failures surface via bookSaveStates
        });
      }
    }

    const resolvedFunction = weddingFunction === "Custom" ? customFunctionName : weddingFunction;
    const newItem: BagItem = {
      id: editingBagItemId || currentBookId,
      category,
      functionName: resolvedFunction !== "None" ? resolvedFunction : category,
      size: selectedSize,
      pageCount,
      price: currentItemPrice,
      coverTitle: coverTitle || "My Book",
      coverColor,
      titleColor,
      coverFont,
      coverMode,
      titlePosition,
      coverTitleSize,
      showYear,
      coverYear,
      coverPhotoUrl: coverPhoto?.url || null,
      coverPhotoId: coverPhoto?.id || null,
      coverPhotoTransform,
      spreads: bookSpreads,
      photos,
      spineText,
      weddingFunction,
      customFunctionName,
      introMode,
      introText,
      introTitle,
      introTitleCustomized,
      introImageUrl: introImage?.url || null,
      introImageId: introImage?.id || null,
      introImageIsPortrait: introImage?.isPortrait || false,
      introImageTransform,
      stickers,
    };

    setBag(prev => {
      if (editingBagItemId) {
        return prev.map(item => item.id === editingBagItemId ? newItem : item);
      }
      return [...prev, newItem];
    });

    resetStudioForNewBook();
  }, [
    editingBagItemId, currentBookId, category, selectedSize, pageCount, currentItemPrice,
    coverTitle, coverColor, titleColor, coverFont, coverMode, titlePosition, coverTitleSize,
    showYear, coverYear, coverPhoto, coverPhotoTransform, bookSpreads, photos, spineText,
    weddingFunction, customFunctionName, introMode, introText, introTitle,
    introTitleCustomized, introImage, introImageTransform,
    stickers, resetStudioForNewBook, runSaveCycle, flushPendingDebounceForCurrentBook,
  ]);

  const loadBookFromBag = useCallback((id: string) => {
    const item = bag.find(b => b.id === id);
    if (!item) return;

    // If a debounced save is pending for the previous book, fire it now so
    // its edits aren't lost when we swap currentBookId. The in-flight save
    // (if any) will still complete with its own captured state and bookId.
    flushPendingDebounceForCurrentBook();
    setCurrentBookId(id);
    setEditingBagItemId(id);
    setCategoryState(item.category);
    setSize(item.size);
    setPageCount(item.pageCount);
    setCoverTitle(item.coverTitle);
    setCoverColor(item.coverColor);
    setTitleColor(item.titleColor || DEFAULT_TITLE_COLOR);
    setCoverFont(item.coverFont);
    setCoverMode(item.coverMode);
    setTitlePosition(item.titlePosition);
    setCoverTitleSize(item.coverTitleSize);
    setShowYear(item.showYear);
    setCoverYear(item.coverYear);
    setSpineText(item.spineText);
    setWeddingFunction(item.weddingFunction || "None");
    setCustomFunctionName(item.customFunctionName || "");
    setBookSpreads(item.spreads);
    setPhotos(item.photos);
    // Preserve the original photo id when present so the upload-queue hash
    // map (which is keyed by client photo id) can still be consulted at PDF
    // payload time. Falls back to a generic id only for very old bag items
    // saved before this field existed.
    setCoverPhoto(item.coverPhotoUrl ? { id: item.coverPhotoId || "cover", url: item.coverPhotoUrl, isPortrait: true } : null);
    setCoverPhotoTransform(item.coverPhotoTransform || null);
    setIntroMode(item.introMode || "none");
    setIntroText(item.introText || "");
    setIntroTitleState(item.introTitle || "");
    setIntroTitleCustomized(!!item.introTitleCustomized);
    setIntroImage(item.introImageUrl ? { id: item.introImageId || "intro", url: item.introImageUrl, isPortrait: !!item.introImageIsPortrait } : null);
    setIntroImageTransform(item.introImageTransform || null);
    setStickers(Array.isArray(item.stickers) ? item.stickers : []);
    setCoverSubview("cover");
    setCurrentSpread(1);
    setOnboardingComplete(true);
  }, [bag, flushPendingDebounceForCurrentBook]);

  const removeFromBag = (id: string) => {
    setBag(prev => prev.filter(item => item.id !== id));
    if (editingBagItemId === id) setEditingBagItemId(null);
    setBookSaveStates(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const updateBagItemSpine = useCallback((id: string, text: string) => {
    setBag(prev => prev.map(item => item.id === id ? { ...item, spineText: text } : item));
  }, []);

  const addPhotos = (
    newPhotos: Photo[],
    files?: File[],
    opts?: {
      /** Insert position in the existing photos list. Defaults to 0
       *  (prepend, current behavior). Streaming intake uses an
       *  incrementing index so successive single-photo additions land in
       *  pick order at the head of the list instead of reversing it. */
      insertAtIndex?: number;
      /** Skip the spread regen pass. Streaming intake suppresses regen on
       *  every callback and triggers a single regen at the end of the
       *  batch — otherwise a 90-photo intake would regen 90 times and
       *  intermediate spreads would only reflect a 1-photo book. */
      skipSpreadRegen?: boolean;
    },
    /** Optional parallel array of client-generated 512px thumbs (one per
     *  photo, same length as `files`). Forwarded to the upload queue so
     *  the server can cache the same compressed bytes the studio is
     *  already showing, eliminating server-side `sharp` resize work for
     *  every resumed-book open. Entries may be null when thumb generation
     *  failed for that specific photo (rare); the upload still succeeds
     *  and the proxy lazy-fallbacks to a server resize. */
    thumbs?: (File | null)[],
  ) => {
    // Catches blob URLs minted outside intakeRawFiles (e.g. OnboardingFlow,
    // which builds Photo objects with URL.createObjectURL before handing them
    // off here). These get revoked on provider unmount alongside the rest.
    for (const p of newPhotos) trackBlobUrl(p.url);
    setPhotos(prev => {
      const idx = Math.max(0, Math.min(opts?.insertAtIndex ?? 0, prev.length));
      const all = [...prev.slice(0, idx), ...newPhotos, ...prev.slice(idx)];
      if (!opts?.skipSpreadRegen) {
        setBookSpreads(currentSpreads => {
          if (currentSpreads.length === 0 || newPhotos.length > 5) {
            return generateSmartSpreads(all, pageCount);
          }
          return currentSpreads;
        });
      }
      return all;
    });

    if (files && files.length > 0 && uploadQueueRef.current) {
      const queue = uploadQueueRef.current;
      for (let i = 0; i < newPhotos.length && i < files.length; i++) {
        const photo = newPhotos[i];
        const file = files[i];
        const thumb = thumbs?.[i] ?? null;
        queue.enqueue(photo.id, file, thumb).then(hash => {
          photoHashMapRef.current.set(photo.id, hash);
          persistHashMap();
        });
      }
    }
  };

  // Keep a live ref to `addPhotos` so the stable `intakeRawFiles` callback
  // always reads the freshest closure (which depends on `pageCount` and
  // other provider state). Without this we'd get stale-closure bugs after
  // any state change, since `addPhotos` is re-created every render.
  const addPhotosRef = useRef(addPhotos);
  addPhotosRef.current = addPhotos;

  /**
   * Canonical raw-file intake. See the interface comment for the contract.
   * Resizes with bounded concurrency, derives Photo objects from the
   * resize output, and dispatches through `addPhotos` so the upload queue
   * gets the resized files (not the originals).
   */
  const [intakeToast, setIntakeToast] = useState<string | null>(null);
  // Accumulate failed/ok counts across rapid successive intake calls so the
  // toast shows the running total instead of just the most recent batch's
  // count (a user dropping several batches back-to-back used to see only
  // the last batch's failures). Reset when the toast is dismissed.
  const intakeFailedAccumRef = useRef(0);
  const intakeOkAccumRef = useRef(0);
  const clearIntakeToast = useCallback(() => {
    intakeFailedAccumRef.current = 0;
    intakeOkAccumRef.current = 0;
    setIntakeToast(null);
  }, []);

  // Aggregate prepare-bar progress across overlapping intake calls. Refs are
  // the source of truth (callbacks fire from async workers, not from React
  // render); the state mirror drives the visible progress bar.
  const [intakeProgress, setIntakeProgress] = useState<{ done: number; total: number } | null>(null);
  const intakeDoneRef = useRef(0);
  const intakeTotalRef = useRef(0);
  const bumpIntakeTotal = useCallback((n: number) => {
    if (n <= 0) return;
    intakeTotalRef.current += n;
    setIntakeProgress({ done: intakeDoneRef.current, total: intakeTotalRef.current });
  }, []);
  const bumpIntakeDone = useCallback(() => {
    intakeDoneRef.current += 1;
    if (intakeDoneRef.current >= intakeTotalRef.current) {
      intakeDoneRef.current = 0;
      intakeTotalRef.current = 0;
      setIntakeProgress(null);
    } else {
      setIntakeProgress({ done: intakeDoneRef.current, total: intakeTotalRef.current });
    }
  }, []);

  const intakeRawFiles = useCallback(async (rawFiles: File[]): Promise<Photo[]> => {
    if (!rawFiles || rawFiles.length === 0) return [];
    // Show the prepare bar immediately on file pick — before any worker has
    // started — so the user sees obvious confirmation that the app is
    // working even if the very first HEIC takes several seconds to decode.
    bumpIntakeTotal(rawFiles.length);

    // JPEGs first so mixed batches fill the gallery with thumbnails almost
    // instantly; HEICs (slow to decode) stream in afterward. Original pick
    // order is preserved within each partition.
    const ordered: { file: File; pickIdx: number }[] = [];
    rawFiles.forEach((f, i) => { if (!isHeicFile(f)) ordered.push({ file: f, pickIdx: i }); });
    rawFiles.forEach((f, i) => { if (isHeicFile(f)) ordered.push({ file: f, pickIdx: i }); });

    // Per-call counters drive the toast accumulation and the end-of-batch
    // spread regen decision.
    const results: { photo: Photo; pickIdx: number }[] = [];
    let failedThisCall = 0;
    // Capture spread emptiness BEFORE any await — used to guarantee a
    // single end-of-batch regen when the book started empty (small 1-5
    // photo imports must still produce a layout, otherwise the studio
    // would render no spreads at all).
    const spreadsWereEmptyAtStart = bookSpreads.length === 0;

    // Per-call placed-pickIdx ledger. Guarantees deterministic pick-order
    // insertion at the head of the photos list even though workers
    // complete out of order: when a new photo arrives we look up how
    // many of its pick-order-earlier siblings are already placed and
    // insert at exactly that index. Final arrangement at the head is
    // [pickIdx 0, 1, 2, …] regardless of completion timing.
    const placedPickIdxs: number[] = [];

    const safeLimit = Math.max(1, Math.min(INTAKE_RESIZE_CONCURRENCY, ordered.length));
    let next = 0;
    const pump = async () => {
      while (true) {
        const i = next++;
        if (i >= ordered.length) return;
        const { file, pickIdx } = ordered[i];
        let resized: Awaited<ReturnType<typeof resizeImageFileWithMeta>> = null;
        try {
          resized = await resizeImageFileWithMeta(file);
        } catch {
          resized = null;
        }
        if (resized) {
          // Display blob URL points at a small thumbnail to keep iOS Safari
          // from blowing its decode-RGBA budget. Full-res `resized.file` is
          // still passed to addPhotos for the upload pipeline. The thumb
          // File is also forwarded so the upload queue can stage it on the
          // server — resumed books then serve back the same compressed
          // bytes without a server-side `sharp` resize.
          const smallThumb = await generateSmallThumbnail(resized.file);
          const url = URL.createObjectURL(smallThumb ?? resized.file);
          trackBlobUrl(url);
          const photo = photoFromResizedImage(resized, url) as Photo;
          results.push({ photo, pickIdx });
          // Insertion position = number of already-placed siblings whose
          // pickIdx is smaller. Guarantees pick-order at the head of the
          // photos list even with concurrent workers completing
          // out-of-order. Suppress per-callback spread regen — a single
          // end-of-batch regen runs below.
          let insertAtIndex = 0;
          for (const p of placedPickIdxs) if (p < pickIdx) insertAtIndex++;
          placedPickIdxs.splice(insertAtIndex, 0, pickIdx);
          addPhotosRef.current(
            [photo],
            [resized.file],
            { insertAtIndex, skipSpreadRegen: true },
            [smallThumb],
          );
        } else {
          failedThisCall++;
        }
        // Failures count toward "done" too so the prepare bar always
        // completes correctly even when some HEICs can't be decoded.
        bumpIntakeDone();
      }
    };
    const runners: Promise<void>[] = [];
    for (let i = 0; i < safeLimit; i++) runners.push(pump());
    await Promise.all(runners);

    // Surface the friendly "couldn't read N of your photos" toast (same
    // accumulation behavior as before — across rapid successive calls).
    if (failedThisCall > 0) {
      const okThisCall = ordered.length - failedThisCall;
      intakeFailedAccumRef.current += failedThisCall;
      intakeOkAccumRef.current += okThisCall;
      const f = intakeFailedAccumRef.current;
      const o = intakeOkAccumRef.current;
      setIntakeToast(
        f === 1
          ? `Couldn't read one of your photos. The other${o === 1 ? " one is" : "s are"} ready.`
          : `Couldn't read ${f} of your photos. The other${o === 1 ? " one is" : "s are"} ready.`,
      );
    }

    // End-of-batch spread regen. Two cases must trigger it so behavior
    // matches the prior batched implementation:
    //  1) The book started with no spreads — even a small 1-5 photo
    //     import must produce an initial layout, otherwise the studio
    //     would render no spreads at all (regression for small first
    //     imports). The previous implementation handled this inside
    //     addPhotos via its `currentSpreads.length === 0` branch.
    //  2) A large batch (>5 successes) was added — refreshes the layout
    //     to incorporate all the new photos at once, matching the prior
    //     `newPhotos.length > 5` branch.
    if (results.length > 0 && (spreadsWereEmptyAtStart || results.length > 5)) {
      setPhotos(curr => {
        setBookSpreads(generateSmartSpreads(curr, pageCount));
        return curr;
      });
    }

    // Return in pick order so single-file callers (slot replace) still
    // get their one photo at index 0, and multi-file callers receive
    // results in the order they picked them.
    results.sort((a, b) => a.pickIdx - b.pickIdx);
    return results.map(r => r.photo);
  }, [bumpIntakeTotal, bumpIntakeDone, trackBlobUrl, pageCount, bookSpreads]);

  // Stage an aux (cover / intro) photo via the same upload queue used for
  // gallery photos. The queue dedupes by sha256 so re-staging the same image
  // is a no-op upload-wise; this keeps the cover/intro images in the photos
  // bucket so the upload-first PDF generator can fetch them by hash.
  const stageAuxPhoto = useCallback(async (photoId: string, file: File): Promise<string | null> => {
    const queue = uploadQueueRef.current;
    if (!queue) return null;
    try {
      // Generate the same 512px thumb the gallery photos get so cover /
      // intro images don't force a server-side `sharp` resize on resumed-
      // book opens. Best-effort — if thumb generation fails, the upload
      // still proceeds with full-res only and the proxy lazy-fallbacks.
      const thumb = await generateSmallThumbnail(file);
      const hash = await queue.enqueue(photoId, file, thumb);
      photoHashMapRef.current.set(photoId, hash);
      persistHashMap();
      return hash;
    } catch {
      return null;
    }
  }, [persistHashMap]);

  const getPhotoHashSnapshot = useCallback((): Record<string, string> => {
    const out: Record<string, string> = {};
    photoHashMapRef.current.forEach((v, k) => { out[k] = v; });
    return out;
  }, []);

  const waitForUploads = useCallback(async (timeoutMs = 45_000): Promise<void> => {
    const queue = uploadQueueRef.current;
    if (!queue) return;
    // `timeoutMs` is now interpreted as a *stall* timeout (no progress for
    // this long) rather than a flat wall-clock cap. Slow-but-progressing
    // batches on weak mobile networks no longer get abandoned mid-flight.
    await queue.waitForCompletion(timeoutMs);
  }, []);

  const retryPhotoUpload = useCallback((photoId: string) => {
    uploadQueueRef.current?.retryPhoto(photoId);
  }, []);

  const hasUploadFailures = useCallback((): boolean => {
    return !!uploadQueueRef.current?.hasFailed();
  }, []);

  const uploadsInFlight =
    !!uploadProgress && (uploadProgress.uploading > 0 || uploadProgress.pending > 0);
  const uploadsFailed = !!uploadProgress && uploadProgress.failed > 0;

  const removePhoto = (id: string) => {
    setPhotos(prev => prev.filter(p => p.id !== id));
    setBookSpreads(prev => prev.map(spread => ({
      ...spread,
      leftPage: { ...spread.leftPage, photoIds: spread.leftPage.photoIds.map(pid => pid === id ? "" : pid) },
      rightPage: { ...spread.rightPage, photoIds: spread.rightPage.photoIds.map(pid => pid === id ? "" : pid) }
    })));
  };

  const updateSpreadLayout = (spreadIndex: number, side: "leftPage" | "rightPage", layout: LayoutType) => {
    setBookSpreads(prev => {
      const next = [...prev];
      next[spreadIndex] = {
        ...next[spreadIndex],
        [side]: { 
          ...next[spreadIndex][side], 
          layout,
          transforms: {}
        }
      };
      return next;
    });
  };

  const updatePhotoTransform = (spreadIndex: number, side: "leftPage" | "rightPage", slotIndex: number, transform: PhotoTransform) => {
    setBookSpreads(prev => {
      const next = [...prev];
      const page = { ...next[spreadIndex][side] };
      const newTransforms = { ...(page.transforms || {}) };
      newTransforms[slotIndex] = transform;
      
      next[spreadIndex] = {
        ...next[spreadIndex],
        [side]: { ...page, transforms: newTransforms }
      };
      return next;
    });
  };

  const swapPhotoToSlot = (photoId: string, spreadIndex: number, side: "leftPage" | "rightPage", slotIndex: number) => {
    setBookSpreads(prev => {
      const next = JSON.parse(JSON.stringify(prev));
      while (next.length <= spreadIndex) {
        next.push({
          id: `spread_${next.length}`,
          leftPage: { layout: 'blank', photoIds: [] },
          rightPage: { layout: 'blank', photoIds: [] },
        });
      }
      const page = next[spreadIndex][side];
      
      if (!page.photoIds) page.photoIds = [];
      
      if (!page.transforms) page.transforms = {};
      page.transforms[slotIndex] = { scale: 0, x: 0, y: 0 };
      
      page.photoIds[slotIndex] = photoId;
      
      return next;
    });
  };

  // ── Sticker actions ────────────────────────────────────────────────────
  // Layering uses simple z-numbers (no normalization needed): bringForward
  // sets z to (max + 1), sendBack to (min - 1). z values can drift over time
  // but only relative order matters when rendering.

  const addSticker = useCallback((stickerId: string, face: "front" | "back"): string => {
    const id = `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    setStickers(prev => {
      const maxZ = prev.reduce((m, s) => (s.face === face && s.z > m ? s.z : m), 0);
      const newSticker: StickerInstance = {
        id,
        stickerId,
        face,
        x: 0.5,
        y: 0.5,
        width: 0.25,
        rotation: 0,
        z: maxZ + 1,
      };
      return [...prev, newSticker];
    });
    return id;
  }, []);

  const updateSticker = useCallback((id: string, partial: Partial<Omit<StickerInstance, "id">>) => {
    setStickers(prev => prev.map(s => (s.id === id ? { ...s, ...partial } : s)));
  }, []);

  const removeSticker = useCallback((id: string) => {
    setStickers(prev => prev.filter(s => s.id !== id));
  }, []);

  const bringStickerForward = useCallback((id: string) => {
    setStickers(prev => {
      const target = prev.find(s => s.id === id);
      if (!target) return prev;
      const maxZ = prev.reduce((m, s) => (s.face === target.face && s.z > m ? s.z : m), target.z);
      if (target.z >= maxZ) return prev;
      return prev.map(s => (s.id === id ? { ...s, z: maxZ + 1 } : s));
    });
  }, []);

  const sendStickerBack = useCallback((id: string) => {
    setStickers(prev => {
      const target = prev.find(s => s.id === id);
      if (!target) return prev;
      const minZ = prev.reduce((m, s) => (s.face === target.face && s.z < m ? s.z : m), target.z);
      if (target.z <= minZ) return prev;
      return prev.map(s => (s.id === id ? { ...s, z: minZ - 1 } : s));
    });
  }, []);

  const clearSlot = (spreadIdx: number, side: "leftPage" | "rightPage", slotIdx: number) => {
    setBookSpreads(prev => {
      const next = [...prev];
      const page = { ...next[spreadIdx][side] };
      const newPhotoIds = [...(page.photoIds || [])];
      newPhotoIds[slotIdx] = "";
      
      const newTransforms = { ...(page.transforms || {}) };
      delete newTransforms[slotIdx];
      
      next[spreadIdx] = {
        ...next[spreadIdx],
        [side]: { ...page, photoIds: newPhotoIds, transforms: newTransforms }
      };
      return next;
    });
  };

  return (
    <StudioContext.Provider
      value={{
        onboardingComplete, setOnboardingComplete,
        currentBookId,
        bookSaveStates,
        currentBookSaveStatus,
        currentBookSaveError,
        currentBookLastSavedAt,
        retryCurrentBookSave,
        retryBookSave,
        flushCurrentBookSave,
        flushAllBagBooks,
        loadSavedBookFromSession,
        category, setCategory, computedTheme,
        selectedSize, setSize,
        photos, addPhotos, removePhoto, uploadProgress,
        stageAuxPhoto, intakeRawFiles,
        intakeToast, clearIntakeToast,
        intakeProgress,
        getPhotoHashSnapshot, waitForUploads, hasUploadFailures,
        uploadsInFlight, uploadsFailed,
        photoUploadStatuses, retryPhotoUpload,
        bookSpreads, setBookSpreads, updateSpreadLayout, swapPhotoToSlot, updatePhotoTransform,
        coverTitle, setCoverTitle,
        coverColor, setCoverColor,
        titleColor, setTitleColor,
        coverFont, setCoverFont,
        showYear, setShowYear,
        coverYear, setCoverYear,
        spineText, setSpineText,
        spineColor,
        spineTextColor,
        coverPhoto,
        // Wrappers track blob: URLs minted by page.tsx (cover/intro replace
        // handlers create the URL there, then set state here). Page already
        // revokes the OLD blob URL on replace; this just makes sure the NEW
        // one is in the unmount-cleanup set.
        setCoverPhoto: (p: Photo | null) => { if (p) trackBlobUrl(p.url); setCoverPhoto(p); },
        coverMode, setCoverMode,
        titlePosition, setTitlePosition,
        coverTitleSize, setCoverTitleSize,
        currentSpread, setCurrentSpread,
        pageCount, setPageCount,
        totalPrice,
        currentItemPrice,
        clearSlot,
        weddingFunction, setWeddingFunction,
        customFunctionName, setCustomFunctionName,
        introMode, setIntroMode,
        introText, setIntroText,
        introImage,
        setIntroImage: (p: Photo | null) => {
          if (p) trackBlobUrl(p.url);
          // Clear any saved pan/zoom when the intro image is removed or
          // swapped to a different photo — a stale transform belongs to
          // the previous photo and would mis-frame the new one. Same
          // pattern as the cover photo flow.
          const prev = introImage;
          if (!p || !prev || prev.id !== p.id) {
            setIntroImageTransform(null);
          }
          setIntroImage(p);
        },
        introImageTransform,
        setIntroImageTransform,
        introTitle,
        introTitleCustomized,
        effectiveIntroTitle,
        setIntroTitle,
        resetIntroTitleToCoverTitle,
        coverPhotoTransform,
        setCoverPhotoTransform,
        coverSubview, setCoverSubview,
        showCheckout, setShowCheckout,
        bag, addCurrentBookToBag, removeFromBag, loadBookFromBag, updateBagItemSpine,
        editingBagItemId,
        resetStudioForNewBook,
        stickers,
        addSticker,
        updateSticker,
        removeSticker,
        bringStickerForward,
        sendStickerBack,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
};

export const useStudio = () => {
  const context = useContext(StudioContext);
  if (!context) throw new Error("useStudio must be used within StudioProvider");
  return context;
};
