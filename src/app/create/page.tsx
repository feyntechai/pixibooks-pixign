"use client";

import { useState, useRef, Suspense, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Upload, X, Plus, Minus, Check, ChevronDown, ChevronUp, ImagePlus, Maximize, Minimize, Trash2, Move, Download, Undo2, Redo2, Search, ArrowUp, ArrowDown, RotateCw, RefreshCw, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "@/lib/auth-client";
import { motion, AnimatePresence } from "framer-motion";
import { DndContext, useDraggable, useDroppable, DragEndEvent, DragOverlay, DragStartEvent, pointerWithin, rectIntersection } from '@dnd-kit/core';
import type { CollisionDetection } from '@dnd-kit/core';
import { StudioProvider, useStudio, BookSize, bookSizeConfig, type StickerInstance } from "@/context/StudioContext";
import { getStickerById, getStickersByCategory, type StickerAsset } from "@/lib/stickers";
import { COVER_COLORS, isPastelHex, normalizeHex, DEFAULT_TITLE_COLOR } from "@/lib/coverColors";
import { COVER_FONTS, COVER_FONT_CLASS, CoverFontId } from "@/lib/coverFonts";
import { Button } from "@/components/ui/Button";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { AuthModal } from "@/components/ui/AuthModal";
import { cn } from "@/lib/utils";
import { clientLog } from "@/lib/clientLog";
import { Photo, PhotoTransform } from "@/lib/AutoFlowEngine";
import { OnboardingFlow } from "@/components/studio/OnboardingFlow";
import { MobileToast } from "@/components/studio/MobileToast";
import { INDIAN_STATES } from "@/lib/indianStates";
import { downloadBagPdfs } from "@/lib/pdf/clientDownload";
import { isAcceptableImageFile, resizeImageFile } from "@/lib/imageResize";
import { ClientErrorReporter } from "@/components/ClientErrorReporter";

export default function CreatePage() {
  return (
    <ClientErrorReporter>
      <Suspense fallback={<div className="h-[100dvh] w-full flex items-center justify-center bg-cream font-serif text-brown text-xl">Loading Studio...</div>}>
        <CreatePageGate />
      </Suspense>
    </ClientErrorReporter>
  );
}

function CreatePageGate() {
  const { data: session, status } = useSession();
  const [authOpen, setAuthOpen] = useState(true);

  useEffect(() => {
    if (status === "unauthenticated") setAuthOpen(true);
    if (status === "authenticated") setAuthOpen(false);
  }, [status]);

  if (status === "loading") {
    return (
      <div className="h-[100dvh] w-full flex items-center justify-center bg-cream font-serif text-brown text-xl">
        Loading Studio...
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="h-[100dvh] w-full flex items-center justify-center bg-cream px-6 text-center">
        <div className="max-w-md">
          <h2 className="font-serif text-h2 text-brown mb-3">Please sign in to create a book</h2>
          <p className="font-sans text-sm text-body-color mb-6">
            Your PixiBook is tied to your account so you can save and revisit it any time.
          </p>
          <Button variant="primary" onClick={() => setAuthOpen(true)}>SIGN IN / SIGN UP</Button>
        </div>
        <AuthModal
          isOpen={authOpen}
          onClose={() => setAuthOpen(false)}
          defaultTab="login"
        />
      </div>
    );
  }

  return (
    <StudioProvider>
      <StudioLayout />
    </StudioProvider>
  );
}

function StudioLayout() {
  const { swapPhotoToSlot, photos } = useStudio();
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragCancel = () => {
    setActiveDragId(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragId(null);
    if (!over) return;
    
    const photoId = String(active.id);
    const targetString = String(over.id);
    const [spreadIndexStr, sideStr, slotIndexStr] = targetString.split("-");
    
    if (spreadIndexStr && sideStr && slotIndexStr) {
      swapPhotoToSlot(
        photoId, 
        parseInt(spreadIndexStr, 10), 
        sideStr as "leftPage" | "rightPage", 
        parseInt(slotIndexStr, 10)
      );
    }
  };

  const customCollision: CollisionDetection = (args) => {
    const pointerCollisions = pointerWithin(args);
    if (pointerCollisions.length > 0) return pointerCollisions;
    return rectIntersection(args);
  };

  const activePhoto = activeDragId ? photos.find(p => p.id === activeDragId) : null;

  return (
    <DndContext onDragStart={handleDragStart} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel} collisionDetection={customCollision}>
      <StudioLayoutInner />
      <DragOverlay dropAnimation={null}>
        {activePhoto ? (
          <div className="w-[64px] h-[64px] rounded-brand border-2 border-brown shadow-xl opacity-90 pointer-events-none">
            <img src={activePhoto.url} alt="dragging" className="w-full h-full object-cover rounded-brand" />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

// Wraps the two studio panels and emits a mount/unmount log so the
// `/logs` viewer can show exactly when the studio became live. Useful
// because an iPhone tab kill happens almost instantly after mount, and
// the last events before the silence give us a tight window to suspect.
function StudioPanels({ showCheckout }: { showCheckout: boolean }) {
  const { currentBookId } = useStudio();
  // Read currentBookId via a ref so the heartbeat effect doesn't tear down
  // and re-create itself every time the user switches books (which would
  // reset the tick counter and pollute the log stream with mount/unmount
  // pairs).
  const currentBookIdRef = useRef(currentBookId);
  useEffect(() => { currentBookIdRef.current = currentBookId; }, [currentBookId]);

  // Refresh the studio-alive flag eagerly when currentBookId changes so the
  // window between book-switches and the next 5s heartbeat doesn't carry a
  // stale bookId. The recovery effect on the next /create mount reads this.
  useEffect(() => {
    if (typeof window === "undefined" || !currentBookId) return;
    try {
      sessionStorage.setItem(
        "pixibooks_studio_alive",
        JSON.stringify({ bookId: currentBookId, at: Date.now() }),
      );
    } catch { /* quota / disabled — non-fatal */ }
  }, [currentBookId]);

  useEffect(() => {
    clientLog("studio.mount", "studio panels mounted", { extra: { ts: Date.now() } });
    // Heartbeat — fires every 5s while the studio is alive. When the log
    // stream goes silent, the gap from the last heartbeat tells us when
    // the tab process died (within ~5s). On mobile Safari OOM kills there's
    // no error event because the OS killed the JS engine before the
    // ErrorBoundary or beacon could fire, so this is the only signal that
    // survives. We used to ping every 500ms but that produced 2 req/s/user
    // on /api/log-client-error — at 50 concurrent editors that's 100 req/s
    // of pure log noise on a single 1024MB Fly machine.
    //
    // Each tick also refreshes `pixibooks_studio_alive` in sessionStorage.
    // On the next /create mount, StudioLayoutInner reads this flag — if its
    // `at` is within the recovery window, the previous mount ended without
    // clean unmount (tab kill / forced reload) and we route the user back
    // to the book they were editing instead of dropping them on the upload
    // modal. We deliberately don't clear the flag in the unmount cleanup;
    // the time-staleness check is the only signal we want, and clearing on
    // unmount would defeat user-initiated reloads.
    const writeAliveFlag = () => {
      try {
        const id = currentBookIdRef.current;
        if (!id) return;
        sessionStorage.setItem(
          "pixibooks_studio_alive",
          JSON.stringify({ bookId: id, at: Date.now() }),
        );
      } catch { /* quota / disabled — non-fatal */ }
    };
    writeAliveFlag();
    let n = 0;
    const id = window.setInterval(() => {
      n++;
      // Sample memory if the browser exposes it (Chromium-based; not Safari).
      const perf = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } });
      const mem = perf.memory
        ? { used: Math.round(perf.memory.usedJSHeapSize / 1048576), total: Math.round(perf.memory.totalJSHeapSize / 1048576) }
        : undefined;
      clientLog("studio.heartbeat", `tick ${n}`, { extra: mem ? { mem } : undefined });
      writeAliveFlag();
    }, 5000);
    return () => {
      window.clearInterval(id);
      clientLog("studio.unmount", "studio panels unmounted");
    };
  }, []);
  return (
    <div className="flex flex-col md:flex-row h-[100dvh] bg-cream overflow-hidden">
      <div className={cn("md:order-2 w-full md:w-[60%] h-[40dvh] md:h-full bg-cream flex flex-col border-b md:border-b-0 border-border relative z-30", showCheckout && "overflow-hidden")}>
        <RightPanelPreview />
      </div>
      <div className={cn("md:order-1 w-full md:w-[40%] h-[60dvh] md:h-full bg-white border-t md:border-t-0 flex flex-col pt-8 md:pt-0 pb-32 md:pb-0 transition-colors", showCheckout ? "overflow-hidden" : "md:border-r border-border relative z-20 overflow-y-auto")}>
        <LeftPanelControls />
      </div>
    </div>
  );
}

function StudioLayoutInner() {
  const { onboardingComplete, setSize, selectedSize, showCheckout, loadSavedBookFromSession } = useStudio();
  const searchParams = useSearchParams();
  const sizeParam = searchParams.get("size");
  const sizeInitialized = useRef(false);
  // While we're fetching a book during tab-kill recovery, hide the
  // OnboardingFlow so a user who lands here from a crashed tab doesn't
  // accidentally start uploading a new batch in the ~500ms window before
  // the restore lands.
  const [isRecovering, setIsRecovering] = useState(false);

  useEffect(() => {
    if (sizeInitialized.current) return;
    sizeInitialized.current = true;

    const loaded = loadSavedBookFromSession();
    if (loaded) return;

    // Tab-kill recovery: when no "open from My Books" entry exists, check
    // whether a previous /create session was alive within the last
    // RECOVERY_WINDOW_MS and ended without clean unmount. If so, the user
    // either suffered an OS-level tab kill (mobile Safari OOM is the common
    // cause) or did an intentional reload — either way they expect to land
    // back in the studio on the book they were editing, not on the upload
    // modal. Re-fetch that book and route it through the same load flow My
    // Books uses, so the user resumes with their server-saved edits.
    const RECOVERY_WINDOW_MS = 60_000;
    let aliveBookId: string | null = null;
    if (typeof window !== "undefined") {
      try {
        const raw = sessionStorage.getItem("pixibooks_studio_alive");
        if (raw) {
          const parsed = JSON.parse(raw) as { bookId?: unknown; at?: unknown };
          const id = typeof parsed.bookId === "string" ? parsed.bookId : null;
          const at = typeof parsed.at === "number" ? parsed.at : 0;
          if (id && at > 0 && Date.now() - at < RECOVERY_WINDOW_MS) {
            aliveBookId = id;
          }
        }
      } catch { /* corrupt entry — fall through */ }
    }

    if (aliveBookId) {
      const recoveryBookId = aliveBookId;
      setIsRecovering(true);
      clientLog(
        "studio.tab-kill-recovery.start",
        `attempting to resume ${recoveryBookId.slice(0, 8)}`,
      );
      fetch(`/api/books/${recoveryBookId}`)
        .then(res => res.ok ? res.json() : null)
        .then(full => {
          if (!full || typeof full !== "object") {
            throw new Error(`book ${recoveryBookId.slice(0, 8)} not found`);
          }
          // Mirror the My Books "open" payload shape so we can reuse
          // loadSavedBookFromSession verbatim. The `id` field comes from
          // the API response top-level, not from layoutJson — explicit so
          // the client can rebind currentBookId to the same row and not
          // create a duplicate book on its next save.
          sessionStorage.setItem(
            "pixibooks_load_book",
            JSON.stringify({
              ...((full.layoutJson as object | null) ?? {}),
              id: full.id,
              photoUrls: full.photoUrls ?? {},
            }),
          );
          const restored = loadSavedBookFromSession();
          clientLog(
            restored ? "studio.tab-kill-recovery.ok" : "studio.tab-kill-recovery.fail",
            `${recoveryBookId.slice(0, 8)} restored=${restored}`,
          );
        })
        .catch(err => {
          clientLog(
            "studio.tab-kill-recovery.fail",
            err instanceof Error ? err.message : String(err),
            { ref: recoveryBookId.slice(0, 8) },
          );
        })
        .finally(() => setIsRecovering(false));
      return;
    }

    if (sizeParam) {
      const targetMap: Record<string, BookSize> = {
        small: "keepsake",
        medium: "story",
        large: "journey"
      };
      const targetSize = targetMap[sizeParam];
      if (targetSize) {
        setSize(targetSize);
      }
    }
  }, [sizeParam, setSize, loadSavedBookFromSession]);

  // Single-source intake toast: every entry point that resizes user
  // photos (onboarding, gallery add, slot add, slot replace) writes here
  // when one or more files couldn't be decoded so the user always gets
  // the same "couldn't read this photo" feedback without each call site
  // needing its own toast.
  const { intakeToast, clearIntakeToast } = useStudio();

  return (
    <>
      {isRecovering && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-cream">
          <div className="flex flex-col items-center gap-4">
            <div className="w-8 h-8 border-[3px] border-brown/20 border-t-brown rounded-full animate-spin" />
            <p className="font-serif text-brown text-lg">Bringing back your book…</p>
          </div>
        </div>
      )}
      {!isRecovering && !onboardingComplete && <OnboardingFlow />}

      {/* The studio panels are conditionally MOUNTED on onboardingComplete,
          not just CSS-hidden. The previous `&& "hidden"` form left the
          entire studio tree (60 filmstrip thumbs, spread renders, cover
          preview) live in the DOM during the prep phase — every <img>
          decoded to RGBA in parallel with the upload pipeline, which on
          iPhone Safari blew the per-tab memory limit and the OS killed
          the tab the moment the prep flow tried to flip the visibility.
          Conditional render means none of that work happens until uploads
          + first save have actually landed. */}
      {onboardingComplete && <StudioPanels showCheckout={showCheckout} />}

      <MobileToast message={intakeToast} onDismiss={clearIntakeToast} />
    </>
  );
}

function LeftPanelControls() {
  return (
    <div className="flex flex-col min-h-full">
      <div className="p-6 md:p-8 flex-1">
        <Link href="/" className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-bold tracking-widest text-[#3E2F2F] hover:text-brown transition-colors mb-8 bg-white/80 backdrop-blur-sm px-3 py-1.5 rounded-full border border-border/50 shadow-sm hover:bg-cream">
          <ChevronLeft size={14} /> HOME
        </Link>
        <Eyebrow className="mb-2">STUDIO</Eyebrow>
        <h2 className="font-serif text-h2 text-brown mb-10">
          Design your PixiBook.
        </h2>

        <div className="flex flex-col gap-12 pb-28 md:pb-8">
          <StepChooseCategory />
          <StepWeddingFunctions />
          <StepChooseSize />
          <StepUploadPhotos />
          <StepCover />
          <StepReviewPages />
          <StepPageCount />
        </div>
      </div>
      <StickyCheckoutBar />
    </div>
  );
}

function StepWeddingFunctions() {
  const { category, weddingFunction, setWeddingFunction, customFunctionName, setCustomFunctionName } = useStudio();
  const [open, setOpen] = useState(false);
  
  if (!category.includes("Wedding")) return null;

  const functions = [
    "None", "Roka / Engagement", "Mehndi", "Haldi", "Sangeet", 
    "Baraat", "Milni", "Jaimala / Varmala", "Kanyadaan", 
    "Saat Phere / Saptapadi", "Vidaai", "Custom"
  ];

  return (
    <div className="animate-in fade-in slide-in-from-top-1 duration-300">
      <Eyebrow className="mb-4">1B. SELECT FUNCTION</Eyebrow>
      <div className="relative z-[45]">
        <button 
          onClick={() => setOpen(!open)}
          className="w-full flex justify-between items-center bg-[#E8E0D8]/20 border border-border px-4 py-3 rounded-brand text-brown hover:border-brown transition-colors"
        >
          <span className="font-sans font-medium">{weddingFunction}</span>
          <ChevronDown size={20} className={cn("transition-transform", open ? "rotate-180" : "rotate-0")} />
        </button>
        <AnimatePresence>
          {open && (
            <motion.div 
              initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
              className="absolute top-[105%] left-0 right-0 bg-white border border-border shadow-book rounded-[2px] overflow-hidden"
            >
              <div className="max-h-[240px] overflow-y-auto">
                {functions.map((f) => (
                  <button 
                    key={f}
                    onClick={() => { setWeddingFunction(f); setOpen(false); }}
                    className={cn(
                      "w-full text-left px-4 py-3 text-sm transition-colors",
                      weddingFunction === f ? "bg-brown text-cream" : "text-body-color hover:bg-cream"
                    )}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {weddingFunction === "Custom" && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mt-4">
          <input 
            type="text"
            value={customFunctionName}
            onChange={(e) => setCustomFunctionName(e.target.value)}
            placeholder="Type custom function name..."
            className="w-full px-4 py-3 border border-border rounded-brand text-sm focus:ring-1 focus:ring-brown focus:border-brown outline-none bg-white font-sans"
          />
        </motion.div>
      )}
    </div>
  );
}

function StepChooseCategory() {
  const { category, setCategory } = useStudio();
  const cats = [
    "My Pregnancy Journey",
    "Newborn & First Year",
    "Childhood Adventures",
    "Travel Memories",
    "Birthday Collection",
    "Other Special Memories",
    "Wedding/Anniversary",
    "Festivals"
  ];
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Eyebrow className="mb-4">1. SELECT CATEGORY</Eyebrow>
      <div className="relative z-50">
        <button 
          onClick={() => setOpen(!open)}
          className="w-full flex justify-between items-center bg-[#E8E0D8]/20 border border-border px-4 py-3 rounded-brand text-brown hover:border-brown transition-colors"
        >
          <span className="font-sans font-medium">{category}</span>
          <ChevronDown size={20} className={cn("transition-transform", open ? "rotate-180" : "rotate-0")} />
        </button>
        <AnimatePresence>
          {open && (
            <motion.div 
              initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
              className="absolute top-[105%] left-0 right-0 bg-white border border-border shadow-book rounded-[2px] overflow-hidden"
            >
              <div className="max-h-[240px] overflow-y-auto">
                {cats.map((c) => (
                  <button 
                    key={c}
                    onClick={() => { setCategory(c); setOpen(false); }}
                    className={cn(
                      "w-full text-left px-4 py-3 text-sm transition-colors",
                      category === c ? "bg-brown text-cream" : "text-body-color hover:bg-cream"
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function StepChooseSize() {
  const { selectedSize, setSize } = useStudio();
  const options = [
    { id: "keepsake" as BookSize, price: "Rs. 2,000" },
    { id: "story" as BookSize, price: "Rs. 2,800" },
    { id: "journey" as BookSize, price: "Rs. 3,600" }
  ];

  return (
    <div>
      <Eyebrow className="mb-4">2. CHOOSE SIZE</Eyebrow>
      <div className="flex flex-col gap-3">
        {options.map((opt) => (
          <div
            key={opt.id}
            onClick={() => setSize(opt.id as BookSize)}
            className={cn(
              "border rounded-brand px-6 py-4 flex justify-between items-center cursor-pointer transition-colors",
              selectedSize === opt.id ? "border-brown border-2 bg-brown/5" : "border-border hover:border-brown/50"
            )}
          >
            <div>
              <h3 className="font-serif text-[18px] text-brown">{bookSizeConfig[opt.id].label}</h3>
              <p className="text-sm text-body-color mt-1">{bookSizeConfig[opt.id].dimensions}</p>
            </div>
            <div className="text-right">
              <h3 className="font-serif text-[18px] text-brown">{opt.price}</h3>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DraggableFilmstripThumb({ photo, onRemove }: { photo: Photo, onRemove: (id: string) => void }) {
  const { photoUploadStatuses, retryPhotoUpload } = useStudio();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: photo.id,
    data: { id: photo.id }
  });

  const style = transform ? {
    transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
    zIndex: 999
  } : undefined;

  // Per-photo upload status surfaced from the queue. Drives the small
  // overlay (spinner / red badge) and the per-thumbnail retry control.
  const uploadState = photoUploadStatuses[photo.id];
  const status = uploadState?.status;
  const isUploading = status === "uploading" || status === "pending";
  const isFailed = status === "failed";
  const isUploaded = status === "done";

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      title={isFailed ? (uploadState?.reason || "Upload failed — tap retry") : isUploading ? "Uploading…" : undefined}
      className={cn(
        "w-[64px] shrink-0 aspect-square rounded-brand relative group border cursor-grab active:cursor-grabbing transition-all",
        isDragging ? "opacity-30 border-brown shadow-xl scale-105 z-[1000]" : "border-border bg-[#E8E0D8] hover:border-brown/50",
        isFailed && !isDragging ? "border-red-400 ring-1 ring-red-200" : ""
      )}
    >
      {/* lazy + async decode: with 60+ photos in the filmstrip on a phone,
          decoding every blob to RGBA up front (~17 MB per 2400px JPEG)
          will OOM-kill the tab on iOS Safari. Letting the browser defer
          off-screen thumbnails keeps the decoded-bitmap working set small. */}
      <img
        src={photo.url}
        alt="filmstrip"
        loading="lazy"
        decoding="async"
        className="w-full h-full object-cover pointer-events-none"
      />

      {isUploading && (
        <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none rounded-brand">
          <Loader2 size={16} className="text-white animate-spin" />
        </div>
      )}

      {isFailed && (
        <>
          <div className="absolute inset-0 bg-red-500/20 pointer-events-none rounded-brand" />
          <button
            type="button"
            onPointerDown={(e) => { e.stopPropagation(); }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              retryPhotoUpload(photo.id);
            }}
            className="absolute bottom-1 left-1 z-20 w-5 h-5 rounded-full bg-white text-red-500 border border-red-300 flex items-center justify-center shadow-sm hover:bg-red-50"
            title={uploadState?.reason || "Retry upload"}
            aria-label="Retry upload"
          >
            <RefreshCw size={11} />
          </button>
          <span className="absolute top-1 left-1 z-20 w-4 h-4 rounded-full bg-white text-red-500 flex items-center justify-center pointer-events-none">
            <AlertCircle size={11} />
          </span>
        </>
      )}

      {isUploaded && (
        // Tiny green tick so the user can confirm the photo is safely
        // uploaded — the spec asks for an explicit "uploaded" indicator
        // alongside the uploading and failed states.
        <span
          className="absolute bottom-1 left-1 z-10 w-4 h-4 rounded-full bg-white text-emerald-600 flex items-center justify-center shadow-sm pointer-events-none opacity-90 group-hover:opacity-100"
          title="Uploaded"
          aria-label="Uploaded"
        >
          <CheckCircle2 size={11} />
        </span>
      )}

      {/* Small corner delete button */}
      <button
         onPointerDown={(e) => { e.stopPropagation(); }}
         onClick={(e) => {
           e.preventDefault();
           e.stopPropagation();
           onRemove(photo.id);
         }}
         className="absolute top-1 right-1 w-5 h-5 bg-white/90 border border-border rounded-full flex justify-center items-center opacity-0 group-hover:opacity-100 transition-opacity z-20 hover:bg-red-50 hover:border-red-200 text-brown hover:text-red-500 shadow-sm"
      >
        <X size={12} />
      </button>
    </div>
  );
}

// Filmstrip layout constants. The thumb is w-[64px] and the row uses
// gap-2 (8px), so each item occupies 72px of horizontal space. Render a
// few items past either edge of the visible window so DnD pickup and
// quick scroll feel snappy.
const FILMSTRIP_ITEM_W = 64;
const FILMSTRIP_GAP = 8;
const FILMSTRIP_STRIDE = FILMSTRIP_ITEM_W + FILMSTRIP_GAP;
const FILMSTRIP_OVERSCAN = 4;

// Small wrapper for sticker thumbnails. Stickers are PNGs served from
// /public/stickers/, and with 200+ tiles in the picker plain <img> shows
// a row of blank squares for hundreds of milliseconds while the network
// fetches roll in. Render a spinner over each tile until `load` fires,
// fade in on success, fall back to a small ✕ on error.
function LoadingImg({
  src,
  alt,
  className,
  draggable,
  pointerEventsNone,
}: {
  src: string;
  alt?: string;
  className?: string;
  draggable?: boolean;
  pointerEventsNone?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  return (
    <span className="relative inline-flex items-center justify-center w-full h-full min-w-[16px] min-h-[16px]">
      {!loaded && !errored && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="w-3 h-3 border-2 border-brown/20 border-t-brown/80 rounded-full animate-spin" />
        </span>
      )}
      {errored && (
        <span aria-hidden className="absolute inset-0 flex items-center justify-center text-brown/30 text-[10px] pointer-events-none">
          ✕
        </span>
      )}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={draggable}
        onLoad={() => setLoaded(true)}
        onError={() => setErrored(true)}
        className={cn(
          className,
          pointerEventsNone ? "pointer-events-none" : "",
          "transition-opacity duration-150",
          loaded ? "opacity-100" : "opacity-0",
        )}
      />
    </span>
  );
}

// Variant for stickers placed on the cover. Wrapper has an explicit width
// % set by the parent, but height is auto-derived from the image's natural
// aspect ratio — so we can't reuse `LoadingImg` (its `inline-flex` shell
// would collapse before the image lands). Instead, while loading, reserve
// a small square so the spinner is visible; once the image lands its
// natural h-auto kicks in and the wrapper grows.
function LoadingPlacedSticker({ src, alt }: { src: string; alt?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  return (
    <span className="block w-full">
      {!loaded && !errored && (
        <span
          aria-hidden
          className="block w-full pointer-events-none flex items-center justify-center"
          style={{ aspectRatio: "1 / 1" }}
        >
          <span className="w-3 h-3 border-2 border-brown/20 border-t-brown/80 rounded-full animate-spin" />
        </span>
      )}
      {errored && (
        <span
          aria-hidden
          className="block w-full text-brown/30 text-[10px] flex items-center justify-center"
          style={{ aspectRatio: "1 / 1" }}
        >
          ✕
        </span>
      )}
      <img
        src={src}
        alt={alt}
        draggable={false}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setErrored(true)}
        className={cn(
          "block w-full h-auto pointer-events-none transition-opacity duration-150",
          loaded ? "opacity-100" : "opacity-0 hidden",
        )}
      />
    </span>
  );
}

function StepUploadPhotos() {
  const { photos, intakeRawFiles, removePhoto, uploadProgress, intakeProgress } = useStudio();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Filmstrip virtualization. Only the thumbs in (or just outside) the
  // horizontal viewport are rendered into the DOM. Without this, mounting
  // the studio with 60+ photos creates 60+ <img> elements decoded to RGBA
  // by the browser the moment they're attached — on iPhone Safari that
  // alone is over the per-tab memory ceiling and the OS kills the tab,
  // taking the user back to the onboarding modal silently.
  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const [filmstripScroll, setFilmstripScroll] = useState(0);
  const [filmstripWidth, setFilmstripWidth] = useState(0);
  useEffect(() => {
    const el = filmstripRef.current;
    if (!el) return;
    const onScroll = () => setFilmstripScroll(el.scrollLeft);
    const measure = () => setFilmstripWidth(el.clientWidth);
    measure();
    el.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    } else {
      window.addEventListener("resize", measure);
    }
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", measure);
    };
  }, [photos.length]);

  // Route every raw file through the canonical intake helper so resizing
  // and bounded-concurrency decoding are guaranteed (no caller can bypass
  // them by accident).
  const processFiles = async (rawFiles: File[]) => {
    await intakeRawFiles(rawFiles);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    await processFiles(Array.from(e.target.files));
    // Reset input so the same file can be re-selected
    e.target.value = "";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    // Accept HEIC/HEIF too — Safari/Android often report an empty MIME for
    // those, so a strict `image/*` filter would silently drop iPhone photos.
    const files = Array.from(e.dataTransfer.files).filter(isAcceptableImageFile);
    if (files.length > 0) {
      await processFiles(files);
    }
  };

  return (
    <div>
      <div className="flex justify-between items-end mb-4">
         <Eyebrow>3. FILMSTRIP & UPLOAD</Eyebrow>
         <span className="text-[11px] text-body-color">{photos.length}/60 Photos</span>
      </div>
      
      <div 
        className={cn(
          "border-2 border-dashed rounded-brand p-8 flex flex-col items-center justify-center cursor-pointer transition-all group",
          isDragOver 
            ? "border-brown bg-brown/5 scale-[1.01]" 
            : "border-border bg-[#E8E0D8]/30 hover:border-brown"
        )}
        onClick={() => inputRef.current?.click()}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Upload size={28} className={cn("mb-3 transition-colors", isDragOver ? "text-brown scale-110" : "text-body-color group-hover:text-brown")} />
        <p className={cn("font-sans text-sm transition-colors", isDragOver ? "text-brown font-semibold" : "text-body-color group-hover:text-brown")}>
          {isDragOver ? "Release to add photos!" : "Click or drop photos here"}
        </p>
        <p className="text-[12px] text-body-color/60 mt-1 text-center font-medium">Auto-flow will smartly arrange them</p>
      </div>
      <input type="file" multiple accept="image/*,image/heic,image/heif,.heic,.heif" className="hidden" ref={inputRef} onChange={handleFileChange} />

      {intakeProgress && intakeProgress.total > 0 && (
        <div className="mt-3 px-1">
          <div className="flex items-center gap-2 text-[11px] text-body-color font-medium">
            <Loader2 size={12} className="text-brown animate-spin shrink-0" />
            <div className="flex-1 h-1.5 bg-border rounded-full overflow-hidden">
              <div
                className="h-full bg-brown/70 rounded-full transition-all duration-300"
                style={{ width: `${Math.round((intakeProgress.done / intakeProgress.total) * 100)}%` }}
              />
            </div>
            <span className="whitespace-nowrap tabular-nums">
              Preparing {intakeProgress.done} of {intakeProgress.total} photos…
            </span>
          </div>
          <p className="text-[11px] text-body-color/70 mt-1 ml-[18px]">
            Please wait, your photos are being prepared.
          </p>
        </div>
      )}

      {uploadProgress && uploadProgress.total > 0 && (
        <div className="mt-3 px-1">
          <div className="flex items-center gap-2 text-[11px] text-body-color font-medium">
            <div className="flex-1 h-1.5 bg-border rounded-full overflow-hidden">
              <div
                className="h-full bg-brown/70 rounded-full transition-all duration-300"
                style={{ width: `${Math.round((uploadProgress.done / uploadProgress.total) * 100)}%` }}
              />
            </div>
            <span className="whitespace-nowrap tabular-nums">
              {uploadProgress.done}/{uploadProgress.total} synced
              {uploadProgress.failed > 0 && <span className="text-red-500 ml-1">({uploadProgress.failed} failed)</span>}
            </span>
          </div>
        </div>
      )}

      {photos.length > 0 && (() => {
        // Compute the visible window. Until the container has been measured
        // (filmstripWidth === 0), render a generous initial slice so users
        // who never scroll still see thumbs on first paint — but still
        // capped well below the full list to keep memory bounded.
        const measured = filmstripWidth > 0;
        const visibleStart = measured
          ? Math.max(0, Math.floor(filmstripScroll / FILMSTRIP_STRIDE) - FILMSTRIP_OVERSCAN)
          : 0;
        const visibleEnd = measured
          ? Math.min(
              photos.length,
              Math.ceil((filmstripScroll + filmstripWidth) / FILMSTRIP_STRIDE) +
                FILMSTRIP_OVERSCAN,
            )
          : Math.min(photos.length, 20);
        const leftPad = visibleStart * FILMSTRIP_STRIDE;
        const rightPad = (photos.length - visibleEnd) * FILMSTRIP_STRIDE;
        return (
          <div className="bg-cream/50 border border-border mt-4 p-4 rounded-brand">
            <h4 className="font-sans text-[11px] uppercase tracking-widest text-brown mb-3">Your Filmstrip ({photos.length} photos)</h4>
            <div ref={filmstripRef} className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
              {/* Left spacer reserves layout for thumbs scrolled out to the left. */}
              {leftPad > 0 && <div style={{ width: leftPad, flex: "0 0 auto" }} aria-hidden />}
              {photos.slice(visibleStart, visibleEnd).map((p) => (
                <DraggableFilmstripThumb key={p.id} photo={p} onRemove={removePhoto} />
              ))}
              {/* Right spacer keeps the scroll range honest so the user can
                  reach later photos by scrolling further. */}
              {rightPad > 0 && <div style={{ width: rightPad, flex: "0 0 auto" }} aria-hidden />}
            </div>
            <p className="font-sans text-[11px] text-body-color mt-2 italic capitalize">Drag a photo to any right panel slot to swap. Auto spreads ready below.</p>
          </div>
        );
      })()}
    </div>
  );
}

const TITLE_COLOR_PRESETS: { id: string; hex: string; name: string }[] = [
  { id: "white",  hex: "#FFFFFF", name: "White" },
  { id: "ivory",  hex: "#F8F1E4", name: "Ivory" },
  { id: "black",  hex: "#1A1A1A", name: "Black" },
  { id: "brown",  hex: "#3E2F2F", name: "Brown" },
  { id: "rose",   hex: "#B5485E", name: "Rose" },
  { id: "gold",   hex: "#C49A4D", name: "Gold" },
  { id: "navy",   hex: "#1F2C49", name: "Navy" },
  { id: "forest", hex: "#2F4A36", name: "Forest" },
];

function StepCover() {
  const { 
    coverTitle, setCoverTitle, coverColor, setCoverColor, titleColor, setTitleColor, coverFont, setCoverFont, 
    showYear, setShowYear, coverYear, setCoverYear,
    coverPhoto, setCoverPhoto, coverMode, setCoverMode, titlePosition, setTitlePosition,
    coverTitleSize, setCoverTitleSize,
    coverSubview, setCoverSubview,
    introMode, setIntroMode, introText, setIntroText, introImage, setIntroImage,
    stageAuxPhoto,
  } = useStudio();
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hexInput, setHexInput] = useState(coverColor);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [titlePickerOpen, setTitlePickerOpen] = useState(false);
  const [titleHexInput, setTitleHexInput] = useState(titleColor);
  const titlePickerRef = useRef<HTMLDivElement>(null);
  const introInputRef = useRef<HTMLInputElement>(null);
  // Surfaces failures from cover/intro upload staging the moment they
  // happen, so users aren't confused when they later try to generate a
  // PDF and the photo is missing from the server.
  const [auxToast, setAuxToast] = useState<string | null>(null);

  useEffect(() => {
    setHexInput(coverColor);
  }, [coverColor]);

  useEffect(() => {
    setTitleHexInput(titleColor);
  }, [titleColor]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (!titlePickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (titlePickerRef.current && !titlePickerRef.current.contains(e.target as Node)) {
        setTitlePickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [titlePickerOpen]);

  const handleIntroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Resize the picked file before doing anything else so we never hold the
    // original 4-6K-pixel JPEG in memory beyond the brief decode step.
    // `null` means the file was an undecodable HEIC/HEIF on this browser —
    // surface a friendly toast rather than silently passing raw bytes on.
    const resized = await resizeImageFile(file);
    if (!resized) {
      setAuxToast("Couldn't read that photo. Please try another one.");
      return;
    }
    if (introImage?.url?.startsWith("blob:")) {
      URL.revokeObjectURL(introImage.url);
    }
    const blobUrl = URL.createObjectURL(resized);
    const img = new Image();
    img.onload = () => {
      const id = "intro_" + Math.random().toString(36).substring(7);
      setIntroImage({
        id,
        url: blobUrl,
        isPortrait: img.height > img.width,
      });
      setIntroMode("image");
      // Stage the resized blob through the upload queue so the photos bucket
      // has it on hand for the upload-first PDF flow (and so the in-memory
      // blob URL is no longer the only copy of the image).
      stageAuxPhoto(id, resized).then((hash) => {
        if (!hash) {
          setAuxToast("Couldn't upload your intro photo. Please try again.");
        }
      }).catch(() => {
        setAuxToast("Couldn't upload your intro photo. Please try again.");
      });
    };
    img.src = blobUrl;
  };

  const removeIntro = () => {
    if (introImage?.url?.startsWith("blob:")) URL.revokeObjectURL(introImage.url);
    setIntroImage(null);
    setIntroText("");
    setIntroMode("none");
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const resized = await resizeImageFile(file);
    if (!resized) {
      setAuxToast("Couldn't read that photo. Please try another one.");
      return;
    }
    if (coverPhoto?.url?.startsWith("blob:")) {
      URL.revokeObjectURL(coverPhoto.url);
    }
    const blobUrl = URL.createObjectURL(resized);
    const img = new Image();
    img.onload = () => {
      const id = "cover_" + Math.random().toString(36).substring(7);
      setCoverPhoto({
        id,
        url: blobUrl,
        isPortrait: img.height > img.width,
      });
      // Stage through the upload queue so the photos bucket has it for the
      // server-side PDF generator to fetch.
      stageAuxPhoto(id, resized).then((hash) => {
        if (!hash) {
          setAuxToast("Couldn't upload your cover photo. Please try again.");
        }
      }).catch(() => {
        setAuxToast("Couldn't upload your cover photo. Please try again.");
      });
    };
    img.src = blobUrl;
  };

  const colors = COVER_COLORS;
  const isCustomColor = !isPastelHex(coverColor);
  const isCustomTitleColor = !TITLE_COLOR_PRESETS.some(c => c.hex.toUpperCase() === titleColor.toUpperCase());
  const fonts = COVER_FONTS;

  return (
    <div>
      <Eyebrow className="mb-4">4. COVER</Eyebrow>
      <div className="flex items-center bg-white/80 backdrop-blur-sm p-1 rounded-full border border-border/40 shadow-sm mb-6 w-fit">
        <button
          type="button"
          onClick={() => setCoverSubview("cover")}
          className={cn(
            "px-6 py-2 rounded-full text-xs font-bold tracking-widest uppercase transition-all duration-300",
            coverSubview === "cover" ? "bg-brown text-white shadow-md" : "text-body-color/60 hover:text-brown"
          )}
        >
          Cover
        </button>
        <button
          type="button"
          onClick={() => setCoverSubview("intro")}
          className={cn(
            "px-6 py-2 rounded-full text-xs font-bold tracking-widest uppercase transition-all duration-300",
            coverSubview === "intro" ? "bg-brown text-white shadow-md" : "text-body-color/60 hover:text-brown"
          )}
        >
          Intro Page
        </button>
      </div>

      {coverSubview === "intro" ? (
        <div className="flex flex-col gap-6">
          <div>
            <Eyebrow className="mb-2 text-body-color">INTRO TITLE (FROM COVER)</Eyebrow>
            <div className="w-full border border-border rounded-brand px-4 py-3 bg-cream/40 font-sans text-body text-brown/70 italic">
              {coverTitle || "Your Title"}
            </div>
            <p className="mt-1 text-[11px] text-body-color/60">Mirrors the cover title — edit it from the Cover tab.</p>
          </div>

          {introMode === "none" && (
            <div>
              <Eyebrow className="mb-2 text-body-color">ADD CONTENT</Eyebrow>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => introInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 bg-brown text-cream rounded-brand text-sm hover:bg-[#2A1E1E] transition-colors"
                >
                  <ImagePlus size={16} /> Add Image
                </button>
                <button
                  type="button"
                  onClick={() => setIntroMode("text")}
                  className="flex items-center gap-2 px-4 py-2 bg-cream text-brown border border-brown/30 rounded-brand text-sm hover:bg-white transition-colors"
                >
                  <Plus size={16} /> Add Text
                </button>
              </div>
            </div>
          )}

          {introMode === "image" && introImage && (
            <div>
              <Eyebrow className="mb-2 text-body-color">INTRO IMAGE</Eyebrow>
              <div className="flex flex-col gap-3">
                <div className="w-full max-w-[260px] border border-border/60 rounded-brand overflow-hidden bg-white">
                  <img src={introImage.url} alt="Intro" loading="lazy" decoding="async" className="w-full h-auto object-contain" />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => introInputRef.current?.click()}
                    className="flex items-center gap-2 px-4 py-2 bg-brown text-cream rounded-brand text-sm hover:bg-[#2A1E1E] transition-colors"
                  >
                    <Upload size={16} /> Replace
                  </button>
                  <button onClick={removeIntro} type="button" className="text-[11px] text-red-500 underline uppercase tracking-widest font-bold">Remove</button>
                </div>
              </div>
            </div>
          )}

          {introMode === "text" && (
            <div>
              <Eyebrow className="mb-2 text-body-color">INTRO TEXT</Eyebrow>
              <textarea
                value={introText}
                onChange={(e) => setIntroText(e.target.value.substring(0, 500))}
                placeholder="A short message for the inside of your book..."
                rows={5}
                className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-body text-brown focus:border-brown focus:outline-none transition-colors resize-none"
              />
              <div className="flex justify-between items-center mt-2">
                <span className="text-[11px] text-body-color/60">{introText.length} / 500</span>
                <button onClick={removeIntro} type="button" className="text-[11px] text-red-500 underline uppercase tracking-widest font-bold">Remove</button>
              </div>
            </div>
          )}

          <input type="file" className="hidden" ref={introInputRef} onChange={handleIntroUpload} accept="image/*,image/heic,image/heif,.heic,.heif" />
        </div>
      ) : (
      <div className="flex flex-col gap-8">
        {/* Title & Position */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <Eyebrow className="mb-2 text-body-color">BOOK TITLE</Eyebrow>
            <textarea 
              value={coverTitle} 
              onChange={(e) => setCoverTitle(e.target.value.substring(0, 100))} 
              placeholder="Our First Year" 
              rows={2}
              className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-body text-brown focus:border-brown focus:outline-none transition-colors resize-none" 
            />
          </div>
          <div>
            <Eyebrow className="mb-2 text-body-color">TITLE POSITION</Eyebrow>
            <select 
              value={titlePosition} 
              onChange={(e) => setTitlePosition(e.target.value as any)}
              className="w-full border border-border rounded-brand px-4 py-2 bg-white font-sans text-sm text-brown focus:outline-none"
            >
              <option value="top">Top</option>
              <option value="middle">Middle</option>
              <option value="bottom">Bottom</option>
            </select>
          </div>
          <div>
            <Eyebrow className="mb-2 text-body-color">TITLE SIZE</Eyebrow>
            <div className="flex gap-1.5">
              {["XS", "S", "M", "L", "XL"].map((size) => (
                <button
                  key={size}
                  onClick={() => setCoverTitleSize(size as any)}
                  className={cn(
                    "w-10 h-10 rounded-brand border text-xs font-bold transition-all",
                    coverTitleSize === size 
                      ? "bg-brown border-brown text-white shadow-sm" 
                      : "bg-white border-border text-body-color hover:border-brown/50"
                  )}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-3 h-full pt-6 flex-wrap">
              <input type="checkbox" id="showYear" checked={showYear} onChange={(e) => setShowYear(e.target.checked)} className="w-4 h-4 rounded-brand" />
              <label htmlFor="showYear" className="text-sm text-body-color">Show year on cover</label>
              {showYear && (
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  value={coverYear}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                    setCoverYear(digits);
                  }}
                  className="w-20 px-2 py-1 border border-border rounded-brand text-sm text-body-color focus:outline-none focus:border-brown"
                  placeholder="2026"
                />
              )}
            </div>
          </div>
        </div>

        {/* Title Colour — same UI pattern as Cover Colour below */}
        <div>
           <Eyebrow className="mb-2 text-body-color">TITLE COLOUR</Eyebrow>
           <div className="flex flex-wrap items-center gap-2">
             {TITLE_COLOR_PRESETS.map((c) => (
               <button
                 key={c.id}
                 type="button"
                 title={c.name}
                 className={cn(
                   "w-9 h-9 rounded-full flex items-center justify-center transition-all border border-black/10",
                   titleColor.toUpperCase() === c.hex.toUpperCase() ? "ring-2 ring-offset-2 ring-brown scale-110" : "hover:scale-105"
                 )}
                 style={{ backgroundColor: c.hex }}
                 onClick={() => setTitleColor(c.hex)}
               >
                 {titleColor.toUpperCase() === c.hex.toUpperCase() && (
                   <Check size={14} style={{ color: c.hex.toUpperCase() === "#FFFFFF" || c.hex.toUpperCase() === "#F8F1E4" ? "#3E2F2F" : "#FFFFFF" }} />
                 )}
               </button>
             ))}
             <div className="relative" ref={titlePickerRef}>
               <button
                 type="button"
                 title="Custom title colour"
                 onClick={() => setTitlePickerOpen(o => !o)}
                 className={cn(
                   "w-9 h-9 rounded-full flex items-center justify-center transition-all border border-dashed border-brown/40 bg-white text-brown/60 hover:text-brown hover:border-brown",
                   isCustomTitleColor && "ring-2 ring-offset-2 ring-brown scale-110 border-solid border-black/10 text-transparent hover:text-transparent"
                 )}
                 style={isCustomTitleColor ? { backgroundColor: titleColor } : undefined}
               >
                 {isCustomTitleColor ? <Check size={14} className="text-brown" /> : <Plus size={16} />}
               </button>
               {titlePickerOpen && (
                 <div className="absolute z-50 top-full left-0 mt-2 p-3 bg-white border border-border rounded-brand shadow-book w-[200px]">
                   <Eyebrow className="mb-2 text-body-color text-[10px]">CUSTOM COLOUR</Eyebrow>
                   <div className="flex items-center gap-2">
                     <input
                       type="color"
                       value={normalizeHex(titleColor) || DEFAULT_TITLE_COLOR}
                       onChange={(e) => {
                         const v = e.target.value.toUpperCase();
                         setTitleColor(v);
                         setTitleHexInput(v);
                       }}
                       className="w-10 h-10 rounded-brand border border-border cursor-pointer bg-white p-0"
                     />
                     <input
                       type="text"
                       value={titleHexInput}
                       onChange={(e) => {
                         const raw = e.target.value;
                         setTitleHexInput(raw);
                         const norm = normalizeHex(raw);
                         if (norm) setTitleColor(norm);
                       }}
                       onBlur={() => {
                         const norm = normalizeHex(titleHexInput);
                         if (norm) {
                           setTitleHexInput(norm);
                           setTitleColor(norm);
                         } else {
                           setTitleHexInput(titleColor);
                         }
                       }}
                       placeholder="#FFFFFF"
                       className="flex-1 min-w-0 border border-border rounded-brand px-2 py-1.5 font-mono text-xs text-brown uppercase focus:border-brown focus:outline-none"
                     />
                   </div>
                 </div>
               )}
             </div>
           </div>
        </div>

        {/* Cover Photo */}
        <div>
           <Eyebrow className="mb-3 text-body-color">COVER PHOTO</Eyebrow>
           <div className="flex flex-col gap-4">
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => coverInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2 bg-brown text-cream rounded-brand text-sm hover:bg-[#2A1E1E] transition-colors"
                >
                  <Upload size={16} /> {coverPhoto ? "Change Photo" : "Upload Photo"}
                </button>
                {coverPhoto && (
                  <button onClick={() => setCoverPhoto(null)} className="text-[11px] text-red-500 underline uppercase tracking-widest font-bold">Remove</button>
                )}
              </div>
              
              {coverPhoto && (
                <div className="flex gap-2">
                  <button 
                    onClick={() => setCoverMode("split")}
                    className={cn("px-4 py-1.5 rounded-full text-xs font-medium border transition-colors", coverMode === "split" ? "bg-brown text-cream border-brown" : "border-border text-body-color")}
                  >
                    Natural (Split)
                  </button>
                  <button 
                    onClick={() => setCoverMode("full")}
                    className={cn("px-4 py-1.5 rounded-full text-xs font-medium border transition-colors", coverMode === "full" ? "bg-brown text-cream border-brown" : "border-border text-body-color")}
                  >
                    Full Bleed
                  </button>
                </div>
              )}
           </div>
           <input type="file" className="hidden" ref={coverInputRef} onChange={handleCoverUpload} accept="image/*,image/heic,image/heif,.heic,.heif" />
        </div>

        {/* existing Color/Font/Year controls continue */}
        <div>
           <Eyebrow className="mb-2 text-body-color">COVER COLOUR</Eyebrow>
           <div className="flex flex-wrap items-center gap-2">
             {colors.map((c) => (
               <button
                 key={c.id}
                 title={c.name}
                 className={cn("w-9 h-9 rounded-full flex items-center justify-center transition-all border border-black/5", coverColor.toUpperCase() === c.hex.toUpperCase() ? "ring-2 ring-offset-2 ring-brown scale-110" : "hover:scale-105")}
                 style={{ backgroundColor: c.hex }}
                 onClick={() => setCoverColor(c.hex)}
               >
                 {coverColor.toUpperCase() === c.hex.toUpperCase() && <Check size={14} className="text-brown" />}
               </button>
             ))}
             <div className="relative" ref={pickerRef}>
               <button
                 type="button"
                 title="Custom colour"
                 onClick={() => setPickerOpen(o => !o)}
                 className={cn(
                   "w-9 h-9 rounded-full flex items-center justify-center transition-all border border-dashed border-brown/40 bg-white text-brown/60 hover:text-brown hover:border-brown",
                   isCustomColor && "ring-2 ring-offset-2 ring-brown scale-110 border-solid border-black/5 text-transparent hover:text-transparent"
                 )}
                 style={isCustomColor ? { backgroundColor: coverColor } : undefined}
               >
                 {isCustomColor ? <Check size={14} className="text-brown" /> : <Plus size={16} />}
               </button>
               {pickerOpen && (
                 <div className="absolute z-50 top-full left-0 mt-2 p-3 bg-white border border-border rounded-brand shadow-book w-[200px]">
                   <Eyebrow className="mb-2 text-body-color text-[10px]">CUSTOM COLOUR</Eyebrow>
                   <div className="flex items-center gap-2">
                     <input
                       type="color"
                       value={normalizeHex(coverColor) || "#F5EDE0"}
                       onChange={(e) => {
                         const v = e.target.value.toUpperCase();
                         setCoverColor(v);
                         setHexInput(v);
                       }}
                       className="w-10 h-10 rounded-brand border border-border cursor-pointer bg-white p-0"
                     />
                     <input
                       type="text"
                       value={hexInput}
                       onChange={(e) => {
                         const raw = e.target.value;
                         setHexInput(raw);
                         const norm = normalizeHex(raw);
                         if (norm) setCoverColor(norm);
                       }}
                       onBlur={() => {
                         const norm = normalizeHex(hexInput);
                         if (norm) {
                           setHexInput(norm);
                           setCoverColor(norm);
                         } else {
                           setHexInput(coverColor);
                         }
                       }}
                       placeholder="#FADADD"
                       className="flex-1 min-w-0 border border-border rounded-brand px-2 py-1.5 font-mono text-xs text-brown uppercase focus:border-brown focus:outline-none"
                     />
                   </div>
                 </div>
               )}
             </div>
           </div>
        </div>
        <div>
           <Eyebrow className="mb-2 text-body-color">COVER FONT</Eyebrow>
           <CoverFontDropdown
             value={coverFont}
             onChange={(id) => setCoverFont(id)}
           />
        </div>

        {/* Stickers — adds a sticker to the currently-targeted cover face. The
            user can then drag/resize/rotate/layer/delete it directly on the
            cover preview. */}
        <StickerPickerSection />
      </div>
      )}
      <MobileToast message={auxToast} onDismiss={() => setAuxToast(null)} />
    </div>
  );
}

/**
 * Sticker picker shown in the Cover step. Users pick a target face (front or
 * back), optionally search by name or category, and tap a thumbnail to drop
 * the sticker on the cover preview. Categories are collapsed by default to
 * keep the panel scannable; while a search query is active all matching
 * categories are auto-expanded.
 */
function StickerPickerSection() {
  const { stickers, addSticker } = useStudio();
  const [targetFace, setTargetFace] = useState<"front" | "back">("front");
  const [query, setQuery] = useState("");
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});

  const grouped = getStickersByCategory();
  const q = query.trim().toLowerCase();
  const filteredGroups = q
    ? grouped
        .map(g => ({
          category: g.category,
          items: g.items.filter(it =>
            it.name.toLowerCase().includes(q) ||
            it.category.toLowerCase().includes(q)
          ),
        }))
        .filter(g => g.items.length > 0)
    : grouped;

  const isOpen = (cat: string) => (q ? true : !!openCats[cat]);
  const toggleCat = (cat: string) =>
    setOpenCats(prev => ({ ...prev, [cat]: !prev[cat] }));

  const onPick = (sticker: StickerAsset) => {
    addSticker(sticker.id, targetFace);
  };

  const countOnFace = stickers.filter(s => s.face === targetFace).length;

  return (
    <div>
      <Eyebrow className="mb-2 text-body-color">STICKERS</Eyebrow>

      {/* Face toggle */}
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[11px] text-body-color/60 uppercase tracking-widest font-bold">Add to:</span>
        <div className="inline-flex rounded-full border border-border/60 bg-white p-0.5">
          {(["front", "back"] as const).map(f => (
            <button
              key={f}
              type="button"
              onClick={() => setTargetFace(f)}
              className={cn(
                "px-3 py-1 rounded-full text-[11px] font-bold tracking-widest uppercase transition-colors",
                targetFace === f ? "bg-brown text-cream" : "text-body-color hover:text-brown"
              )}
            >
              {f}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-body-color/60 ml-auto">
          {countOnFace} on {targetFace}
        </span>
      </div>

      {/* Search */}
      <div className="relative mb-3">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-body-color/50" />
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search stickers…"
          className="w-full pl-9 pr-3 py-2 border border-border rounded-brand bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none transition-colors"
        />
      </div>

      {/* Category sections */}
      <div className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
        {filteredGroups.length === 0 && (
          <div className="text-center text-body-color/60 text-sm py-6">
            No stickers match &ldquo;{query}&rdquo;.
          </div>
        )}
        {filteredGroups.map(g => {
          const open = isOpen(g.category);
          return (
            <div key={g.category} className="shrink-0 border border-border/40 rounded-brand bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => toggleCat(g.category)}
                className="w-full flex items-center justify-between px-3 py-2 hover:bg-cream transition-colors"
              >
                <span className="text-[11px] font-bold tracking-widest uppercase text-brown">
                  {g.category}
                  <span className="ml-2 text-body-color/50">{g.items.length}</span>
                </span>
                {open ? <ChevronUp size={14} className="text-body-color/60" /> : <ChevronDown size={14} className="text-body-color/60" />}
              </button>
              {open && (
                <div className="grid grid-cols-4 gap-2 p-2 border-t border-border/40 bg-cream/40">
                  {g.items.map(it => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => onPick(it)}
                      title={`${it.name} — Add to ${targetFace}`}
                      className="aspect-square bg-white rounded-md border border-border/40 hover:border-brown hover:shadow-sm transition-all p-1 flex items-center justify-center"
                    >
                      <LoadingImg
                        src={it.url}
                        alt={it.name}
                        className="max-w-full max-h-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CoverFontDropdown({ value, onChange }: { value: CoverFontId, onChange: (id: CoverFontId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = COVER_FONTS.find(f => f.id === value) || COVER_FONTS[0];

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 px-4 py-2.5 rounded-brand border border-border bg-white text-brown hover:border-brown/50 transition-colors"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={cn("text-base truncate", selected.cssClass)}>{selected.label}</span>
        <ChevronDown className={cn("w-4 h-4 transition-transform shrink-0", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute z-50 mt-1 w-full max-h-72 overflow-y-auto rounded-brand border border-border bg-white shadow-card"
        >
          {COVER_FONTS.map(f => (
            <button
              key={f.id}
              type="button"
              role="option"
              aria-selected={f.id === value}
              onClick={() => { onChange(f.id); setOpen(false); }}
              className={cn(
                "w-full text-left px-4 py-2.5 text-base hover:bg-cream transition-colors flex items-center justify-between gap-2",
                f.id === value && "bg-cream",
                f.cssClass,
              )}
            >
              <span className="truncate">{f.label}</span>
              {f.id === value && <Check className="w-4 h-4 text-brown shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StepReviewPages() {
  const { currentSpread, setCurrentSpread, pageCount, bookSpreads, updateSpreadLayout, selectedSize } = useStudio();
  const maxSpreads = pageCount / 2;

  const currentSpreadIdx = currentSpread - 1;
  const spreadData = bookSpreads[currentSpreadIdx] || { leftPage: { layout: 'blank', photoIds: [] }, rightPage: { layout: 'blank', photoIds: [] } };

  // All available layout options with their display labels
  const LAYOUT_OPTIONS: Array<{ value: string; label: string }> = [
    { value: "One Photo",          label: "One Photo" },
    { value: "Full Page",          label: "Full Page" },
    { value: "Side by Side",       label: "Side by side" },
    { value: "Stacked",            label: "Stacked" },
    { value: "Big + Small",        label: "Big + Small" },
    { value: "One Big, Two Small", label: "One Big, Two Small" },
    { value: "6 Photo Grid",       label: "6 Photo Grid" },
    { value: "9 Photo Grid",       label: "9 Photo Grid" },
  ];

  return (
    <div>
      <Eyebrow className="mb-4">6. EDIT SPREADS</Eyebrow>
      
      <div className="flex items-center justify-between mb-6">
        <button onClick={() => setCurrentSpread(Math.max(1, currentSpread - 1))} disabled={currentSpread === 1} className="w-10 h-10 border border-border text-brown hover:bg-cream flex items-center justify-center disabled:opacity-30 rounded-brand"><ChevronLeft size={20} /></button>
        <span className="font-sans text-sm text-body-color font-medium">SPREAD {currentSpread} / {maxSpreads}</span>
        <button onClick={() => setCurrentSpread(Math.min(maxSpreads, currentSpread + 1))} disabled={currentSpread === maxSpreads} className="w-10 h-10 border border-border text-brown hover:bg-cream flex items-center justify-center disabled:opacity-30 rounded-brand"><ChevronRight size={20} /></button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
         <div className="bg-white border border-border/40 p-4 rounded-brand shadow-sm">
            <Eyebrow className="mb-4 text-body-color/70 flex items-center gap-2">
              <span className="w-1 h-1 rounded-full bg-brown/30" />
              LEFT PAGE
            </Eyebrow>
            <div className="flex flex-row overflow-x-auto gap-2 pb-2">
               {LAYOUT_OPTIONS.map(opt => {
                 const isSelected = spreadData.leftPage.layout === opt.value;
                 return (
                   <button
                     key={opt.value}
                     onClick={() => updateSpreadLayout(currentSpreadIdx, 'leftPage', opt.value as any)}
                     className={cn(
                       "flex-shrink-0 w-[84px] py-4 flex flex-col items-center gap-2 border transition-all duration-200 rounded-brand",
                       isSelected
                         ? "bg-brown border-brown shadow-md"
                         : "bg-white border-border/40 hover:border-brown/30"
                     )}
                   >
                     <div className="flex items-center justify-center">
                       <LayoutDiagram 
                         layout={opt.value as any} 
                         isLandscape={selectedSize === "journey"} 
                         isSelected={isSelected}
                       />
                     </div>
                     <span className={cn(
                       "text-[9px] uppercase tracking-wider font-bold text-center leading-tight transition-colors px-1",
                       isSelected ? "text-white" : "text-body-color/70"
                     )}>
                       {opt.label}
                     </span>
                   </button>
                 );
               })}
            </div>
         </div>

         <div className="bg-white border border-border/40 p-4 rounded-brand shadow-sm">
            <Eyebrow className="mb-4 text-body-color/70 flex items-center gap-2">
              <span className="w-1 h-1 rounded-full bg-brown/30" />
              RIGHT PAGE
            </Eyebrow>
            <div className="flex flex-row overflow-x-auto gap-2 pb-2">
               {LAYOUT_OPTIONS.map(opt => {
                 const isSelected = spreadData.rightPage.layout === opt.value;
                 return (
                   <button
                     key={opt.value}
                     onClick={() => updateSpreadLayout(currentSpreadIdx, 'rightPage', opt.value as any)}
                     className={cn(
                       "flex-shrink-0 w-[84px] py-4 flex flex-col items-center gap-2 border transition-all duration-200 rounded-brand",
                       isSelected
                         ? "bg-brown border-brown shadow-md"
                         : "bg-white border-border/40 hover:border-brown/30"
                     )}
                   >
                     <div className="flex items-center justify-center">
                       <LayoutDiagram 
                         layout={opt.value as any} 
                         isLandscape={selectedSize === "journey"} 
                         isSelected={isSelected}
                       />
                     </div>
                     <span className={cn(
                       "text-[9px] uppercase tracking-wider font-bold text-center leading-tight transition-colors px-1",
                       isSelected ? "text-white" : "text-body-color/70"
                     )}>
                       {opt.label}
                     </span>
                   </button>
                 );
               })}
            </div>
         </div>
      </div>
    </div>
  );
}

function StepPageCount() {
  const { pageCount, setPageCount, totalPrice } = useStudio();
  const handleSub = () => setPageCount(Math.max(24, pageCount - 4));
  const handleAdd = () => setPageCount(Math.min(100, pageCount + 4));
  const extra = pageCount - 24;

  return (
    <div>
      <Eyebrow className="mb-4">7. PAGE COUNT</Eyebrow>
      <div className="border border-border rounded-brand px-6 py-4 flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
        <div className="flex justify-between w-full sm:w-auto items-start">
          <div>
            <h3 className="font-serif text-[20px] text-brown">{pageCount} Pages</h3>
            <p className="text-sm text-body-color mt-1">Base: 24 · Extra: {extra}</p>
          </div>
          <div className="md:hidden text-right">
            <h3 className="font-serif text-[20px] text-brown leading-none">Rs. {totalPrice.toLocaleString("en-IN")}</h3>
            <p className="text-[11px] font-sans font-bold tracking-widest text-body-color/70 mt-1">TOTAL</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
           <button onClick={handleSub} disabled={extra === 0} className="w-8 h-8 rounded-brand border border-border flex items-center justify-center text-brown disabled:opacity-30"><Minus size={16} /></button>
           <span className="text-sm text-body-color w-[48px] text-center font-medium">+4 PGS</span>
           <button onClick={handleAdd} className="w-8 h-8 rounded-brand border border-border flex items-center justify-center text-brown hover:bg-cream"><Plus size={16} /></button>
        </div>
      </div>
    </div>
  );
}

function BagIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>
    </svg>
  );
}

function formatRelativeAgo(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

function SaveStatusPill({ size = "md" }: { size?: "sm" | "md" }) {
  const {
    currentBookSaveStatus,
    currentBookSaveError,
    currentBookLastSavedAt,
    retryCurrentBookSave,
    photos,
    coverPhoto,
    introImage,
    bookSpreads,
    coverTitle,
    spineText,
    introMode,
    introText,
    uploadProgress,
    uploadsInFlight,
  } = useStudio();
  const { data: session } = useSession();

  // Tick once a minute so "Saved 12s ago" stays fresh without re-rendering
  // the studio on every animation frame.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Auto-save only runs when signed in — show no indicator otherwise so we
  // don't confuse anonymous users just browsing the studio.
  if (!session?.user) return null;

  // Hide the indicator entirely until the user starts customizing — empty
  // studio doesn't auto-save and showing "Idle" would just be noise. Match
  // the broader trigger used by the auto-save effect (photos, layouts, OR
  // text/title/spine edits) so text-only edits also surface the pill.
  const hasContent =
    photos.length > 0 ||
    !!coverPhoto ||
    !!introImage ||
    bookSpreads.length > 0 ||
    (coverTitle && coverTitle.trim().length > 0) ||
    (spineText && spineText.trim().length > 0) ||
    (introMode !== "none" && introText && introText.trim().length > 0);
  if (!hasContent) return null;

  const small = size === "sm";
  const base = small
    ? "text-[10px] px-2 py-1"
    : "text-[11px] px-3 py-1.5";

  if (currentBookSaveStatus === "saving") {
    // When the in-flight save is gated on photo uploads, surface the
    // progress count so the wait feels comprehensible. Without this the
    // pill just sits on "Saving…" for the full duration of a large batch
    // and users assume the studio is hung.
    const showCount =
      uploadsInFlight && uploadProgress && uploadProgress.total > 0;
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-cream text-brown font-sans font-medium tracking-wide",
          base,
        )}
        aria-live="polite"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-brown animate-pulse" />
        {showCount
          ? `Uploading ${uploadProgress!.done} of ${uploadProgress!.total}…`
          : "Saving to Drive…"}
      </div>
    );
  }

  if (currentBookSaveStatus === "error") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-sans font-medium tracking-wide max-w-[360px]",
          base,
        )}
        role="status"
      >
        <span className="truncate">
          Save failed{currentBookSaveError ? ` — ${currentBookSaveError}` : ""}
        </span>
        <button
          type="button"
          onClick={() => {
            retryCurrentBookSave().catch(() => {
              // surfaced via state
            });
          }}
          className="underline font-bold uppercase tracking-wider shrink-0"
        >
          Retry
        </button>
      </div>
    );
  }

  if (currentBookSaveStatus === "saved") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-sans font-medium tracking-wide",
          base,
        )}
        aria-live="polite"
      >
        <Check size={small ? 10 : 12} />
        <span>
          Saved
          {currentBookLastSavedAt
            ? ` ${formatRelativeAgo(currentBookLastSavedAt, now)}`
            : ""}
        </span>
      </div>
    );
  }

  // idle but content exists — book is queued for first auto-save (or about to
  // be). Show a soft hint so the indicator is always visible while editing.
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-cream/60 text-body-color border border-border font-sans font-medium tracking-wide",
        base,
      )}
      aria-live="polite"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-body-color/40" />
      Auto-save on
    </div>
  );
}

function StickyCheckoutBar() {
  const { currentItemPrice, selectedSize, pageCount, bag, addCurrentBookToBag, showCheckout, setShowCheckout, editingBagItemId, photos } = useStudio();
  const [showBag, setShowBag] = useState(false);

  const hasBook = photos.length > 0;

  return (
    <>
      {/* Desktop Sticky Bar */}
      <div className="hidden md:flex sticky bottom-0 left-0 right-0 bg-white border-t border-border px-6 py-4 justify-between items-center z-30 shadow-[0_-4px_12px_rgba(0,0,0,0.03)]">
        <div className="flex items-center gap-6">
          <div>
            <Eyebrow className="mb-1 text-body-color">CURRENT BOOK</Eyebrow>
            <div className="font-serif text-[22px] text-brown tracking-tight leading-none">Rs. {currentItemPrice.toLocaleString("en-IN")}</div>
            <p className="text-sm text-body-color mt-1">{bookSizeConfig[selectedSize].label} · {pageCount} ps</p>
          </div>
          <SaveStatusPill />
        </div>

        <div className="flex items-center gap-3">
          <button 
            onClick={() => setShowBag(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-cream text-brown rounded-full border border-brown/20 hover:bg-brown hover:text-cream transition-all group relative"
          >
            <BagIcon size={18} />
            {bag.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-brown text-cream text-[9px] font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-white group-hover:bg-cream group-hover:text-brown transition-colors">{bag.length}</span>
            )}
            <span className="text-xs font-bold tracking-widest uppercase">Bag</span>
          </button>

          <Button 
            variant="primary"
            onClick={addCurrentBookToBag}
            className="px-6"
            disabled={!hasBook}
          >
            {editingBagItemId ? "UPDATE IN BAG" : "ADD TO BAG"}
          </Button>
        </div>
      </div>

      {/* Mobile Fixed Bottom Action Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-[100] bg-white border-t border-border shadow-[0_-4px_20px_rgba(0,0,0,0.08)] px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2">
          <div className="flex justify-center">
            <SaveStatusPill size="sm" />
          </div>
          <div className="flex gap-3 items-center">
            <Button 
              variant="primary"
              onClick={addCurrentBookToBag}
              className="flex-1 h-[48px] shadow-sm"
              disabled={!hasBook}
            >
              {editingBagItemId ? "UPDATE IN BAG" : "ADD TO BAG"}
            </Button>
          </div>
        </div>
      </div>

      {/* Floating Bag Button (mobile + desktop for quick access) */}
      <div className="md:hidden fixed right-4 z-50" style={{ bottom: "calc(120px + env(safe-area-inset-bottom))" }}>
        <button 
          onClick={() => setShowBag(true)}
          className="w-12 h-12 bg-white text-brown rounded-full shadow-xl flex items-center justify-center border border-border relative active:scale-95 transition-transform"
        >
          <BagIcon size={20} />
          {bag.length > 0 && (
            <span className="absolute -top-1 -right-1 bg-brown text-cream text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-white">{bag.length}</span>
          )}
        </button>
      </div>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {showBag && <BagSummaryOverlay onClose={() => setShowBag(false)} />}
          {showCheckout && <CheckoutModal onClose={() => setShowCheckout(false)} />}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}

function BagSummaryOverlay({ onClose }: { onClose: () => void }) {
  const { bag, removeFromBag, loadBookFromBag, setShowCheckout, bookSaveStates, currentBookId, currentBookSaveStatus, retryBookSave } = useStudio();
  const { data: session } = useSession();
  const [showAuth, setShowAuth] = useState(false);
  const bagTotal = bag.reduce((s, i) => s + i.price, 0);

  // Effective save status for a bag item — fall back to currentBookSaveStatus
  // when the item is the one currently loaded in the studio (so users see
  // upload-queue activity reflected here too).
  const itemStatus = (id: string) => {
    if (id === currentBookId) return { status: currentBookSaveStatus, error: null as string | null };
    const s = bookSaveStates[id];
    if (!s) return { status: "idle" as const, error: null };
    return { status: s.status, error: s.error };
  };

  const anyFailed = bag.some((b) => itemStatus(b.id).status === "error");
  const anySaving = bag.some((b) => itemStatus(b.id).status === "saving");

  const handleCheckout = () => {
    if (!session?.user) {
      setShowAuth(true);
      return;
    }
    if (anyFailed) {
      // The button is disabled in this state, but guard anyway.
      return;
    }
    onClose();
    setShowCheckout(true);
  };

  const handleAuthSuccess = () => {
    setShowAuth(false);
    onClose();
    setShowCheckout(true);
  };
  
  return (
    <>
      <motion.div 
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] bg-brown/20 backdrop-blur-[2px] flex items-center justify-center"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
          className="w-[90vw] max-w-[440px] max-h-[90vh] bg-white rounded-brand shadow-2xl border border-border p-6 flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-5 shrink-0">
            <h3 className="font-serif text-xl text-brown">Your Bag</h3>
            <button onClick={onClose} className="text-body-color hover:text-brown"><X size={20} /></button>
          </div>

          <div className="flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto pr-1 -mr-1 no-scrollbar">
            {bag.map((item) => {
              const status = itemStatus(item.id);
              const isCurrent = item.id === currentBookId;
              return (
                <div key={item.id} className="flex items-start gap-3 border border-border/40 rounded-brand p-3 bg-cream/30">
                  <div className="w-10 h-10 shrink-0 rounded-[2px] flex items-center justify-center shadow-sm" style={{ backgroundColor: item.coverColor }}>
                    <span
                      className="text-[6px] font-serif leading-tight text-center line-clamp-2 px-0.5"
                      style={{ color: item.titleColor || DEFAULT_TITLE_COLOR }}
                    >
                      {item.coverTitle}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium text-sm text-brown truncate">{item.coverTitle}</h4>
                    <p className="text-[10px] text-body-color uppercase tracking-wider mt-0.5">
                      {item.category} · {bookSizeConfig[item.size as BookSize].label} · {item.pageCount} ps
                    </p>
                    <p className="text-xs font-serif text-brown mt-1">Rs. {item.price.toLocaleString("en-IN")}</p>
                    {session?.user && status.status === "saving" && (
                      <p className="text-[10px] text-brown/70 mt-1 inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-brown animate-pulse" />
                        Saving…
                      </p>
                    )}
                    {session?.user && status.status === "saved" && (
                      <p className="text-[10px] text-green-700 mt-1 inline-flex items-center gap-1">
                        <Check size={10} /> Saved
                      </p>
                    )}
                    {session?.user && status.status === "error" && (
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] text-red-700">Save failed{status.error ? ` — ${status.error}` : ""}</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (isCurrent) {
                              retryBookSave(item.id).catch(() => {});
                            } else {
                              loadBookFromBag(item.id);
                              onClose();
                            }
                          }}
                          className="text-[10px] font-bold uppercase tracking-wider text-red-700 underline"
                        >
                          {isCurrent ? "Retry" : "Open & retry"}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button 
                      onClick={() => { loadBookFromBag(item.id); onClose(); }}
                      className="text-[10px] font-bold uppercase tracking-widest text-brown hover:text-brown/70 transition-colors px-2 py-1 border border-border rounded-full"
                    >
                      Edit
                    </button>
                    <button 
                      onClick={() => removeFromBag(item.id)}
                      className="text-[10px] font-bold uppercase tracking-widest text-red-400 hover:text-red-600 transition-colors px-2 py-1"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
            {bag.length === 0 && <p className="text-center py-8 text-sm text-body-color/50 font-sans italic">Your bag is empty. Add a book to get started!</p>}
          </div>
          
          {bag.length > 0 && (
            <div className="shrink-0">
              <div className="mt-5 pt-4 border-t border-border flex justify-between items-center">
                <span className="text-sm font-sans uppercase tracking-widest text-body-color/70 font-bold">Total</span>
                <span className="text-xl font-serif text-brown">Rs. {bagTotal.toLocaleString("en-IN")}</span>
              </div>
              {anyFailed && (
                <p className="mt-3 text-xs text-red-700 font-sans text-center">
                  One or more books haven&apos;t finished saving. Please retry above before checking out.
                </p>
              )}
              {!anyFailed && anySaving && (
                <p className="mt-3 text-xs text-body-color/70 font-sans text-center">
                  Books are still saving — checkout will wait for them to finish.
                </p>
              )}
              <Button
                variant="primary"
                onClick={handleCheckout}
                className="w-full mt-4"
                disabled={anyFailed}
              >
                CHECKOUT &rarr;
              </Button>
            </div>
          )}
        </motion.div>
      </motion.div>
      <AuthModal
        isOpen={showAuth}
        onClose={() => setShowAuth(false)}
        defaultTab="signup"
        onSuccess={handleAuthSuccess}
      />
    </>
  );
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void;
  prefill: { name: string; email: string; contact: string };
  theme: { color: string };
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => { open: () => void };
  }
}

interface ShippingAddress {
  id?: number;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  pinCode: string;
  isDefault?: boolean;
}

function CheckoutModal({ onClose }: { onClose: () => void }) {
  const {
    bag, updateBagItemSpine, spineColor, spineTextColor, flushAllBagBooks,
    currentBookId, retryBookSave, loadBookFromBag,
    waitForUploads, getPhotoHashSnapshot, hasUploadFailures, uploadsInFlight, uploadProgress,
  } = useStudio();
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [unsavedBooks, setUnsavedBooks] = useState<{ id: string; title: string }[]>([]);
  const [isFlushing, setIsFlushing] = useState(false);
  const { data: session } = useSession();
  const [spineTexts, setSpineTexts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    bag.forEach(item => { initial[item.id] = item.spineText || ""; });
    return initial;
  });
  const [currentStep, setCurrentStep] = useState(0);
  const [complete, setComplete] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  // If payment was captured by Razorpay but our post-payment Drive
  // verify failed (409), we keep the existing payment tokens so that
  // when the user retries — after fixing the unsaved books — we can
  // re-verify the SAME payment instead of creating a new order /
  // charging the customer twice.
  const [pendingVerifyRecovery, setPendingVerifyRecovery] = useState<{
    orderId: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  } | null>(null);

  const [savedAddresses, setSavedAddresses] = useState<ShippingAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  const [addressForm, setAddressForm] = useState<ShippingAddress>({
    fullName: session?.user?.name || "",
    phone: session?.user?.phone || "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    pinCode: "",
  });
  const [addressErrors, setAddressErrors] = useState<Record<string, string>>({});
  const [addressLoading, setAddressLoading] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState<ShippingAddress | null>(null);
  const [orderEmail, setOrderEmail] = useState(session?.user?.email || "");
  const sessionHydratedRef = useRef(false);

  useEffect(() => {
    if (session?.user && !sessionHydratedRef.current) {
      sessionHydratedRef.current = true;
      if (!orderEmail && session.user.email) {
        setOrderEmail(session.user.email);
      }
      setAddressForm(prev => ({
        ...prev,
        fullName: prev.fullName || session.user?.name || "",
        phone: prev.phone || session.user?.phone || "",
      }));
    }
  }, [session, orderEmail]);

  const bagTotal = bag.reduce((s, i) => s + i.price, 0);
  const spineSteps = bag.length;
  const addressStepIndex = spineSteps;
  const summaryStepIndex = spineSteps + 1;
  const isAddressStep = currentStep === addressStepIndex;
  const isSummaryStep = currentStep === summaryStepIndex;
  const isSpineStep = currentStep < spineSteps;
  const currentBook = isSpineStep ? bag[currentStep] : null;
  const totalDots = spineSteps + 2;

  useEffect(() => {
    if (typeof window !== "undefined" && !document.getElementById("razorpay-script")) {
      const script = document.createElement("script");
      script.id = "razorpay-script";
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.head.appendChild(script);
    }
  }, []);

  useEffect(() => {
    if (session?.user) {
      fetch("/api/user/addresses")
        .then(res => res.json())
        .then(data => {
          const addrs = data.addresses || [];
          setSavedAddresses(addrs);
          const defaultAddr = addrs.find((a: ShippingAddress) => a.isDefault);
          if (defaultAddr) {
            setSelectedAddressId(defaultAddr.id!);
            setSelectedAddress(defaultAddr);
          } else if (addrs.length > 0) {
            setSelectedAddressId(addrs[0].id!);
            setSelectedAddress(addrs[0]);
          } else {
            setShowNewAddressForm(true);
          }
        })
        .catch(() => {});
    }
  }, [session]);

  const validateAddressForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (!addressForm.fullName.trim()) errors.fullName = "Full name is required";
    if (!addressForm.phone.trim()) errors.phone = "Phone number is required";
    if (!addressForm.addressLine1.trim()) errors.addressLine1 = "Address is required";
    if (!addressForm.city.trim()) errors.city = "City is required";
    if (!addressForm.state) errors.state = "State is required";
    if (!addressForm.pinCode.trim()) errors.pinCode = "PIN code is required";
    else if (!/^\d{6}$/.test(addressForm.pinCode.trim())) errors.pinCode = "PIN code must be 6 digits";
    setAddressErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSaveNewAddress = async (andAdvance = false) => {
    if (!validateAddressForm()) return;
    setAddressLoading(true);
    try {
      const res = await fetch("/api/user/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...addressForm,
          isDefault: savedAddresses.length === 0,
        }),
      });
      if (!res.ok) throw new Error("Failed to save");
      const created = await res.json();
      setSavedAddresses(prev => [...prev, created]);
      setSelectedAddressId(created.id);
      setSelectedAddress(created);
      setShowNewAddressForm(false);
      setAddressForm({ fullName: session?.user?.name || "", phone: session?.user?.phone || "", addressLine1: "", addressLine2: "", city: "", state: "", pinCode: "" });
      setAddressErrors({});
      if (andAdvance) {
        setCurrentStep(summaryStepIndex);
      }
    } catch {
      setAddressErrors({ form: "Failed to save address. Please try again." });
    } finally {
      setAddressLoading(false);
    }
  };

  const handleAddressStepNext = () => {
    if (!orderEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(orderEmail.trim())) {
      setAddressErrors(prev => ({ ...prev, orderEmail: "Valid email is required for order updates" }));
      return;
    }
    if (showNewAddressForm) {
      handleSaveNewAddress(true);
      return;
    }
    if (!selectedAddress) {
      setAddressErrors({ form: "Please select a delivery address" });
      return;
    }
    setAddressErrors({});
    setCurrentStep(summaryStepIndex);
  };

  const handleSubmit = async () => {
    if (!selectedAddress) {
      setPaymentError("Please select a delivery address.");
      return;
    }

    setPaymentError(null);
    setUnsavedBooks([]);
    setIsProcessing(true);

    // Step 1: force-sync EVERY book in the bag (not just the open one)
    // before we ask the server to create the order. Any failures block
    // payment and surface per-book retry hints in the modal. The returned
    // `revisions` map is sent to /api/orders/create so the server can
    // verify each book's latest save actually persisted to Drive.
    setIsFlushing(true);
    let bookRevisions: Record<string, string> = {};
    try {
      const result = await flushAllBagBooks();
      if (result.failed.length > 0) {
        setUnsavedBooks(result.failed);
        setPaymentError(
          "Some books haven't finished saving to Google Drive. Please retry the failed books below before paying."
        );
        setIsFlushing(false);
        setIsProcessing(false);
        return;
      }
      bookRevisions = result.revisions;
    } catch (err) {
      setIsFlushing(false);
      setIsProcessing(false);
      setPaymentError(
        err instanceof Error
          ? `Couldn't finish saving your books to Drive: ${err.message}`
          : "Couldn't finish saving your books to Drive. Please retry."
      );
      return;
    }
    setIsFlushing(false);

    // RECOVERY PATH: payment was already captured by Razorpay on a
    // previous attempt but our post-payment Drive verify failed (409).
    // The customer's saves have just been re-flushed above, so re-verify
    // the SAME payment — never create a new order or trigger Razorpay
    // again, otherwise we'd risk a duplicate charge.
    if (pendingVerifyRecovery) {
      try {
        const verifyRes = await fetch("/api/orders/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pendingVerifyRecovery),
        });
        if (verifyRes.ok) {
          setConfirmedOrderId(pendingVerifyRecovery.orderId);
          setPendingVerifyRecovery(null);
          setComplete(true);
        } else if (verifyRes.status === 409) {
          const data = await verifyRes.json().catch(() => ({} as { unsavedBooks?: { id: string; title: string }[]; error?: string }));
          if (Array.isArray(data.unsavedBooks) && data.unsavedBooks.length > 0) {
            setUnsavedBooks(data.unsavedBooks);
          }
          setPaymentError(
            data.error ||
            "Your books still haven't synced to Drive. Please retry the books listed below — we'll finish the order once they're saved."
          );
        } else {
          setPaymentError("Couldn't finalize your paid order. Please contact support — your payment is safe.");
        }
      } catch {
        setPaymentError("Network error finalizing your paid order. Please retry — your payment is safe.");
      }
      setIsProcessing(false);
      return;
    }

    try {
      const createRes = await fetch("/api/orders/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bagItems: bag.map(item => ({
            id: item.id,
            coverTitle: item.coverTitle,
            category: item.category,
            functionName: item.functionName,
            size: item.size,
            pageCount: item.pageCount,
            spineText: item.spineText,
            coverColor: item.coverColor,
            photoIds: item.photos.map(p => p.id),
            revisionToken: bookRevisions[item.id] || null,
          })),
          bookRevisions,
          shippingAddress: {
            fullName: selectedAddress.fullName,
            phone: selectedAddress.phone,
            addressLine1: selectedAddress.addressLine1,
            addressLine2: selectedAddress.addressLine2 || "",
            city: selectedAddress.city,
            state: selectedAddress.state,
            pinCode: selectedAddress.pinCode,
          },
          orderEmail: orderEmail.trim(),
        }),
      });

      if (!createRes.ok) {
        const errData = await createRes.json().catch(() => ({ error: "Failed to create order" }));
        if (createRes.status === 409 && Array.isArray(errData.unsavedBooks)) {
          // Server-side safety net caught a book that hadn't fully synced to
          // Drive — surface per-book retry hints in the modal.
          setUnsavedBooks(errData.unsavedBooks);
          setPaymentError(errData.error || "Some books haven't finished saving to Google Drive yet.");
          setIsProcessing(false);
          return;
        }
        throw new Error(errData.error || "Failed to create order");
      }

      const orderData = await createRes.json();

      if (!window.Razorpay) {
        throw new Error("Payment gateway is loading. Please try again.");
      }

      const options: RazorpayOptions = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "PixiBooks",
        description: `${bag.length} photo book${bag.length > 1 ? "s" : ""}`,
        order_id: orderData.razorpayOrderId,
        handler: async (response: RazorpayResponse) => {
          try {
            const verifyRes = await fetch("/api/orders/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                orderId: orderData.orderId,
              }),
            });

            if (verifyRes.ok) {
              setConfirmedOrderId(orderData.orderId);
              setPendingVerifyRecovery(null);
              setComplete(true);
            } else if (verifyRes.status === 409) {
              const data = await verifyRes.json().catch(() => ({} as { unsavedBooks?: { id: string; title: string }[]; error?: string }));
              if (Array.isArray(data.unsavedBooks) && data.unsavedBooks.length > 0) {
                setUnsavedBooks(data.unsavedBooks);
              }
              // Stash the captured payment so the next Pay click recovers
              // THIS payment instead of creating a new order/charge.
              setPendingVerifyRecovery({
                orderId: orderData.orderId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              });
              setPaymentError(
                data.error ||
                "Payment was received but your books haven't fully synced to Drive. Please retry the books listed below — we'll finish the order automatically (no new charge)."
              );
            } else {
              setPaymentError("Payment verification failed. Please contact support.");
            }
          } catch {
            setPaymentError("Payment verification error. Please contact support.");
          }
          setIsProcessing(false);
        },
        prefill: {
          name: selectedAddress.fullName || session?.user?.name || "",
          email: session?.user?.email || "",
          contact: selectedAddress.phone || session?.user?.phone || "",
        },
        theme: { color: "#3E2F2F" },
        modal: {
          ondismiss: () => {
            setIsProcessing(false);
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : "Payment failed. Please try again.");
      setIsProcessing(false);
    }
  };

  if (bag.length === 0) {
    return (
      <motion.div 
        className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-brown/40 backdrop-blur-sm"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.div 
          className="bg-cream max-w-[480px] w-full rounded-brand p-8 shadow-book relative z-[9999] text-center"
          initial={{ y: 20, scale: 0.95 }} animate={{ y: 0, scale: 1 }} exit={{ y: 20, scale: 0.95 }}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="absolute top-4 right-4 text-body-color hover:text-brown" onClick={onClose}><X size={24} /></button>
          <BagIcon size={40} />
          <h2 className="font-serif text-[24px] text-brown mt-4 mb-2">Your bag is empty</h2>
          <p className="font-sans text-sm text-body-color mb-6">Add books to your bag before checking out.</p>
          <button onClick={onClose} className="text-sm text-brown font-medium hover:underline">&larr; Back to studio</button>
        </motion.div>
      </motion.div>
    );
  }

  return (
    <motion.div 
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-brown/40 backdrop-blur-sm"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div 
        className="bg-cream max-w-[680px] w-full rounded-brand p-6 md:p-10 shadow-book relative z-[9999] max-h-[90vh] overflow-y-auto"
        initial={{ y: 20, scale: 0.95 }} animate={{ y: 0, scale: 1 }} exit={{ y: 20, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="absolute top-4 right-4 text-body-color hover:text-brown" onClick={onClose} type="button"><X size={24} /></button>
        
        {complete ? (
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-white text-brown rounded-full flex items-center justify-center mx-auto mb-6"><Check size={32} /></div>
            <h2 className="font-serif text-[28px] text-brown mb-2">Order Confirmed!</h2>
            <p className="font-sans text-body text-body-color mb-2">Your PixiBooks are being prepared for printing.</p>
            <p className="font-serif text-lg text-brown font-bold">{confirmedOrderId}</p>
            <p className="font-sans text-xs text-body-color/60 mt-4">You will receive a confirmation email shortly.</p>
            <button onClick={onClose} className="mt-6 text-sm text-brown font-medium hover:underline">Close</button>
          </div>
        ) : isSummaryStep ? (
          <div className="flex flex-col text-center w-full">
            <h2 className="font-serif text-[28px] md:text-[32px] text-brown mb-1">Review & Place Order</h2>
            <p className="text-body-color font-sans mb-6">{bag.length} book{bag.length !== 1 ? "s" : ""} ready to order.</p>

            <div className="bg-white border border-border/60 rounded-brand p-5 mb-4">
              <Eyebrow className="mb-3 text-body-color/70">ORDER SUMMARY</Eyebrow>
              <ul className="flex flex-col gap-3 font-sans text-sm text-body-color">
                {bag.map((item) => (
                  <li key={item.id} className="flex justify-between items-center border-b border-border/40 pb-2">
                    <div className="flex items-center gap-3 text-left">
                      <div className="w-8 h-8 shrink-0 rounded-[2px] flex items-center justify-center" style={{ backgroundColor: item.coverColor }}>
                        <span
                          className="text-[5px] font-serif"
                          style={{ color: item.titleColor || DEFAULT_TITLE_COLOR }}
                        >
                          {item.coverTitle.substring(0, 6)}
                        </span>
                      </div>
                      <div>
                        <span className="font-medium text-brown block">{item.coverTitle}</span>
                        <span className="text-[10px] text-body-color/60 uppercase">{bookSizeConfig[item.size as BookSize].label} · {item.pageCount} pg{spineTexts[item.id] ? ` · Spine: "${spineTexts[item.id]}"` : ""}</span>
                      </div>
                    </div>
                    <span className="font-medium text-brown shrink-0 ml-2">Rs. {item.price.toLocaleString("en-IN")}</span>
                  </li>
                ))}
                <li className="flex justify-between items-center mt-2 font-bold text-lg">
                  <span>Total</span>
                  <span className="text-xl font-serif text-brown">Rs. {bagTotal.toLocaleString("en-IN")}</span>
                </li>
              </ul>
            </div>

            {selectedAddress && (
              <div className="bg-white border border-border/60 rounded-brand p-5 mb-6 text-left">
                <div className="flex items-center justify-between mb-2">
                  <Eyebrow className="text-body-color/70">DELIVER TO</Eyebrow>
                  <button onClick={() => setCurrentStep(addressStepIndex)} type="button" className="text-xs text-brown font-medium hover:underline">Change</button>
                </div>
                <p className="font-sans text-sm text-brown font-medium">{selectedAddress.fullName}</p>
                <p className="font-sans text-xs text-body-color mt-0.5">{selectedAddress.addressLine1}{selectedAddress.addressLine2 ? `, ${selectedAddress.addressLine2}` : ""}</p>
                <p className="font-sans text-xs text-body-color">{selectedAddress.city}, {selectedAddress.state} — {selectedAddress.pinCode}</p>
                <p className="font-sans text-xs text-body-color mt-0.5">Phone: {selectedAddress.phone}</p>
                {orderEmail && <p className="font-sans text-xs text-body-color mt-0.5">Email: {orderEmail}</p>}
              </div>
            )}

            {paymentError && (
              <div className="bg-red-50 border border-red-200 rounded-brand p-4 mb-4 text-left">
                <p className="font-sans text-sm text-red-700">{paymentError}</p>
                {unsavedBooks.length > 0 && (
                  <ul className="mt-3 flex flex-col gap-2">
                    {unsavedBooks.map((b) => (
                      <li key={b.id} className="flex items-center justify-between gap-2 text-xs text-red-700">
                        <span className="truncate">• {b.title || "Untitled book"}</span>
                        <button
                          type="button"
                          className="text-[11px] font-bold uppercase tracking-wider underline shrink-0"
                          onClick={() => {
                            if (b.id === currentBookId) {
                              retryBookSave(b.id)
                                .then(() => {
                                  // Clear this book from the modal's unsaved
                                  // list so the Pay button re-enables once
                                  // every failed book has been retried OK.
                                  setUnsavedBooks((prev) => prev.filter((x) => x.id !== b.id));
                                })
                                .catch(() => {});
                            } else {
                              loadBookFromBag(b.id);
                              onClose();
                            }
                          }}
                        >
                          {b.id === currentBookId ? "Retry save" : "Open & retry"}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                onClick={handleSubmit}
                className="flex-1 py-4 text-[15px] shadow-sm"
                disabled={isProcessing || isFlushing || unsavedBooks.length > 0}
              >
                {isFlushing
                  ? "FINISHING UPLOAD…"
                  : isProcessing
                    ? "PROCESSING..."
                    : unsavedBooks.length > 0
                      ? "RETRY UNSAVED BOOKS TO CONTINUE"
                      : pendingVerifyRecovery
                        ? "FINALIZE PAID ORDER"
                        : "PAY & PLACE ORDER"}
              </Button>
              <button
              type="button"
              onClick={async () => {
                setPdfError(null);
                if (bag.length === 0) {
                  setPdfError("Your bag is empty.");
                  return;
                }
                setPdfLoading(true);
                console.log("[PDF] Starting download for", bag.length, "book(s)");
                try {
                  const opts: Record<string, { spineText: string }> = {};
                  bag.forEach((it) => {
                    opts[it.id] = {
                      spineText: spineTexts[it.id] || it.spineText || "",
                    };
                  });
                  // Generation now relies on the server fetching photos from
                  // Supabase Storage. Block until every queued upload has
                  // finished (or failed) before sending the request — going
                  // earlier would result in blank slots inside the PDFs.
                  const result = await downloadBagPdfs(bag, opts, {
                    // Pass a *getter* (not a snapshot). downloadBagPdfs calls
                    // it AFTER `beforeRequest` finishes so hashes written by
                    // uploads that completed during the wait are included —
                    // a pre-wait snapshot would miss those and yield blank
                    // slots.
                    getPhotoHashes: () => getPhotoHashSnapshot(),
                    beforeRequest: async () => {
                      await waitForUploads(120_000);
                      // Read failure state straight from the queue (not the
                      // captured React state) so a failure that occurred
                      // *during* the wait is still detected.
                      if (hasUploadFailures()) {
                        throw new Error(
                          "Some photos failed to upload. Please retry them and try again."
                        );
                      }
                    },
                  });
                  console.log("[PDF] Download triggered", result);
                } catch (e) {
                  console.error("[PDF] Failed:", e);
                  // Mobile browsers will swap an OOM tab for `Load failed` /
                  // `NetworkError` style messages. Surface a plain-English
                  // hint instead of the raw error so users know what to do.
                  const raw = e instanceof Error ? e.message : "Failed to download PDFs";
                  // Mobile OOMs surface as "Load failed" / "NetworkError" /
                  // aborted requests when the tab is killed. Desktop hits
                  // hit explicit "out of memory" / "allocation" messages.
                  // Both deserve the same friendly hint to retry with a
                  // smaller batch — the desktop wording avoids implying the
                  // user is on mobile when they may not be.
                  const isMemoryFailure = /load failed|network|aborted|out of memory|allocation/i.test(raw);
                  const friendly = isMemoryFailure
                    ? "We ran out of memory generating the PDF. Please try again with fewer photos at a time."
                    : raw;
                  setPdfError(friendly);
                } finally {
                  setPdfLoading(false);
                }
              }}
              className="sm:w-auto py-4 px-5 text-[13px] font-sans uppercase tracking-widest border border-brown/40 text-brown rounded-brand bg-white hover:bg-cream transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              disabled={pdfLoading || uploadsInFlight}
            >
              <Download size={14} />
              {pdfLoading
                ? "Preparing..."
                : uploadsInFlight
                  ? `Uploading photos${uploadProgress ? ` (${uploadProgress.done} of ${uploadProgress.total})` : "…"}`
                  : "Download PDF"}
              </button>
            </div>
            <MobileToast message={pdfError} onDismiss={() => setPdfError(null)} />
            <button onClick={() => setCurrentStep(addressStepIndex)} type="button" className="mt-4 text-sm text-body-color font-medium hover:text-brown transition-colors mx-auto inline-flex">&larr; Back to delivery address</button>

            <div className="flex gap-1 justify-center mt-4">
              {Array.from({ length: totalDots }).map((_, i) => (
                <div key={i} className={cn("w-2 h-2 rounded-full transition-colors", i === currentStep ? "bg-brown" : i < currentStep ? "bg-brown/40" : "bg-border")} />
              ))}
            </div>
          </div>
        ) : isAddressStep ? (
          <div className="flex flex-col w-full">
            <h2 className="font-serif text-[24px] md:text-[28px] text-brown mb-1">Delivery Address</h2>
            <p className="text-sm font-sans text-body-color mb-6">Where should we ship your photo books?</p>

            <div className="mb-5">
              <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">Email for Order Updates *</label>
              <input type="email" value={orderEmail} onChange={(e) => { setOrderEmail(e.target.value); setAddressErrors(prev => { const n = { ...prev }; delete n.orderEmail; return n; }); }} placeholder="you@example.com" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
              {addressErrors.orderEmail && <p className="text-red-500 text-xs mt-1">{addressErrors.orderEmail}</p>}
            </div>

            {savedAddresses.length > 0 && !showNewAddressForm && (
              <div className="flex flex-col gap-3 mb-4">
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => { setSelectedAddressId(addr.id!); setSelectedAddress(addr); setAddressErrors({}); }}
                    className={cn(
                      "border rounded-brand p-4 text-left transition-all",
                      selectedAddressId === addr.id ? "border-brown bg-white shadow-sm" : "border-border hover:border-brown/40"
                    )}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-sans text-sm text-brown font-medium">{addr.fullName}</p>
                        <p className="font-sans text-xs text-body-color mt-0.5">{addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ""}</p>
                        <p className="font-sans text-xs text-body-color">{addr.city}, {addr.state} — {addr.pinCode}</p>
                        <p className="font-sans text-xs text-body-color/60 mt-0.5">Phone: {addr.phone}</p>
                      </div>
                      <div className={cn("w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5", selectedAddressId === addr.id ? "border-brown" : "border-border")}>
                        {selectedAddressId === addr.id && <div className="w-2.5 h-2.5 rounded-full bg-brown" />}
                      </div>
                    </div>
                    {addr.isDefault && <span className="inline-block mt-2 text-[10px] font-sans uppercase tracking-wider text-body-color/50 bg-cream px-2 py-0.5 rounded-full">Default</span>}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowNewAddressForm(true)}
                  className="border border-dashed border-border rounded-brand p-4 text-center text-sm font-sans text-body-color hover:border-brown hover:text-brown transition-colors"
                >
                  <Plus size={14} className="inline mr-1" />
                  Add new address
                </button>
              </div>
            )}

            {(showNewAddressForm || savedAddresses.length === 0) && (
              <div className="bg-white border border-border/60 rounded-brand p-5 mb-4">
                {savedAddresses.length > 0 && (
                  <div className="flex items-center justify-between mb-4">
                    <Eyebrow className="text-body-color/70">NEW ADDRESS</Eyebrow>
                    <button type="button" onClick={() => { setShowNewAddressForm(false); setAddressErrors({}); }} className="text-xs text-body-color hover:text-brown">Cancel</button>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">Full Name *</label>
                    <input type="text" value={addressForm.fullName} onChange={(e) => setAddressForm(prev => ({ ...prev, fullName: e.target.value }))} placeholder="Full name" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addressErrors.fullName && <p className="text-red-500 text-xs mt-1">{addressErrors.fullName}</p>}
                  </div>
                  <div>
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">Phone *</label>
                    <input type="tel" value={addressForm.phone} onChange={(e) => setAddressForm(prev => ({ ...prev, phone: e.target.value }))} placeholder="+91 98765 43210" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addressErrors.phone && <p className="text-red-500 text-xs mt-1">{addressErrors.phone}</p>}
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">Address Line 1 *</label>
                    <input type="text" value={addressForm.addressLine1} onChange={(e) => setAddressForm(prev => ({ ...prev, addressLine1: e.target.value }))} placeholder="House/flat number, street, area" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addressErrors.addressLine1 && <p className="text-red-500 text-xs mt-1">{addressErrors.addressLine1}</p>}
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">Address Line 2</label>
                    <input type="text" value={addressForm.addressLine2 || ""} onChange={(e) => setAddressForm(prev => ({ ...prev, addressLine2: e.target.value }))} placeholder="Landmark, apartment name (optional)" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                  </div>
                  <div>
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">City *</label>
                    <input type="text" value={addressForm.city} onChange={(e) => setAddressForm(prev => ({ ...prev, city: e.target.value }))} placeholder="City" className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addressErrors.city && <p className="text-red-500 text-xs mt-1">{addressErrors.city}</p>}
                  </div>
                  <div>
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">PIN Code *</label>
                    <input type="text" value={addressForm.pinCode} onChange={(e) => setAddressForm(prev => ({ ...prev, pinCode: e.target.value.replace(/\D/g, "").slice(0, 6) }))} placeholder="380001" maxLength={6} className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addressErrors.pinCode && <p className="text-red-500 text-xs mt-1">{addressErrors.pinCode}</p>}
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1.5 block">State *</label>
                    <select value={addressForm.state} onChange={(e) => setAddressForm(prev => ({ ...prev, state: e.target.value }))} className="w-full border border-border rounded-brand px-3 py-2.5 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none">
                      <option value="">Select state</option>
                      {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {addressErrors.state && <p className="text-red-500 text-xs mt-1">{addressErrors.state}</p>}
                  </div>
                </div>
                {addressErrors.form && <p className="text-red-500 text-sm mt-3">{addressErrors.form}</p>}
              </div>
            )}

            {addressErrors.form && !showNewAddressForm && savedAddresses.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-brand p-3 mb-4">
                <p className="font-sans text-sm text-red-700">{addressErrors.form}</p>
              </div>
            )}

            <div className="flex gap-3 mt-2">
              <button onClick={() => setCurrentStep(spineSteps - 1)} type="button" className="px-5 py-3 rounded-brand border border-border text-sm font-medium text-brown hover:bg-white transition-colors">&larr; Back</button>
              <Button onClick={handleAddressStepNext} className="flex-1 py-3 text-[14px]" disabled={addressLoading}>
                {addressLoading ? "Saving..." : showNewAddressForm ? "Save & Continue →" : "Continue to Review →"}
              </Button>
            </div>

            <div className="flex gap-1 justify-center mt-4">
              {Array.from({ length: totalDots }).map((_, i) => (
                <div key={i} className={cn("w-2 h-2 rounded-full transition-colors", i === currentStep ? "bg-brown" : i < currentStep ? "bg-brown/40" : "bg-border")} />
              ))}
            </div>
          </div>
        ) : currentBook && (
          <div className="flex flex-col w-full">
            <div className="mb-6">
              <p className="text-[11px] font-sans uppercase tracking-widest text-body-color/60 mb-1">Book {currentStep + 1} of {spineSteps}</p>
              <h2 className="font-serif text-[22px] md:text-[28px] text-brown">{currentBook.coverTitle}</h2>
            </div>

            <div className="mb-8">
              <h3 className="font-serif text-[20px] md:text-[24px] text-brown mb-1">Add text to the spine</h3>
              <p className="text-sm font-sans text-body-color mb-4">This appears on the spine when your book is closed. Optional.</p>

              {/* Live spine preview — vertical strip in the cover color, with the user's
                  text rendered top-to-bottom (the way it'll print on a closed book). */}
              {(() => {
                const coverHex = (currentBook.coverColor || "#3E2F2F").replace("#", "");
                const r = parseInt(coverHex.slice(0, 2), 16) || 0;
                const g = parseInt(coverHex.slice(2, 4), 16) || 0;
                const b = parseInt(coverHex.slice(4, 6), 16) || 0;
                const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
                const textColor = luminance > 0.6 ? "#3E2F2F" : "#FFFFFF";
                // Visual width scales with pageCount (real spine width is ~0.15 mm/page)
                // but we floor at 24 px so even a thin spine fits the typed text legibly.
                const spineW = Math.max(24, Math.min(56, currentBook.pageCount * 0.6));
                const value = spineTexts[currentBook.id] || "";
                const fontClass = COVER_FONT_CLASS[currentBook.coverFont as CoverFontId] || "font-serif";
                return (
                  <div className="flex justify-center mb-5">
                    <div
                      className="rounded-[2px] shadow-book flex items-center justify-center transition-all duration-200"
                      style={{
                        width: `${spineW}px`,
                        height: 220,
                        backgroundColor: currentBook.coverColor,
                      }}
                      aria-label="Spine preview"
                    >
                      <span
                        className={cn("uppercase tracking-[0.15em] text-center px-1", fontClass)}
                        style={{
                          color: textColor,
                          writingMode: "vertical-rl",
                          textOrientation: "mixed",
                          fontSize: spineW <= 28 ? 9 : 11,
                          letterSpacing: "0.12em",
                          maxHeight: 200,
                          overflow: "hidden",
                          opacity: value ? 1 : 0.35,
                        }}
                      >
                        {value || currentBook.coverTitle || "Your spine text"}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="relative">
                <input
                  type="text"
                  value={spineTexts[currentBook.id] || ""}
                  onChange={(e) => {
                    const val = e.target.value.substring(0, 30);
                    setSpineTexts(prev => ({ ...prev, [currentBook.id]: val }));
                    updateBagItemSpine(currentBook.id, val);
                  }}
                  placeholder="e.g. Our First Year · 2024"
                  className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none transition-colors"
                />
                <span className="absolute right-3 top-3 text-[11px] text-body-color/40">{(spineTexts[currentBook.id] || "").length}/30</span>
              </div>
              <p className="text-[12px] text-body-color/60 mt-2">Leave blank for no spine text.</p>
            </div>

            <div className="flex gap-3">
              {currentStep > 0 && (
                <button 
                  onClick={() => setCurrentStep(prev => prev - 1)} 
                  className="px-5 py-3 rounded-brand border border-border text-sm font-medium text-brown hover:bg-white transition-colors"
                >
                  &larr; Previous
                </button>
              )}
              <Button 
                onClick={() => setCurrentStep(prev => prev + 1)} 
                className="flex-1 py-3 text-[14px]"
              >
                {currentStep < spineSteps - 1 ? "Next Book →" : "Delivery Address →"}
              </Button>
            </div>
            
            <div className="flex gap-1 justify-center mt-4">
              {Array.from({ length: totalDots }).map((_, i) => (
                <div key={i} className={cn("w-2 h-2 rounded-full transition-colors", i === currentStep ? "bg-brown" : i < currentStep ? "bg-brown/40" : "bg-border")} />
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

function getContrastTextColor(hex: string): string {
  const color = hex.charAt(0) === '#' ? hex.substring(1, 7) : hex;
  const r = parseInt(color.substring(0, 2), 16) || 0;
  const g = parseInt(color.substring(2, 4), 16) || 0;
  const b = parseInt(color.substring(4, 6), 16) || 0;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luma < 128 ? "#F5EFE6" : "#3E2F2F";
}

function DirectUploadEmptySlot({ spreadIndex, side, slotIndex }: { spreadIndex: number, side: string, slotIndex: number }) {
  const { intakeRawFiles, swapPhotoToSlot } = useStudio();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSlotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Canonical intake: resize first, then add to studio + upload queue.
    const [newPhoto] = await intakeRawFiles([file]);
    if (!newPhoto) return;
    swapPhotoToSlot(
      newPhoto.id,
      spreadIndex,
      side as "leftPage" | "rightPage",
      slotIndex,
    );
  };

  return (
    <>
      <div 
        className="absolute inset-0 flex flex-col items-center justify-center gap-2 cursor-pointer group hover:bg-white/50 transition-colors"
        onClick={() => fileInputRef.current?.click()}
      >
        <div className="w-10 h-10 bg-white shadow-sm rounded-full flex items-center justify-center text-brown group-hover:scale-110 transition-transform">
          <ImagePlus size={18} />
        </div>
        <span className="text-[10px] uppercase font-bold tracking-widest text-brown/60">Add Image</span>
      </div>
      <input type="file" accept="image/*,image/heic,image/heif,.heic,.heif" className="hidden" ref={fileInputRef} onChange={handleSlotUpload} />
    </>
  );
}

function DroppablePageSlot({ 
  id, 
  children, 
  innerRounding,
  spreadIndex,
  side,
  slotIndex,
  hasImage,
  isActive,
  onClick
}: { 
  id: string, 
  children: React.ReactNode, 
  innerRounding: string,
  spreadIndex: number,
  side: string,
  slotIndex: number,
  hasImage: boolean,
  isActive?: boolean,
  onClick?: (e: React.MouseEvent) => void
}) {
  const { isOver, setNodeRef } = useDroppable({ id });
  
  return (
    <div 
      ref={setNodeRef} 
      onClick={onClick}
      className={cn(
        "h-full w-full bg-[#E8E0D8]/50 relative group/slot", 
        innerRounding,
        isActive ? "overflow-visible z-[60]" : "overflow-hidden z-0",
        isOver && !isActive ? "ring-4 ring-brown ring-inset opacity-80" : "",
      )}
    >
      {children}

      {!hasImage && <DirectUploadEmptySlot spreadIndex={spreadIndex} side={side} slotIndex={slotIndex} />}

      {isOver && !isActive && (
        <div className="absolute inset-0 bg-brown/10 flex items-center justify-center pointer-events-none z-50">
          <div className="bg-white px-3 py-1 rounded-full text-xs font-bold text-brown shadow-sm">+ Drop Here</div>
        </div>
      )}
    </div>
  );
}

function FocusToolbar({ 
  slotRef, 
  containerRef,
  activeSlotId,
  onZoomIn, 
  onZoomOut, 
  onReset, 
  onRotate,
  onDone, 
  onReplace, 
  onDelete,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: { 
  slotRef: React.RefObject<HTMLDivElement | null>,
  containerRef: React.RefObject<HTMLDivElement | null>,
  activeSlotId: string,
  onZoomIn: () => void,
  onZoomOut: () => void,
  onReset: () => void,
  onRotate: () => void,
  onDone: () => void,
  onReplace: (file: File) => void,
  onDelete: () => void,
  onUndo: () => void,
  onRedo: () => void,
  canUndo: boolean,
  canRedo: boolean,
}) {
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number, left: number, width: number, containerWidth: number } | null>(null);

  useEffect(() => {
    const update = () => {
      if (!slotRef.current || !containerRef.current) return;
      const slotRect = slotRef.current.getBoundingClientRect();
      const containerRect = containerRef.current.getBoundingClientRect();
      setPos({
        top: slotRect.top - containerRect.top,
        left: slotRect.left - containerRect.left,
        width: slotRect.width,
        containerWidth: containerRect.width,
      });
    };
    requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    let ro: ResizeObserver | undefined;
    if (slotRef.current) {
      ro = new ResizeObserver(update);
      ro.observe(slotRef.current);
    }
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      ro?.disconnect();
    };
  }, [slotRef, containerRef, activeSlotId]);

  if (!pos) return null;

  const toolbarWidth = toolbarRef.current?.offsetWidth || 280;
  const margin = 8;
  const idealLeft = pos.left + pos.width / 2;
  const maxAvailable = pos.containerWidth - margin * 2;
  const clampedLeft = Math.max(margin + toolbarWidth / 2, Math.min(pos.containerWidth - margin - toolbarWidth / 2, idealLeft));
  const toolbarScale = toolbarWidth > maxAvailable ? maxAvailable / toolbarWidth : 1;

  return (
    <div className="absolute inset-0 pointer-events-none z-[200]" onClick={(e) => e.stopPropagation()}>
      <div 
        ref={toolbarRef}
        className="absolute flex items-center gap-1 bg-[#3E2F2F]/95 backdrop-blur-md shadow-2xl rounded-full px-1.5 py-1 border border-white/10 text-cream w-fit pointer-events-auto"
        style={{
          top: Math.max(4, pos.top - 48),
          left: clampedLeft,
          transform: `translateX(-50%)${toolbarScale < 1 ? ` scale(${toolbarScale})` : ''}`,
          transformOrigin: 'center bottom',
          whiteSpace: 'nowrap',
          // No maxWidth: the scale transform handles visual fit. With shrink-0
          // children, a maxWidth here lets the rightmost child (DONE) spill
          // past the rounded pill edge while the container still claims the
          // clamped width.
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={(e) => { e.stopPropagation(); if (canUndo) onUndo(); }}
          disabled={!canUndo}
          aria-label="Undo crop change"
          className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0 disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed"
          title="Undo (Cmd/Ctrl+Z)"
        >
          <Undo2 size={13} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); if (canRedo) onRedo(); }}
          disabled={!canRedo}
          aria-label="Redo crop change"
          className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0 disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed"
          title="Redo (Cmd/Ctrl+Shift+Z)"
        >
          <Redo2 size={13} />
        </button>
        <div className="w-px h-4 bg-white/20 mx-0.5 shrink-0" />
        <button onClick={(e) => { e.stopPropagation(); onZoomOut(); }} className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0" title="Zoom Out"><Minus size={14}/></button>
        <button onClick={(e) => { e.stopPropagation(); onReset(); }} className="px-2 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors text-[9px] font-bold uppercase tracking-widest shrink-0" title="Reset">Reset</button>
        <button onClick={(e) => { e.stopPropagation(); onZoomIn(); }} className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0" title="Zoom In"><Plus size={14}/></button>
        <div className="w-px h-4 bg-white/20 mx-0.5 shrink-0" />
        <button onClick={(e) => { e.stopPropagation(); onRotate(); }} className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0" title="Rotate 90°"><RotateCw size={12} /></button>
        <div className="w-px h-4 bg-white/20 mx-0.5 shrink-0" />
        <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); replaceInputRef.current?.click(); }} className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0" title="Replace image">
          <Upload size={12} />
        </button>
        <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDelete(); }} className="w-7 h-7 rounded-full hover:bg-white/10 text-red-300 flex items-center justify-center transition-colors shrink-0" title="Remove image">
          <Trash2 size={12} />
        </button>
        <div className="w-px h-4 bg-white/20 mx-0.5 shrink-0" />
        <button onClick={(e) => { e.stopPropagation(); onDone(); }} className="px-3 h-7 rounded-full bg-cream text-[#3E2F2F] hover:bg-white flex items-center justify-center transition-colors gap-1.5 text-[9px] font-bold shadow-sm shrink-0 whitespace-nowrap" title="Done">
          <Check size={12} /> DONE
        </button>
        <input type="file" className="hidden" ref={replaceInputRef} onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onReplace(file);
        }} accept="image/*,image/heic,image/heif,.heic,.heif" />
      </div>
    </div>
  );
}

/**
 * Renders all stickers placed on a single cover face (front or back) plus the
 * full transformer (drag/resize/rotate/delete + floating toolbar) for the
 * currently-selected sticker. Selection state is owned by the parent so
 * picking a sticker on one face deselects any sticker on the other face.
 */
function StickerOverlay({
  face,
  selectedStickerId,
  setSelectedStickerId,
  onEmptyAreaActivate,
}: {
  face: "front" | "back";
  selectedStickerId: string | null;
  setSelectedStickerId: (id: string | null) => void;
  onEmptyAreaActivate?: () => void;
}) {
  const { stickers, updateSticker, removeSticker, bringStickerForward, sendStickerBack } = useStudio();
  const layerRef = useRef<HTMLDivElement | null>(null);

  // The list of stickers for this face, sorted by z so higher layers render
  // on top of lower ones.
  const facetStickers = stickers
    .filter(s => s.face === face)
    .slice()
    .sort((a, b) => a.z - b.z);

  // Active gesture (drag / resize / rotate / pinch). Stored on a ref so the
  // global pointermove/up listeners always read the latest values without
  // needing to be re-bound on every render.
  type Gesture =
    | {
        kind: "drag";
        id: string;
        pointerId: number;
        startPointerX: number;
        startPointerY: number;
        startStickerX: number;
        startStickerY: number;
        faceW: number;
        faceH: number;
      }
    | {
        kind: "resize";
        id: string;
        startWidth: number;
        startDist: number;
        centerX: number;
        centerY: number;
      }
    | {
        kind: "rotate";
        id: string;
        startRotation: number;
        startAngleRad: number;
        centerX: number;
        centerY: number;
      }
    | {
        // Two-finger pinch + twist on a sticker. Tracks the live positions of
        // the two contributing pointers so we can recompute scale, rotation
        // and centroid translation on every move event.
        kind: "pinch";
        id: string;
        pointers: Map<number, { x: number; y: number }>;
        startDist: number;
        startAngleRad: number;
        startWidth: number;
        startRotation: number;
        startStickerX: number;
        startStickerY: number;
        startMidX: number;
        startMidY: number;
        faceW: number;
        faceH: number;
      };

  const gestureRef = useRef<Gesture | null>(null);
  // Tracks every pointer currently down on a sticker in this overlay,
  // independent of the active gesture. Used to detect when a second finger
  // lands on the already-being-dragged sticker so we can promote the drag
  // gesture into a pinch+twist gesture.
  const activePointersRef = useRef<Map<number, { id: string; x: number; y: number }>>(
    new Map(),
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      // Keep our pointer book-keeping fresh even when the move belongs to a
      // pointer that isn't driving the current gesture (the second finger of
      // a pinch, for example).
      const tracked = activePointersRef.current.get(e.pointerId);
      if (tracked) {
        tracked.x = e.clientX;
        tracked.y = e.clientY;
      }

      const g = gestureRef.current;
      if (!g) return;
      e.preventDefault();
      if (g.kind === "drag") {
        const dxFrac = (e.clientX - g.startPointerX) / g.faceW;
        const dyFrac = (e.clientY - g.startPointerY) / g.faceH;
        const nx = clamp01(g.startStickerX + dxFrac);
        const ny = clamp01(g.startStickerY + dyFrac);
        updateSticker(g.id, { x: nx, y: ny });
      } else if (g.kind === "resize") {
        const dx = e.clientX - g.centerX;
        const dy = e.clientY - g.centerY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const factor = dist / Math.max(g.startDist, 1);
        // Width is a fraction of the cover face width. Clamp so it never
        // goes below ~3% (visible enough to grab) or above the cover face.
        const newWidth = Math.max(0.03, Math.min(2, g.startWidth * factor));
        updateSticker(g.id, { width: newWidth });
      } else if (g.kind === "rotate") {
        const ang = Math.atan2(e.clientY - g.centerY, e.clientX - g.centerX);
        const deltaDeg = ((ang - g.startAngleRad) * 180) / Math.PI;
        updateSticker(g.id, { rotation: g.startRotation + deltaDeg });
      } else if (g.kind === "pinch") {
        // Update this pointer's position inside the gesture, then recompute
        // distance / angle / midpoint from the two contributing pointers.
        if (g.pointers.has(e.pointerId)) {
          g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
        if (g.pointers.size < 2) return;
        const [p1, p2] = Array.from(g.pointers.values());
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const ang = Math.atan2(dy, dx);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const scale = dist / Math.max(g.startDist, 1);
        const newWidth = Math.max(0.03, Math.min(2, g.startWidth * scale));
        const deltaDeg = ((ang - g.startAngleRad) * 180) / Math.PI;
        const newRotation = g.startRotation + deltaDeg;
        const dxFrac = (midX - g.startMidX) / g.faceW;
        const dyFrac = (midY - g.startMidY) / g.faceH;
        const nx = clamp01(g.startStickerX + dxFrac);
        const ny = clamp01(g.startStickerY + dyFrac);
        updateSticker(g.id, {
          width: newWidth,
          rotation: newRotation,
          x: nx,
          y: ny,
        });
      }
    };
    const onUp = (e: PointerEvent) => {
      activePointersRef.current.delete(e.pointerId);
      const g = gestureRef.current;
      if (!g) return;
      if (g.kind === "pinch") {
        g.pointers.delete(e.pointerId);
        // When the user lifts one of the two pinch fingers, end the gesture
        // entirely rather than silently reverting to a single-finger drag —
        // a continued drag from an unexpected anchor point feels jumpy.
        if (g.pointers.size < 2) {
          gestureRef.current = null;
        }
        return;
      }
      gestureRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [updateSticker]);

  // Keyboard delete for the selected sticker. Scoped to keydown anywhere —
  // we ignore presses when the user is typing in an input/textarea.
  useEffect(() => {
    if (!selectedStickerId) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSticker(selectedStickerId);
        setSelectedStickerId(null);
      } else if (e.key === "Escape") {
        setSelectedStickerId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedStickerId, removeSticker, setSelectedStickerId]);

  const onStickerPointerDown = (e: React.PointerEvent, s: StickerInstance) => {
    if (!layerRef.current) return;
    e.stopPropagation();
    setSelectedStickerId(s.id);
    const rect = layerRef.current.getBoundingClientRect();

    // Record this pointer in the per-overlay active set first so we can
    // detect the "second finger lands on the same sticker" case below.
    activePointersRef.current.set(e.pointerId, {
      id: s.id,
      x: e.clientX,
      y: e.clientY,
    });

    // If a drag on this same sticker is already in flight and the new pointer
    // also landed on it, promote the gesture into a two-finger pinch+twist.
    const existing = gestureRef.current;
    if (
      existing &&
      existing.kind === "drag" &&
      existing.id === s.id &&
      existing.pointerId !== e.pointerId
    ) {
      const otherPointer = activePointersRef.current.get(existing.pointerId);
      if (otherPointer) {
        const p1 = { x: otherPointer.x, y: otherPointer.y };
        const p2 = { x: e.clientX, y: e.clientY };
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const ang = Math.atan2(dy, dx);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const pointers = new Map<number, { x: number; y: number }>();
        pointers.set(existing.pointerId, p1);
        pointers.set(e.pointerId, p2);
        gestureRef.current = {
          kind: "pinch",
          id: s.id,
          pointers,
          startDist: Math.max(dist, 1),
          startAngleRad: ang,
          startWidth: s.width,
          startRotation: s.rotation,
          startStickerX: s.x,
          startStickerY: s.y,
          startMidX: midX,
          startMidY: midY,
          faceW: rect.width,
          faceH: rect.height,
        };
        return;
      }
    }

    // Default single-pointer drag.
    gestureRef.current = {
      kind: "drag",
      id: s.id,
      pointerId: e.pointerId,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startStickerX: s.x,
      startStickerY: s.y,
      faceW: rect.width,
      faceH: rect.height,
    };
  };

  const onResizeHandlePointerDown = (e: React.PointerEvent, s: StickerInstance) => {
    if (!layerRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedStickerId(s.id);
    const rect = layerRef.current.getBoundingClientRect();
    const cx = rect.left + s.x * rect.width;
    const cy = rect.top + s.y * rect.height;
    const dist = Math.sqrt(
      (e.clientX - cx) ** 2 + (e.clientY - cy) ** 2,
    );
    gestureRef.current = {
      kind: "resize",
      id: s.id,
      startWidth: s.width,
      startDist: Math.max(dist, 1),
      centerX: cx,
      centerY: cy,
    };
  };

  const onRotateHandlePointerDown = (e: React.PointerEvent, s: StickerInstance) => {
    if (!layerRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedStickerId(s.id);
    const rect = layerRef.current.getBoundingClientRect();
    const cx = rect.left + s.x * rect.width;
    const cy = rect.top + s.y * rect.height;
    const ang = Math.atan2(e.clientY - cy, e.clientX - cx);
    gestureRef.current = {
      kind: "rotate",
      id: s.id,
      startRotation: s.rotation,
      startAngleRad: ang,
      centerX: cx,
      centerY: cy,
    };
  };

  const selected = facetStickers.find(s => s.id === selectedStickerId) || null;

  return (
    <div
      ref={layerRef}
      className="absolute inset-0 z-30"
      // Click on empty space deselects. Stickers stop propagation so clicks on
      // them keep selection.
      onPointerDown={() => { setSelectedStickerId(null); onEmptyAreaActivate?.(); }}
    >
      {facetStickers.map(s => {
        const meta = getStickerById(s.stickerId);
        if (!meta) return null;
        const isSelected = s.id === selectedStickerId;
        return (
          <div
            key={s.id}
            onPointerDown={(e) => onStickerPointerDown(e, s)}
            style={{
              position: "absolute",
              left: `${s.x * 100}%`,
              top: `${s.y * 100}%`,
              width: `${s.width * 100}%`,
              transform: `translate(-50%, -50%) rotate(${s.rotation}deg)`,
              touchAction: "none",
              cursor: "move",
              zIndex: s.z,
            }}
            className="select-none"
          >
            <LoadingPlacedSticker src={meta.url} alt={meta.name} />
            {isSelected && (
              <>
                {/* Selection outline — sits on top of the image so it tracks
                    the rotated sticker exactly. */}
                <div className="absolute inset-0 ring-2 ring-brown ring-offset-1 ring-offset-white/40 pointer-events-none" />

                {/* Resize handles at all four corners (uniform scale). */}
                {(["nw", "ne", "sw", "se"] as const).map(corner => {
                  const pos: React.CSSProperties = {
                    position: "absolute",
                    width: 12,
                    height: 12,
                    background: "white",
                    border: "1.5px solid #5C3A1B",
                    borderRadius: 999,
                    cursor: "nwse-resize",
                    touchAction: "none",
                  };
                  if (corner === "nw") { pos.top = -6; pos.left = -6; }
                  if (corner === "ne") { pos.top = -6; pos.right = -6; }
                  if (corner === "sw") { pos.bottom = -6; pos.left = -6; }
                  if (corner === "se") { pos.bottom = -6; pos.right = -6; }
                  return (
                    <div
                      key={corner}
                      style={pos}
                      onPointerDown={(e) => onResizeHandlePointerDown(e, s)}
                    />
                  );
                })}

                {/* Rotate handle floating above the sticker. */}
                <div
                  onPointerDown={(e) => onRotateHandlePointerDown(e, s)}
                  style={{
                    position: "absolute",
                    top: -28,
                    left: "50%",
                    width: 22,
                    height: 22,
                    transform: "translateX(-50%)",
                    background: "#5C3A1B",
                    color: "white",
                    borderRadius: 999,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "grab",
                    touchAction: "none",
                  }}
                >
                  <RotateCw size={12} />
                </div>
                {/* Connector line to rotate handle */}
                <div
                  style={{
                    position: "absolute",
                    top: -16,
                    left: "50%",
                    width: 1.5,
                    height: 16,
                    transform: "translateX(-50%)",
                    background: "#5C3A1B",
                    pointerEvents: "none",
                  }}
                />
              </>
            )}
          </div>
        );
      })}

      {/* Floating toolbar pinned to the bottom of the cover face. Shown only
          while a sticker is selected on this face. Buttons stop propagation
          so they don't trigger the layer-click deselect handler. */}
      {selected && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-2 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1 px-1.5 py-1 rounded-full bg-[#3E2F2F] text-white shadow-xl"
        >
          <button
            type="button"
            title="Bring forward"
            onClick={() => bringStickerForward(selected.id)}
            className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            <ArrowUp size={14} />
          </button>
          <button
            type="button"
            title="Send backward"
            onClick={() => sendStickerBack(selected.id)}
            className="w-7 h-7 rounded-full hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            <ArrowDown size={14} />
          </button>
          <div className="w-px h-4 bg-white/20" />
          <button
            type="button"
            title="Delete sticker"
            onClick={() => {
              removeSticker(selected.id);
              setSelectedStickerId(null);
            }}
            className="w-7 h-7 rounded-full hover:bg-white/15 text-red-300 flex items-center justify-center transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function clamp01(v: number): number {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function RightPanelPreview() {
  const [view, setView] = useState<"cover" | "pages">("pages");
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [activePageSide, setActivePageSide] = useState<"leftPage" | "rightPage">("leftPage");
  // Single selection across both cover faces — picking a sticker on one face
  // automatically deselects any selection on the other.
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const activeSlotRef = useRef<HTMLDivElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const bookAreaRef = useRef<HTMLDivElement>(null);
  const [bookScale, setBookScale] = useState(1);
  const [focusCallbacks, setFocusCallbacks] = useState<{
    onZoomIn: () => void,
    onZoomOut: () => void,
    onReset: () => void,
    onRotate: () => void,
    onReplace: (file: File) => void,
    onDelete: () => void,
  } | null>(null);

  const { 
    selectedSize, coverColor, titleColor, coverTitle, showYear, coverYear, coverFont, 
    currentSpread, setCurrentSpread, pageCount, bookSpreads, computedTheme, photos,
    spineText, spineColor, spineTextColor,
    coverPhoto, coverMode, titlePosition, coverTitleSize, setCoverTitleSize,
    showCheckout,
    coverSubview, setCoverSubview, introMode, introText, introImage,
    updatePhotoTransform,
    effectiveIntroTitle, setIntroTitle,
    coverPhotoTransform, setCoverPhotoTransform,
    introImageTransform, setIntroImageTransform,
  } = useStudio();

  // ── Crop undo/redo history (scoped to the active image slot) ─────────────
  // Each entry is a previous PhotoTransform. The history is cleared whenever
  // the active slot changes (Done, delete, replace, deselect, switch slot).
  const [cropHistory, setCropHistory] = useState<{
    slotId: string | null;
    undo: PhotoTransform[];
    redo: PhotoTransform[];
  }>({ slotId: null, undo: [], redo: [] });

  const bookSpreadsRef = useRef(bookSpreads);
  bookSpreadsRef.current = bookSpreads;
  const cropHistoryRef = useRef(cropHistory);
  cropHistoryRef.current = cropHistory;

  useEffect(() => {
    setCropHistory({ slotId: activeSlotId, undo: [], redo: [] });
  }, [activeSlotId]);

  const recordCropHistory = useCallback((slotId: string, prev: PhotoTransform) => {
    if (!prev || prev.scale === 0) return;
    setCropHistory(curr => {
      if (curr.slotId !== slotId) return curr;
      return { slotId, undo: [...curr.undo, prev], redo: [] };
    });
  }, []);

  // Reset history for a slot — used when the underlying photo is replaced
  // so undo cannot apply old-image transforms to the new image.
  const resetCropHistoryForSlot = useCallback((slotId: string) => {
    setCropHistory(curr => {
      if (curr.slotId !== slotId) return curr;
      return { slotId, undo: [], redo: [] };
    });
  }, []);

  const coverPhotoTransformRef = useRef(coverPhotoTransform);
  coverPhotoTransformRef.current = coverPhotoTransform;
  const introImageTransformRef = useRef(introImageTransform);
  introImageTransformRef.current = introImageTransform;

  const getSlotTransform = useCallback((slotId: string): PhotoTransform | null => {
    if (slotId === "cover") {
      return (coverPhotoTransformRef.current as PhotoTransform | null) || null;
    }
    if (slotId === "intro") {
      return (introImageTransformRef.current as PhotoTransform | null) || null;
    }
    const parts = slotId.split("-");
    if (parts.length !== 3) return null;
    const spreadIndex = parseInt(parts[0], 10);
    const side = parts[1] as "leftPage" | "rightPage";
    const slotIndex = parseInt(parts[2], 10);
    const t = bookSpreadsRef.current[spreadIndex]?.[side]?.transforms?.[slotIndex];
    return t || null;
  }, []);

  const applySlotTransform = useCallback((slotId: string, t: PhotoTransform) => {
    if (slotId === "cover") {
      setCoverPhotoTransform(t);
      return;
    }
    if (slotId === "intro") {
      setIntroImageTransform(t);
      return;
    }
    const parts = slotId.split("-");
    updatePhotoTransform(parseInt(parts[0], 10), parts[1] as "leftPage" | "rightPage", parseInt(parts[2], 10), t);
  }, [setCoverPhotoTransform, setIntroImageTransform, updatePhotoTransform]);

  const handleUndo = useCallback(() => {
    const h = cropHistoryRef.current;
    if (!h.slotId || h.undo.length === 0) return;
    const slotId = h.slotId;
    const current = getSlotTransform(slotId);
    if (!current) return;
    const prev = h.undo[h.undo.length - 1];
    setCropHistory({
      slotId,
      undo: h.undo.slice(0, -1),
      redo: [...h.redo, current],
    });
    applySlotTransform(slotId, prev);
  }, [getSlotTransform, applySlotTransform]);

  const handleRedo = useCallback(() => {
    const h = cropHistoryRef.current;
    if (!h.slotId || h.redo.length === 0) return;
    const slotId = h.slotId;
    const current = getSlotTransform(slotId);
    if (!current) return;
    const next = h.redo[h.redo.length - 1];
    setCropHistory({
      slotId,
      undo: [...h.undo, current],
      redo: h.redo.slice(0, -1),
    });
    applySlotTransform(slotId, next);
  }, [getSlotTransform, applySlotTransform]);

  useEffect(() => {
    if (!activeSlotId) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (key === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [activeSlotId, handleUndo, handleRedo]);

  const maxSpreads = pageCount / 2;

  const fonts: Record<string, string> = COVER_FONT_CLASS;
  const sizeRatio = bookSizeConfig[selectedSize].ratio;
  const pageAspectStyle = sizeRatio === 1 ? undefined : { aspectRatio: `${sizeRatio}` };
  const pageAspectClass = sizeRatio === 1 ? "aspect-square" : "";
  const spreadAspect = 2 * sizeRatio;

  useEffect(() => {
    if (coverSubview === "intro" && view !== "cover") {
      setView("cover");
    }
  }, [coverSubview, view]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const singlePageMode = isMobile && isFullscreen && view === "pages";

  useEffect(() => {
    if (!isFullscreen) {
      setActivePageSide("leftPage");
    }
  }, [isFullscreen]);

  useEffect(() => {
    if (singlePageMode) {
      setActivePageSide("leftPage");
    }
  }, [singlePageMode]);

  useEffect(() => {
    const el = bookAreaRef.current;
    if (!el) return;
    const compute = () => {
      if (window.innerWidth >= 768) { setBookScale(1); return; }
      const containerW = el.clientWidth;
      const containerH = el.clientHeight;
      if (containerW === 0 || containerH === 0) return;
      const pad = 24;
      const availW = containerW - pad;
      const bookW = Math.min(availW, window.innerWidth * 0.84);
      const effectiveAspect = singlePageMode ? sizeRatio : spreadAspect;
      const bookH = bookW / effectiveAspect;
      const availH = containerH - pad;
      const s = Math.min(1, availH / bookH);
      setBookScale(Math.max(0.5, s));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [spreadAspect, isFullscreen, singlePageMode, sizeRatio]);

  // Title size → real font-size (driven by container-query units so the text
  // scales with the cover preview at any viewport, instead of CSS scale()
  // which doesn't reserve layout space and was clipping the second line of
  // longer titles in split mode). The clamp() floor/ceiling keeps the
  // smallest mobile preview readable and prevents the desktop preview from
  // ballooning past the cover. Line-height is kept tight so two-line titles
  // fit comfortably inside the title band.
  const TITLE_FONT_STYLE: Record<string, React.CSSProperties> = {
    XS: { fontSize: "clamp(0.7rem, 12cqw, 1.5rem)", lineHeight: 1.12 },
    S:  { fontSize: "clamp(0.85rem, 15cqw, 1.9rem)", lineHeight: 1.12 },
    M:  { fontSize: "clamp(1rem, 18cqw, 2.4rem)",   lineHeight: 1.1 },
    L:  { fontSize: "clamp(1.2rem, 22cqw, 2.9rem)", lineHeight: 1.08 },
    XL: { fontSize: "clamp(1.4rem, 26cqw, 3.4rem)", lineHeight: 1.05 },
  };
  const getTitleFontStyle = (tsize: string): React.CSSProperties =>
    TITLE_FONT_STYLE[tsize || "M"] || TITLE_FONT_STYLE.M;

  const getThemeBg = (theme: string) => {
     // Interior pages should always be white as per latest request
     return "bg-white";
  };

  const currentSpreadIdx = currentSpread - 1;
  const spreadData = bookSpreads[currentSpreadIdx] || { leftPage: { layout: 'blank', photoIds: [] }, rightPage: { layout: 'blank', photoIds: [] } };

  const Spine = () => (
    <div className="w-[12px] md:w-[20px] shrink-0 h-full shadow-inner flex flex-col items-center justify-end pb-6 bg-transparent z-[5]">
       <div className="w-[1px] h-[70%] bg-black/5" />
    </div>
  );

  // Safe-area insets keep the title from visually touching any cover edge.
  // Full-bleed mode keeps generous padding (the title floats over the photo
  // and shouldn't crowd the corners). Split mode uses much lighter top/bottom
  // padding so the title band's height is actually usable for two-line
  // titles at large sizes — earlier the M/L/XL pt+pb values ate ~half of the
  // 30 % band on a small mobile preview and clipped the second line.
  const TITLE_SAFE_INSET_FULL: Record<string, string> = {
    XS: "px-5 md:px-9 pt-5 md:pt-8 pb-5 md:pb-8",
    S:  "px-5 md:px-9 pt-5 md:pt-8 pb-5 md:pb-8",
    M:  "px-6 md:px-10 pt-6 md:pt-9 pb-6 md:pb-9",
    L:  "px-7 md:px-12 pt-7 md:pt-10 pb-7 md:pb-10",
    XL: "px-8 md:px-14 pt-8 md:pt-12 pb-8 md:pb-12",
  };
  const TITLE_SAFE_INSET_SPLIT: Record<string, string> = {
    XS: "px-3 md:px-5 pt-2 md:pt-3 pb-1 md:pb-2",
    S:  "px-3 md:px-5 pt-2 md:pt-3 pb-1 md:pb-2",
    M:  "px-4 md:px-6 pt-2 md:pt-3 pb-1 md:pb-2",
    L:  "px-4 md:px-6 pt-2.5 md:pt-3 pb-1 md:pb-2",
    XL: "px-5 md:px-7 pt-3 md:pt-4 pb-1 md:pb-2",
  };
  // Split-mode title band height grows with the chosen title size so the
  // largest sizes (and two-line titles) have enough vertical room to render
  // fully. The companion SPLIT_PHOTO_HEIGHT keeps the photo region as the
  // remaining space underneath, so the two never overlap.
  const SPLIT_TITLE_HEIGHT: Record<string, string> = {
    XS: "h-[24%]",
    S:  "h-[28%]",
    M:  "h-[32%]",
    L:  "h-[40%]",
    XL: "h-[46%]",
  };
  const SPLIT_PHOTO_HEIGHT: Record<string, string> = {
    XS: "h-[76%]",
    S:  "h-[72%]",
    M:  "h-[68%]",
    L:  "h-[60%]",
    XL: "h-[54%]",
  };
  const TitlePositionClasses = {
    top: "justify-start",
    middle: "justify-center",
    bottom: "justify-end",
  };

  return (
    <div className={cn(
      "w-full h-full flex flex-col items-center p-4 md:p-8 relative flex-1 transition-all duration-300",
      activeSlotId ? "overflow-visible" : "overflow-hidden",
      isFullscreen && !showCheckout ? "fixed inset-0 z-[1000] bg-cream pt-16" : ""
    )}>
      
      {/* Mobile Top Controls */}
      <Link href="/" className="md:hidden absolute top-4 left-4 z-[1010] bg-white/80 backdrop-blur-md px-3 py-1.5 rounded-full text-[10px] font-bold tracking-widest text-[#3E2F2F] shadow-sm border border-border/50 flex items-center gap-1 transition-colors hover:bg-white text-brown">
        <ChevronLeft size={12} /> HOME
      </Link>
      
      <button 
        onClick={() => setIsFullscreen(!isFullscreen)} 
        className="md:hidden absolute top-4 right-4 z-[1010] bg-white/80 backdrop-blur-md hover:bg-white text-brown p-2 rounded-full shadow-sm border border-border/50 transition-colors"
      >
        {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
      </button>

      {/* 1. Header Area: View Toggle */}
      <div className={cn("shrink-0 flex items-center bg-white/80 backdrop-blur-sm p-1 rounded-full border border-border/40 shadow-sm mt-3 md:mt-0 mb-4 md:mb-6 z-20", isFullscreen ? "mt-4" : "")}>
        <button 
          onClick={() => { setView("cover"); setCoverSubview("cover"); setActiveSlotId(null); setFocusCallbacks(null); }}
          className={cn(
            "px-6 py-2 rounded-full text-xs font-bold tracking-widest uppercase transition-all duration-300",
            view === "cover" && coverSubview === "cover" ? "bg-brown text-white shadow-md" : "text-body-color/60 hover:text-brown"
          )}
        >
          COVER
        </button>
        <button 
          onClick={() => { setView("cover"); setCoverSubview("intro"); setActiveSlotId(null); setFocusCallbacks(null); }}
          className={cn(
            "px-5 py-2 rounded-full text-xs font-bold tracking-widest uppercase transition-all duration-300",
            view === "cover" && coverSubview === "intro" ? "bg-brown text-white shadow-md" : "text-body-color/60 hover:text-brown"
          )}
        >
          INTRO
        </button>
        <button 
          onClick={() => { setView("pages"); setCoverSubview("cover"); setActiveSlotId(null); setFocusCallbacks(null); }}
          className={cn(
            "px-6 py-2 rounded-full text-xs font-bold tracking-widest uppercase transition-all duration-300",
            view === "pages" ? "bg-brown text-white shadow-md" : "text-body-color/60 hover:text-brown"
          )}
        >
          PAGES
        </button>
      </div>

      {/* 2. Main Preview Content */}
      <div className="flex-1 w-full flex items-center justify-center min-h-0 relative">
        <AnimatePresence mode="wait">
          <motion.div 
            // Keyed by logical view only (not by currentSpread) so navigating
            // spreads inside the "pages" view does NOT unmount this wrapper
            // — and therefore does not unmount the PageRenderer /
            // ImageTransformer / <img> elements inside. Spread changes flow
            // through as prop updates instead, preserving the image decode
            // cache, the ImageTransformer's baseline refs, and avoiding the
            // initial-fit / reconcile churn that used to fire on every
            // chevron tap. View changes (cover ↔ pages) still trigger the
            // fade because the key changes between "cover" and "pages".
            key={view === "cover" ? "cover" : "pages"}
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            transition={{ duration: 0.3 }} 
            className="w-full h-full flex items-center justify-center mt-2 md:mt-0"
          >
            {view === "cover" && coverSubview === "intro" ? (
               <div
                 ref={(node) => { (previewContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node; }}
                 className={cn("flex items-center justify-center px-3 py-2 md:p-6 w-full transition-transform duration-300 origin-top relative", isFullscreen ? "scale-[1.1] sm:scale-[1.2] md:scale-100" : "scale-[0.85] sm:scale-[0.95] md:scale-100")}
                 onClick={() => { if (activeSlotId === "intro") { setActiveSlotId(null); setFocusCallbacks(null); } }}
               >
                  <div className={cn("flex items-center shadow-book rounded-[2px] w-[42vw] md:w-[390px] max-w-full", activeSlotId === "intro" ? "overflow-visible" : "overflow-hidden")}>
                    <div
                      className={cn(
                        "w-full shrink-0 min-w-0 relative flex flex-col items-stretch transition-all duration-300",
                        activeSlotId === "intro" ? "overflow-visible z-[60]" : "overflow-hidden",
                        pageAspectClass
                      )}
                      style={{ backgroundColor: coverColor, ...pageAspectStyle }}
                    >
                      {/* Editable intro title — top band. items-start + pt-X
                          enforces a minimum top margin so the textarea can
                          never drift up to the very top edge of the page,
                          and overflow-hidden keeps long titles clipped
                          inside the band instead of bleeding upward into
                          the cover bleed area. */}
                      <div className="absolute top-0 left-0 right-0 h-[28%] flex items-start justify-center px-6 md:px-10 pt-5 md:pt-8 z-10 overflow-hidden pointer-events-none">
                        <textarea
                          value={effectiveIntroTitle}
                          onChange={(e) => setIntroTitle(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          placeholder="Your Title"
                          rows={2}
                          style={{ color: titleColor || DEFAULT_TITLE_COLOR }}
                          className={cn(
                            "whitespace-pre-wrap break-words w-full max-h-full overflow-hidden text-center drop-shadow-sm bg-transparent border-none outline-none resize-none placeholder-white/40 focus:bg-white/5 rounded-sm pointer-events-auto",
                            fonts[coverFont],
                            "text-[1.25rem] md:text-[1.6rem]"
                          )}
                        />
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 top-[28%] p-4 md:p-5 flex items-center justify-center">
                        {introMode === "image" && introImage ? (
                          <div
                            className={cn("w-full h-full rounded-[2px] bg-white/10 relative", activeSlotId === "intro" ? "overflow-visible z-[55]" : "overflow-hidden")}
                            onClick={(e) => { e.stopPropagation(); setActiveSlotId("intro"); }}
                          >
                            <ImageTransformer
                              photo={introImage}
                              transform={(introImageTransform as PhotoTransform) || { scale: 0, x: 0, y: 0 }}
                              isActive={activeSlotId === "intro"}
                              isFullscreen={isFullscreen}
                              onTransformChange={(t) => {
                                if (activeSlotId === "intro" && introImageTransform && (introImageTransform.scale ?? 0) > 0) {
                                  recordCropHistory("intro", introImageTransform as PhotoTransform);
                                }
                                setIntroImageTransform(t);
                              }}
                              onSlotElement={activeSlotId === "intro" ? (el) => { activeSlotRef.current = el; } : undefined}
                              onRegisterCallbacks={activeSlotId === "intro" ? (zoomCbs) => {
                                setFocusCallbacks({
                                  onZoomIn: zoomCbs.onZoomIn,
                                  onZoomOut: zoomCbs.onZoomOut,
                                  onReset: zoomCbs.onReset,
                                  onRotate: zoomCbs.onRotate,
                                  onDelete: () => { setIntroImageTransform(null); setActiveSlotId(null); setFocusCallbacks(null); },
                                  onReplace: () => { /* intro replace handled in left panel */ },
                                });
                              } : undefined}
                            />
                          </div>
                        ) : introMode === "text" && introText ? (
                          <div className={cn(
                            "w-full max-h-full overflow-hidden text-center text-white/95 whitespace-pre-wrap text-[0.85rem] md:text-[1rem] leading-relaxed",
                            fonts[coverFont]
                          )}>
                            {introText}
                          </div>
                        ) : (
                          <div className="text-white/40 text-[10px] md:text-xs uppercase tracking-widest font-sans text-center">
                            Add an image or text from the Cover step
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  {activeSlotId === "intro" && focusCallbacks && (
                    <FocusToolbar
                      slotRef={activeSlotRef}
                      containerRef={previewContainerRef}
                      activeSlotId={activeSlotId}
                      onZoomIn={focusCallbacks.onZoomIn}
                      onZoomOut={focusCallbacks.onZoomOut}
                      onReset={focusCallbacks.onReset}
                      onRotate={focusCallbacks.onRotate}
                      onDone={() => { setActiveSlotId(null); setFocusCallbacks(null); }}
                      onReplace={focusCallbacks.onReplace}
                      onDelete={focusCallbacks.onDelete}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      canUndo={cropHistory.slotId === activeSlotId && cropHistory.undo.length > 0}
                      canRedo={cropHistory.slotId === activeSlotId && cropHistory.redo.length > 0}
                    />
                  )}
               </div>
            ) : view === "cover" ? (
               <div ref={(node) => { (previewContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node; }} className={cn("flex items-center justify-center px-3 py-2 md:p-6 w-full transition-transform duration-300 origin-top relative", isFullscreen ? "scale-[1.1] sm:scale-[1.2] md:scale-100" : "scale-[0.85] sm:scale-[0.95] md:scale-100")} onClick={() => { if (activeSlotId === "cover") { setActiveSlotId(null); setFocusCallbacks(null); } }}>
                  <div className={cn("flex items-center shadow-book rounded-[2px] w-[84vw] md:w-[780px] max-w-full", activeSlotId === "cover" ? "overflow-visible" : "overflow-hidden")}>


                    {/* BACK COVER */}
                    <div 
                      className={cn(
                        "w-[calc(50%-6px)] md:w-[calc(50%-10px)] shrink-0 min-w-0 relative flex flex-col items-center justify-end p-8 transition-all duration-300 overflow-hidden", 
                        pageAspectClass
                      )} 
                      style={{ backgroundColor: coverColor, ...pageAspectStyle }}
                    >
                       <div className="flex flex-col items-center gap-2 mb-4">
                          <span
                            className={cn("text-[9px] md:text-[10px] text-center px-4 leading-relaxed", fonts[coverFont])}
                            style={{ color: titleColor || DEFAULT_TITLE_COLOR, opacity: 0.7 }}
                          >
                            {coverTitle || "Your Title"}
                          </span>
                       </div>
                       <span className="font-sans text-[8px] md:text-[9px] tracking-widest uppercase text-white/30 mb-6">PIXIBOOKS</span>

                       <StickerOverlay
                         face="back"
                         selectedStickerId={selectedStickerId}
                         setSelectedStickerId={setSelectedStickerId}
                       />
                    </div>

                    {/* SPINE */}
                    <Spine />

                    {/* FRONT COVER */}
                    <div 
                      className={cn(
                        "w-[calc(50%-6px)] md:w-[calc(50%-10px)] shrink-0 min-w-0 relative transition-all duration-300", 
                        activeSlotId === "cover" ? "overflow-visible z-[60]" : "overflow-hidden",
                        pageAspectClass
                      )} 
                      // containerType:'inline-size' lets the title h1 use cqw
                      // units that scale with the cover preview width.
                      style={{ backgroundColor: coverColor, containerType: "inline-size", ...pageAspectStyle }}
                    >
                      {/* Full Bleed Image + dark overlay */}
                      {coverPhoto && coverMode === "full" && (
                        <>
                          <div
                            className={cn("absolute inset-0", activeSlotId === "cover" ? "z-[55] overflow-visible" : "z-0 overflow-hidden")}
                            onClick={(e) => { e.stopPropagation(); setActiveSlotId("cover"); }}
                          >
                            <ImageTransformer
                              photo={coverPhoto}
                              transform={(coverPhotoTransform as PhotoTransform) || { scale: 0, x: 0, y: 0 }}
                              isActive={activeSlotId === "cover"}
                              isFullscreen={isFullscreen}
                              onTransformChange={(t) => {
                                if (activeSlotId === "cover" && coverPhotoTransform && (coverPhotoTransform.scale ?? 0) > 0) {
                                  recordCropHistory("cover", coverPhotoTransform as PhotoTransform);
                                }
                                setCoverPhotoTransform(t);
                              }}
                              onSlotElement={activeSlotId === "cover" ? (el) => { activeSlotRef.current = el; } : undefined}
                              onRegisterCallbacks={activeSlotId === "cover" ? (zoomCbs) => {
                                setFocusCallbacks({
                                  onZoomIn: zoomCbs.onZoomIn,
                                  onZoomOut: zoomCbs.onZoomOut,
                                  onReset: zoomCbs.onReset,
                                  onRotate: zoomCbs.onRotate,
                                  onDelete: () => { setCoverPhotoTransform(null); setActiveSlotId(null); setFocusCallbacks(null); },
                                  onReplace: () => { /* cover replace handled in left panel */ },
                                });
                              } : undefined}
                            />
                          </div>
                          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/20 to-black/40 pointer-events-none z-[1]" />
                        </>
                      )}

                      {/* Split (Album) Mode: title shares the cover with the
                          photo. The split point now grows with the title size
                          so the title band always has enough room for the
                          chosen size + a two-line title without clipping. */}
                      {coverMode === "split" && coverPhoto && (
                        <div
                          className={cn(
                            "absolute bottom-0 left-0 right-0 p-3 md:p-[14px] pt-0",
                            SPLIT_PHOTO_HEIGHT[coverTitleSize || 'M'],
                            activeSlotId === "cover" ? "z-[55] overflow-visible" : "z-0"
                          )}
                          onClick={(e) => { e.stopPropagation(); setActiveSlotId("cover"); }}
                        >
                          <div className={cn("w-full h-full rounded-[2px] relative", activeSlotId === "cover" ? "overflow-visible" : "overflow-hidden")}>
                            <ImageTransformer
                              photo={coverPhoto}
                              transform={(coverPhotoTransform as PhotoTransform) || { scale: 0, x: 0, y: 0 }}
                              isActive={activeSlotId === "cover"}
                              isFullscreen={isFullscreen}
                              onTransformChange={(t) => {
                                if (activeSlotId === "cover" && coverPhotoTransform && (coverPhotoTransform.scale ?? 0) > 0) {
                                  recordCropHistory("cover", coverPhotoTransform as PhotoTransform);
                                }
                                setCoverPhotoTransform(t);
                              }}
                              onSlotElement={activeSlotId === "cover" ? (el) => { activeSlotRef.current = el; } : undefined}
                              onRegisterCallbacks={activeSlotId === "cover" ? (zoomCbs) => {
                                setFocusCallbacks({
                                  onZoomIn: zoomCbs.onZoomIn,
                                  onZoomOut: zoomCbs.onZoomOut,
                                  onReset: zoomCbs.onReset,
                                  onRotate: zoomCbs.onRotate,
                                  onDelete: () => { setCoverPhotoTransform(null); setActiveSlotId(null); setFocusCallbacks(null); },
                                  onReplace: () => {},
                                });
                              } : undefined}
                            />
                          </div>
                        </div>
                      )}

                      {/* Title area. In split mode the title shares the
                          cover with the photo; the band's height grows with
                          the chosen title size (SPLIT_TITLE_HEIGHT) so two-
                          line titles don't get clipped. overflow-hidden in
                          split mode keeps anything that still overflows from
                          spilling onto the photo or past the cover edge. */}
                      <div className={cn(
                        "absolute left-0 right-0 flex flex-col z-10 pointer-events-none",
                        (coverMode === "split" && coverPhoto)
                          ? cn(TITLE_SAFE_INSET_SPLIT[coverTitleSize || 'M'], "top-0 overflow-hidden", SPLIT_TITLE_HEIGHT[coverTitleSize || 'M'])
                          : cn(TITLE_SAFE_INSET_FULL[coverTitleSize || 'M'], "top-0 bottom-0"),
                        TitlePositionClasses[titlePosition || 'middle'] as string
                      )}>
                        <div className="relative text-center mx-auto w-full max-w-full">
                          <h1
                            className={cn(
                              "break-words w-full line-clamp-3",
                              (coverMode === "full" && coverPhoto) ? "drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]" : "drop-shadow-sm",
                              fonts[coverFont]
                            )}
                            style={{
                              color: titleColor || DEFAULT_TITLE_COLOR,
                              ...getTitleFontStyle(coverTitleSize),
                              wordBreak: "break-word",
                              overflowWrap: "break-word",
                            }}
                          >
                            {coverTitle || "Your Title Here"}
                          </h1>
                          {showYear && (
                            <span
                              className={cn(
                                "block text-sm md:text-base mt-1 md:mt-2",
                                (coverMode === "full" && coverPhoto) ? "drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]" : ""
                              )}
                              style={{ color: titleColor || DEFAULT_TITLE_COLOR, opacity: 0.85 }}
                            >
                              {coverYear}
                            </span>
                          )}
                        </div>
                      </div>
                      
                      {((coverMode === "split" && coverPhoto) || !coverPhoto) && (
                        <span className="absolute bottom-2 md:bottom-4 left-1/2 -translate-x-1/2 font-sans text-[7px] md:text-[9px] tracking-widest uppercase text-white/40 z-20 pointer-events-none">PIXIBOOKS</span>
                      )}

                      <StickerOverlay
                        face="front"
                        selectedStickerId={selectedStickerId}
                        setSelectedStickerId={setSelectedStickerId}
                        onEmptyAreaActivate={coverPhoto ? () => setActiveSlotId("cover") : undefined}
                      />
                    </div>
                  </div>
                  {activeSlotId === "cover" && focusCallbacks && (
                    <FocusToolbar
                      slotRef={activeSlotRef}
                      containerRef={previewContainerRef}
                      activeSlotId={activeSlotId}
                      onZoomIn={focusCallbacks.onZoomIn}
                      onZoomOut={focusCallbacks.onZoomOut}
                      onReset={focusCallbacks.onReset}
                      onRotate={focusCallbacks.onRotate}
                      onDone={() => { setActiveSlotId(null); setFocusCallbacks(null); }}
                      onReplace={focusCallbacks.onReplace}
                      onDelete={focusCallbacks.onDelete}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      canUndo={cropHistory.slotId === activeSlotId && cropHistory.undo.length > 0}
                      canRedo={cropHistory.slotId === activeSlotId && cropHistory.redo.length > 0}
                    />
                  )}
               </div>
            ) : (
               <div ref={(node) => { (previewContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node; (bookAreaRef as React.MutableRefObject<HTMLDivElement | null>).current = node; }} className="flex items-center justify-center w-full h-full px-3 py-2 md:p-6 relative" onClick={() => { if (activeSlotId) { setActiveSlotId(null); setFocusCallbacks(null); } }}>
                  <div className={cn("flex items-center justify-center shadow-book bg-border rounded-[2px] relative w-[84vw] md:w-[780px] max-w-full origin-center transition-transform duration-300 ease-out will-change-transform [backface-visibility:hidden]", activeSlotId ? "overflow-visible" : "overflow-hidden")} style={{ transform: `scale(${bookScale}) translateZ(0)` }}>

                    {activeSlotId && (
                      <div className="absolute inset-0 bg-black/30 z-[40] rounded-[2px] pointer-events-none" />
                    )}

                    {singlePageMode ? (
                      <div className={cn(
                        "w-full shrink-0 min-w-0 rounded-[2px] flex flex-col relative",
                        activeSlotId?.includes(activePageSide) ? "overflow-visible z-[50]" : "overflow-hidden z-0",
                        getThemeBg(computedTheme),
                        pageAspectClass
                      )} style={pageAspectStyle}>
                         <PageRenderer
                             spreadIndex={currentSpreadIdx}
                             side={activePageSide}
                             page={activePageSide === "leftPage" ? spreadData.leftPage : spreadData.rightPage}
                             theme={computedTheme}
                             photos={photos}
                             selectedSize={selectedSize}
                             activeSlotId={activeSlotId}
                             setActiveSlotId={setActiveSlotId}
                             activeSlotRef={activeSlotRef}
                             onRegisterFocusCallbacks={(cbs) => setFocusCallbacks(cbs)}
                             recordCropHistory={recordCropHistory}
                             resetCropHistoryForSlot={resetCropHistoryForSlot}
                             isFullscreen={isFullscreen}
                           />
                      </div>
                    ) : (
                      <>
                        <div className={cn(
                          "w-[calc(50%-6px)] max-w-[380px] shrink-0 min-w-0 border-r-[1px] border-border/80 rounded-l-[2px] flex flex-col relative",
                          activeSlotId?.includes("leftPage") ? "overflow-visible z-[50]" : "overflow-hidden z-0",
                          getThemeBg(computedTheme), 
                          pageAspectClass
                        )} style={pageAspectStyle}>
                           <PageRenderer 
                               spreadIndex={currentSpreadIdx} 
                               side="leftPage" 
                               page={spreadData.leftPage} 
                               theme={computedTheme} 
                               photos={photos} 
                               selectedSize={selectedSize}
                               activeSlotId={activeSlotId}
                               setActiveSlotId={setActiveSlotId}
                               activeSlotRef={activeSlotRef}
                               onRegisterFocusCallbacks={(cbs) => setFocusCallbacks(cbs)}
                               recordCropHistory={recordCropHistory}
                               resetCropHistoryForSlot={resetCropHistoryForSlot}
                               isFullscreen={isFullscreen}
                             />
                        </div>

                        <div className="hidden md:block w-[12px] h-full bg-border/20 shadow-inner z-10" />

                        <div className={cn(
                          "w-[calc(50%-6px)] max-w-[380px] shrink-0 min-w-0 border-l-[1px] border-border/80 rounded-r-[2px] flex flex-col relative",
                          activeSlotId?.includes("rightPage") ? "overflow-visible z-[50]" : "overflow-hidden z-0",
                          getThemeBg(computedTheme), 
                          pageAspectClass
                        )} style={pageAspectStyle}>
                           <PageRenderer 
                               spreadIndex={currentSpreadIdx} 
                               side="rightPage" 
                               page={spreadData.rightPage} 
                               theme={computedTheme} 
                               photos={photos} 
                               selectedSize={selectedSize}
                               activeSlotId={activeSlotId}
                               setActiveSlotId={setActiveSlotId}
                               activeSlotRef={activeSlotRef}
                               onRegisterFocusCallbacks={(cbs) => setFocusCallbacks(cbs)}
                               recordCropHistory={recordCropHistory}
                               resetCropHistoryForSlot={resetCropHistoryForSlot}
                               isFullscreen={isFullscreen}
                             />
                        </div>
                      </>
                    )}
                  </div>

                  {activeSlotId && focusCallbacks && (
                    <FocusToolbar
                      slotRef={activeSlotRef}
                      containerRef={previewContainerRef}
                      activeSlotId={activeSlotId}
                      onZoomIn={focusCallbacks.onZoomIn}
                      onZoomOut={focusCallbacks.onZoomOut}
                      onReset={focusCallbacks.onReset}
                      onRotate={focusCallbacks.onRotate}
                      onDone={() => { setActiveSlotId(null); setFocusCallbacks(null); }}
                      onReplace={focusCallbacks.onReplace}
                      onDelete={focusCallbacks.onDelete}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      canUndo={cropHistory.slotId === activeSlotId && cropHistory.undo.length > 0}
                      canRedo={cropHistory.slotId === activeSlotId && cropHistory.redo.length > 0}
                    />
                  )}
               </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 3. Footer Area: Spread / Page Counter */}
      {view === "pages" && (() => {
        const currentPageNumber = (currentSpread - 1) * 2 + (activePageSide === "leftPage" ? 1 : 2);
        const isFirstPage = currentSpread === 1 && activePageSide === "leftPage";
        const isLastPage = currentSpread === maxSpreads && activePageSide === "rightPage";

        const goPrev = () => {
          if (singlePageMode) {
            if (activePageSide === "rightPage") {
              setActivePageSide("leftPage");
            } else if (currentSpread > 1) {
              setCurrentSpread(currentSpread - 1);
              setActivePageSide("rightPage");
            }
          } else {
            setCurrentSpread(Math.max(1, currentSpread - 1));
          }
          setActiveSlotId(null);
          setFocusCallbacks(null);
        };

        const goNext = () => {
          if (singlePageMode) {
            if (activePageSide === "leftPage") {
              setActivePageSide("rightPage");
            } else if (currentSpread < maxSpreads) {
              setCurrentSpread(currentSpread + 1);
              setActivePageSide("leftPage");
            }
          } else {
            setCurrentSpread(Math.min(maxSpreads, currentSpread + 1));
          }
          setActiveSlotId(null);
          setFocusCallbacks(null);
        };

        const prevDisabled = singlePageMode ? isFirstPage : currentSpread === 1;
        const nextDisabled = singlePageMode ? isLastPage : currentSpread === maxSpreads;

        return (
          <div className="shrink-0 pt-3 md:pt-4 pb-2 flex justify-between items-center w-full max-w-[240px]">
             <button
               onClick={goPrev}
               disabled={prevDisabled}
               className="w-10 h-10 rounded-full flex items-center justify-center text-body-color hover:text-brown hover:bg-white disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
             >
               <ChevronLeft size={20} />
             </button>
             <span className="text-xs md:text-sm text-body-color font-sans font-medium tracking-widest">
               {singlePageMode
                 ? `PAGE ${currentPageNumber} / ${pageCount}`
                 : `SPREAD ${currentSpread} / ${maxSpreads}`}
             </span>
             <button
               onClick={goNext}
               disabled={nextDisabled}
               className="w-10 h-10 rounded-full flex items-center justify-center text-body-color hover:text-brown hover:bg-white disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
             >
               <ChevronRight size={20} />
             </button>
          </div>
        );
      })()}
    </div>
  );
}

// Sub-component to render the specific layout with Drop Targets and actual photo images
function PageRenderer({ 
  spreadIndex, side, page, theme, photos, selectedSize, 
  activeSlotId, setActiveSlotId, activeSlotRef, onRegisterFocusCallbacks,
  recordCropHistory, resetCropHistoryForSlot, isFullscreen,
}: { 
  spreadIndex: number, side: "leftPage" | "rightPage", page: { layout?: string; photoIds?: string[]; transforms?: Record<number, PhotoTransform> }, theme: string, photos: Photo[], selectedSize: string,
  activeSlotId: string | null, setActiveSlotId: (id: string | null) => void,
  activeSlotRef?: React.MutableRefObject<HTMLDivElement | null>,
  onRegisterFocusCallbacks?: (cbs: { onZoomIn: () => void, onZoomOut: () => void, onReset: () => void, onRotate: () => void, onReplace: (file: File) => void, onDelete: () => void }) => void,
  recordCropHistory?: (slotId: string, prev: PhotoTransform) => void,
  resetCropHistoryForSlot?: (slotId: string) => void,
  isFullscreen?: boolean,
}) {
  const context = useStudio();
  const { updatePhotoTransform } = context;
  // Map by index — do NOT collapse holes. swapPhotoToSlot writes by slot
  // index (page.photoIds[slotIndex] = id), which can produce a sparse array
  // when earlier slots are still empty. If we filter out the holes here,
  // every photo after a hole shifts to a lower index and ends up rendered
  // in the wrong grid cell. Keep the array index-aligned with slot index.
  const assignedPhotos: (Photo | undefined)[] = (page.photoIds || []).map(
    (id: string | undefined) => (id ? photos.find(p => p.id === id) : undefined)
  );
  // Set true synchronously before triggering a commit that should not be
  // recorded in the undo history (e.g. Reset). Consumed by the next call into
  // onTransformChange.
  const suppressHistoryRef = useRef(false);

  const isFullBleed = page.layout === "Full Page";
  const p = isFullBleed ? "p-0" : "p-3 md:p-5"; // refined margins for non-bleed
  const r = theme === "elegant" ? "rounded-[2px]" : "rounded-none"; // inner rounding

  const renderSlotWrapper = (activeIds: number[], className: string, content: React.ReactNode, style?: React.CSSProperties) => {
    const isActive = activeIds.some(idx => activeSlotId === `${spreadIndex}-${side}-${idx}`);
    return (
      <div 
        className={cn(className, isActive ? "relative z-[60] overflow-visible" : "relative z-10")} 
        style={style}
      >
        {content}
      </div>
    );
  };

  const renderSlot = (idx: number) => {
    const slotId = `${spreadIndex}-${side}-${idx}`;
    const transform = page.transforms?.[idx] || { scale: 0, x: 0, y: 0 };
    const isActive = activeSlotId === slotId;
    const slotPhoto = assignedPhotos[idx];

    return (
      // React key intentionally omits spreadIndex AND side so the slot
      // (and the ImageTransformer / <img> inside it) is reused when the
      // user navigates to an adjacent spread that shares this layout, and
      // — in mobile-fullscreen single-page mode — when they flip between
      // the left and right page of the same spread. Each PageRenderer
      // call is its own React subtree so `idx` is sufficient for sibling
      // uniqueness. The dnd-kit `id` still includes spreadIndex + side so
      // each underlying drop target remains distinct.
      <DroppablePageSlot
        key={idx}
        id={slotId}
        innerRounding={r}
        spreadIndex={spreadIndex}
        side={side}
        slotIndex={idx}
        hasImage={!!slotPhoto}
        isActive={isActive}
        onClick={(e: React.MouseEvent) => {
          if (slotPhoto) {
            e.stopPropagation();
            setActiveSlotId(slotId);
          }
        }}
      >
        {slotPhoto && (
          <ImageTransformer 
            photo={slotPhoto}
            transform={transform}
            isActive={isActive}
            isFullscreen={isFullscreen}
            onTransformChange={(t) => {
              const suppressed = suppressHistoryRef.current;
              suppressHistoryRef.current = false;
              if (isActive && !suppressed && transform.scale > 0) {
                recordCropHistory?.(slotId, transform);
              }
              updatePhotoTransform(spreadIndex, side, idx, t);
            }}
            onSlotElement={isActive ? (el) => { if (activeSlotRef) { activeSlotRef.current = el; } } : undefined}
            onRegisterCallbacks={isActive ? (zoomCbs) => {
              onRegisterFocusCallbacks?.({
                onZoomIn: zoomCbs.onZoomIn,
                onZoomOut: zoomCbs.onZoomOut,
                // Reset is intentionally excluded from undo history per spec
                onReset: () => {
                  suppressHistoryRef.current = true;
                  zoomCbs.onReset();
                },
                onRotate: zoomCbs.onRotate,
                onDelete: () => {
                  context.clearSlot(spreadIndex, side, idx);
                  setActiveSlotId(null);
                },
                onReplace: async (file: File) => {
                  // Canonical intake: resize first, then add to studio +
                  // upload queue. Avoids holding the original full-resolution
                  // bitmap in memory and matches the rest of the app.
                  const [newPhoto] = await context.intakeRawFiles([file]);
                  if (!newPhoto) return;
                  context.swapPhotoToSlot(newPhoto.id, spreadIndex, side, idx);
                  // Replace starts a fresh history session for this slot —
                  // prior undo entries belong to the old image and must
                  // not be applied to the new one.
                  resetCropHistoryForSlot?.(slotId);
                },
              });
            } : undefined}
          />
        )}
      </DroppablePageSlot>
    );
  };

  const layout: string = page.layout || "blank";

  // ── BLANK ──────────────────────────────────────────────────────────────────
  if (layout === "blank") {
    return (
      <div className={cn("w-full h-full", p)}>
        <DroppablePageSlot id={`${spreadIndex}-${side}-0`} innerRounding={r} spreadIndex={spreadIndex} side={side} slotIndex={0} hasImage={false}>
          <div />
        </DroppablePageSlot>
      </div>
    );
  }

  // ── ONE PHOTO — centred, with margin ──────────────────────────────────────
  if (layout === "One Photo") {
    return (
      <div className={cn("w-full h-full", p)}>
        {renderSlotWrapper([0], "w-full h-full", renderSlot(0))}
      </div>
    );
  }

  if (layout === "Full Page") {
    return (
      <div className="w-full h-full p-0">
        {renderSlotWrapper([0], "w-full h-full", renderSlot(0))}
      </div>
    );
  }

  // ── SIDE BY SIDE — two equal vertical columns ──────────────────────────────
  if (layout === "Side by Side") {
    return (
      <div className={cn("w-full h-full flex flex-row gap-[2px]", p)}>
        {renderSlotWrapper([0], "flex-1 h-full", renderSlot(0))}
        {renderSlotWrapper([1], "flex-1 h-full", renderSlot(1))}
      </div>
    );
  }

  // ── STACKED — two equal horizontal rows ────────────────────────────────────
  if (layout === "Stacked") {
    return (
      <div className={cn("w-full h-full flex flex-col gap-[2px]", p)}>
        {renderSlotWrapper([0], "flex-1 w-full", renderSlot(0))}
        {renderSlotWrapper([1], "flex-1 w-full", renderSlot(1))}
      </div>
    );
  }

  // ── BIG + SMALL — top 65% one image, bottom 35% one image ─────────────────
  if (layout === "Big + Small") {
    return (
      <div className={cn("w-full h-full flex flex-col gap-[2px]", p)}>
        {renderSlotWrapper([0], "w-full", renderSlot(0), { flex: "0 0 65%" })}
        {renderSlotWrapper([1], "w-full", renderSlot(1), { flex: "0 0 calc(35% - 2px)" })}
      </div>
    );
  }

  // ── ONE BIG, TWO SMALL — left 60% large, right 40% two stacked ───────────
  if (layout === "One Big, Two Small") {
    return (
      <div className={cn("w-full h-full flex flex-row gap-[2px]", p)}>
        {renderSlotWrapper([0], "h-full", renderSlot(0), { flex: "0 0 60%" })}
        {renderSlotWrapper([1, 2], "h-full flex flex-col gap-[2px]", (
          <>
            {renderSlotWrapper([1], "flex-1 min-h-0", renderSlot(1))}
            {renderSlotWrapper([2], "flex-1 min-h-0", renderSlot(2))}
          </>
        ), { flex: "0 0 calc(40% - 2px)" })}
      </div>
    );
  }

  // ── 6 PHOTO GRID — 2×3 on square books, 3×2 on Journey (landscape) ────────
  if (layout === "6 Photo Grid") {
    const isJourney = selectedSize === "journey";
    const cols = isJourney ? 3 : 2;
    const rows = isJourney ? 2 : 3;
    return (
      <div className={cn("w-full h-full grid gap-[2px]", p)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
        {Array.from({ length: 6 }).map((_, i) => renderSlotWrapper([i], "w-full h-full min-w-0 min-h-0", renderSlot(i)))}
      </div>
    );
  }

  // ── 9 PHOTO GRID — 3×3 on all sizes; extra padding on Journey ─────────────
  if (layout === "9 Photo Grid") {
    const isJourney = selectedSize === "journey";
    const padClass = isJourney ? "p-4 md:p-6" : p;
    const gapClass = isJourney ? "gap-[4px]" : "gap-[2px]";
    return (
      <div className={cn("w-full h-full grid grid-cols-3 grid-rows-3", gapClass, padClass)}>
        {Array.from({ length: 9 }).map((_, i) => renderSlotWrapper([i], "w-full h-full min-w-0 min-h-0", renderSlot(i)))}
      </div>
    );
  }

  // ── FOUR PHOTOS removed as per request ──────────────────────────────────────────
  
  // Fallback for any unrecognised layout string
  return <div className="text-[9px] text-body-color/50 m-auto">{layout}</div>;
}

function ImageTransformer({ 
  photo, 
  transform, 
  onTransformChange, 
  isActive, 
  onSlotElement,
  onRegisterCallbacks,
  isFullscreen,
}: { 
  photo: Photo, 
  transform: PhotoTransform, 
  onTransformChange: (t: PhotoTransform) => void,
  isActive: boolean,
  onSlotElement?: (el: HTMLDivElement | null) => void,
  onRegisterCallbacks?: (cbs: { onZoomIn: () => void, onZoomOut: () => void, onReset: () => void, onRotate: () => void }) => void,
  isFullscreen?: boolean,
}) {
  // Latest fullscreen state, read inside callbacks/effects without
  // re-creating them. `commitBaselineWhenStable` defers a commit across rAFs
  // and may resolve after the user has toggled fullscreen, so we always
  // check the live value at commit time rather than the value captured when
  // the deferred chain started.
  const isFullscreenRef = useRef(!!isFullscreen);
  isFullscreenRef.current = !!isFullscreen;
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const isDraggingRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const initImgPosRef = useRef({ x: 0, y: 0 });
  const liveRef = useRef<{ scale: number; x: number; y: number; rotation: number }>({ ...transform, rotation: transform.rotation || 0 });
  const lastCommittedRef = useRef(transform);
  // Authoritative baseline used by reconcile to compute the proportional
  // visual transform when the slot resizes. Updated only on user-driven
  // commits (pan/zoom/reset/replace/initial-fit) and not on transient
  // slot-change reconciles. This prevents intermediate slot dimensions
  // captured during layout animations or fullscreen <-> spread remounts
  // from corrupting the photo's reference framing.
  const baselineRef = useRef<PhotoTransform>(transform);

  if (
    transform.scale !== lastCommittedRef.current.scale ||
    transform.x !== lastCommittedRef.current.x ||
    transform.y !== lastCommittedRef.current.y ||
    transform.slotW !== lastCommittedRef.current.slotW ||
    transform.slotH !== lastCommittedRef.current.slotH ||
    (transform.rotation || 0) !== (lastCommittedRef.current.rotation || 0)
  ) {
    liveRef.current = { scale: transform.scale, x: transform.x, y: transform.y, rotation: transform.rotation || 0 };
    baselineRef.current = transform;
    lastCommittedRef.current = transform;
  }

  const natRef = useRef<{ w: number; h: number } | null>(null);
  const wheelTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [imgNat, setImgNat] = useState<{ w: number; h: number } | null>(null);
  const pinchRef = useRef<{ dist: number; scale: number; cx: number; cy: number } | null>(null);
  const onTransformChangeRef = useRef(onTransformChange);
  onTransformChangeRef.current = onTransformChange;
  const onRegisterCallbacksRef = useRef(onRegisterCallbacks);
  onRegisterCallbacksRef.current = onRegisterCallbacks;
  // rAF handle for the deferred "commit baseline once the slot is stable"
  // path used by initial-fit and backfill reconciles.
  const stableCommitRafRef = useRef<number | null>(null);

  const containerCallbackRef = useCallback((node: HTMLDivElement | null) => {
    (containerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    if (isActive && onSlotElement) onSlotElement(node);
  }, [isActive, onSlotElement]);

  // Layout-true slot dimensions (offsetWidth/offsetHeight) — these reflect
  // the slot's CSS layout box and are NOT affected by any ancestor's CSS
  // transform. Reading them avoids the mid-animation flash that would
  // otherwise occur when an ancestor (e.g. the bookScale wrapper that
  // animates between fullscreen and spread view on mobile) is partway
  // through a `transform: scale(...)` transition: getBoundingClientRect
  // would return visually-scaled dims at that moment, the slot-reconcile
  // would fit the photo to those intermediate dims, and the photo would
  // stay at the wrong fit after the transition because CSS transforms
  // don't fire ResizeObserver. Using offsetWidth/offsetHeight gives us the
  // final layout box up front, so the photo's transform math is computed
  // once against the correct target size and the parent's visual scale
  // animation propagates to the photo naturally.
  const getSlotLayoutDims = useCallback(() => {
    const c = containerRef.current;
    if (!c) return { w: 0, h: 0 };
    const w = c.offsetWidth;
    const h = c.offsetHeight;
    if (w > 0 && h > 0) return { w, h };
    // Fallback for inline / display:none parents where offset* is 0.
    const r = c.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }, []);

  const isRot90Deg = (rot: number) => {
    const norm = ((rot % 360) + 360) % 360;
    return norm === 90 || norm === 270;
  };
  const aabbDimsFor = useCallback((scale: number, rotation: number) => {
    const nat = natRef.current;
    if (!nat) return { sw: 0, sh: 0, aabbW: 0, aabbH: 0 };
    const sw = nat.w * scale;
    const sh = nat.h * scale;
    const r90 = isRot90Deg(rotation);
    return { sw, sh, aabbW: r90 ? sh : sw, aabbH: r90 ? sw : sh };
  }, []);
  const minScaleFor = useCallback((rotation: number) => {
    const nat = natRef.current;
    if (!containerRef.current || !nat) return 0;
    const { w, h } = getSlotLayoutDims();
    if (w === 0 || h === 0) return 0;
    const r90 = isRot90Deg(rotation);
    const effW = r90 ? nat.h : nat.w;
    const effH = r90 ? nat.w : nat.h;
    return Math.max(w / effW, h / effH);
  }, [getSlotLayoutDims]);
  const getMinScale = useCallback(() => minScaleFor(liveRef.current.rotation || 0), [minScaleFor]);
  const makeTransformStr = (x: number, y: number, scale: number, rotation: number, sw: number, sh: number) => {
    if (!rotation) return `translate(${x}px, ${y}px) scale(${scale})`;
    return `translate(${x}px, ${y}px) translate(${sw / 2}px, ${sh / 2}px) rotate(${rotation}deg) translate(${-sw / 2}px, ${-sh / 2}px) scale(${scale})`;
  };

  const commitToReact = useCallback(() => {
    // Persist layout-true slot dims (offsetWidth/offsetHeight) so the saved
    // baseline reflects the slot's CSS layout box rather than its
    // visually-scaled bounding rect — keeps the baseline stable across
    // fullscreen <-> spread toggles where an ancestor wrapper is mid-
    // transform-animation.
    const dims = getSlotLayoutDims();
    const hasRealSlot = dims.w > 0 && dims.h > 0;
    const prev = lastCommittedRef.current;
    const prevSlotW = prev.slotW ?? 0;
    const prevSlotH = prev.slotH ?? 0;
    const inFullscreen = isFullscreenRef.current;
    const haveBaselineSlot = prevSlotW > 0 && prevSlotH > 0;

    // The studio renderer (CSS transform) uses x/y/scale raw against the
    // current slot, while the PDF renderer (interiorPdf.ts) rescales by
    // currentSlot/transform.slotW. So the saved transform must keep slotW,
    // slotH and x/y/scale in the SAME reference frame, otherwise the studio
    // shows wrong framing on un-expand and drag bounds clamp incorrectly.
    //
    //   (a) Normal mode: capture current slot + raw values (status quo).
    //   (b) Fullscreen WITH a prior normal-mode baseline: keep saved
    //       slotW/slotH and translate x/y/scale from fullscreen-frame →
    //       normal-frame using ratio = prev.slotW / dims.w. Single ratio
    //       suffices because fullscreen is a proportional zoom of the same
    //       slot (aspect preserved).
    //   (c) Fullscreen with no prior baseline (first edit in fullscreen):
    //       capture fullscreen slot dims AND raw values together so the
    //       saved frame is internally consistent. reconcileToSlot's existing
    //       slot-mismatch rescale path then rescales correctly on un-expand.
    let slotW: number, slotH: number, x: number, y: number, scale: number;
    if (!inFullscreen && hasRealSlot) {
      slotW = dims.w; slotH = dims.h;
      x = liveRef.current.x; y = liveRef.current.y; scale = liveRef.current.scale;
    } else if (inFullscreen && haveBaselineSlot && hasRealSlot) {
      const ratio = prevSlotW / dims.w;
      slotW = prevSlotW; slotH = prevSlotH;
      x = liveRef.current.x * ratio;
      y = liveRef.current.y * ratio;
      scale = liveRef.current.scale * ratio;
    } else if (inFullscreen && !haveBaselineSlot && hasRealSlot) {
      slotW = dims.w; slotH = dims.h;
      x = liveRef.current.x; y = liveRef.current.y; scale = liveRef.current.scale;
    } else {
      // No real slot (hidden / mid-unmount) — preserve the previous baseline.
      slotW = prevSlotW; slotH = prevSlotH;
      x = liveRef.current.x; y = liveRef.current.y; scale = liveRef.current.scale;
    }

    const rotation = liveRef.current.rotation || 0;
    const newTransform: PhotoTransform = rotation
      ? { scale, x, y, slotW, slotH, rotation }
      : { scale, x, y, slotW, slotH };
    lastCommittedRef.current = newTransform;
    baselineRef.current = newTransform;
    onTransformChangeRef.current(newTransform);
  }, [getSlotLayoutDims]);

  // Apply a visual transform directly to the DOM (and update liveRef) without
  // persisting anything to React state. Used by reconcile when the slot has
  // resized: we re-fit the photo to the new slot for display, but leave the
  // saved baseline alone so future reconciles still compute proportions
  // against the originally-edited slot rather than against a transient
  // intermediate dimension captured during a layout transition.
  const applyVisualOnly = useCallback((scale: number, x: number, y: number, rotation?: number) => {
    const rot = typeof rotation === "number" ? rotation : (liveRef.current.rotation || 0);
    liveRef.current = { scale, x, y, rotation: rot };
    const nat = natRef.current;
    if (imgRef.current && nat) {
      const sw = nat.w * scale;
      const sh = nat.h * scale;
      imgRef.current.style.transform = makeTransformStr(x, y, scale, rot, sw, sh);
    }
  }, []);

  // Defer a commit until the slot's measured size has been stable across two
  // consecutive animation frames. Used for the initial-fit and backfill
  // reconcile paths where we genuinely need to write a baseline back, but
  // must avoid locking in a slot dimension that is still mid-animation,
  // mid-mount, or otherwise unsettled.
  //
  // The optional `refit` callback is invoked once the slot is stable, with
  // the now-stable rect, so the caller can re-derive the visual transform
  // against the actual commit-time dimensions before they get persisted.
  // This eliminates a subtle inconsistency the previous implementation had:
  // initial-fit / backfill called `applyVisualOnly` with a scale computed
  // from the rect at reconcile time, then `commitToReact` later read
  // `slotW`/`slotH` from the rect at commit time, so a slot that resized
  // between those two reads (e.g. the spread wrapper's 300ms transform
  // transition on mobile) would write a baseline whose `scale` and
  // `slotW`/`slotH` no longer described the same fit. The next
  // reconcile would then misclassify the photo and proportionally remap it
  // to a smaller-than-fit scale.
  //
  // If `gateInFullscreen` is true, the commit is skipped entirely while the
  // overlay is active. Initial-fit / backfill use this so an unedited photo
  // that mounts inside the fullscreen overlay (e.g. user navigated to a new
  // page in fullscreen) never persists a fullscreen-relative baseline that
  // would then mis-scale the photo when it re-mounts in normal spread view.
  // Cancel any in-flight deferred commit. Called whenever the user starts
  // a real interaction (drag, pinch, wheel) so the deferred refit cannot
  // race with — and clobber — the user's live transform once their input
  // has already moved past the reconcile-time intent.
  const cancelPendingStableCommit = useCallback(() => {
    if (stableCommitRafRef.current !== null) {
      cancelAnimationFrame(stableCommitRafRef.current);
      stableCommitRafRef.current = null;
    }
  }, []);

  const commitBaselineWhenStable = useCallback((
    refit?: (rect: { width: number; height: number }) => void,
    gateInFullscreen?: boolean,
  ) => {
    if (stableCommitRafRef.current !== null) {
      cancelAnimationFrame(stableCommitRafRef.current);
      stableCommitRafRef.current = null;
    }
    let lastDims: { w: number; h: number } | null = null;
    let attempts = 0;
    const finalize = (rect: { width: number; height: number }) => {
      stableCommitRafRef.current = null;
      // Don't lock a fullscreen-relative baseline into the persisted
      // transform. The visual was already applied for display; we just
      // refuse to update React state until the user is back in normal
      // spread view (or commits explicitly via a pan/zoom interaction).
      if (gateInFullscreen && isFullscreenRef.current) return;
      if (refit) refit(rect);
      commitToReact();
    };
    const tick = () => {
      attempts++;
      const c = containerRef.current;
      if (!c) {
        stableCommitRafRef.current = null;
        return;
      }
      // Read layout-true dims for stability detection so a parent's CSS
      // transform animation doesn't keep the loop spinning waiting for
      // visually-scaled bounds to settle. The slot's layout box stops
      // changing as soon as any class-driven layout swap completes, even if
      // an ancestor's transform: scale(...) is still animating.
      const dims = getSlotLayoutDims();
      if (dims.w <= 0 || dims.h <= 0) {
        // Still hidden / unmounted-ish — keep waiting, but bail eventually.
        if (attempts > 30) {
          stableCommitRafRef.current = null;
          return;
        }
        stableCommitRafRef.current = requestAnimationFrame(tick);
        return;
      }
      if (
        lastDims &&
        Math.abs(lastDims.w - dims.w) < 0.5 &&
        Math.abs(lastDims.h - dims.h) < 0.5
      ) {
        finalize({ width: dims.w, height: dims.h });
        return;
      }
      lastDims = { w: dims.w, h: dims.h };
      if (attempts > 30) {
        // Slot has been changing for ~30 frames (~500ms). Commit anyway —
        // we'd rather have a slightly stale baseline than no baseline at all.
        finalize({ width: dims.w, height: dims.h });
        return;
      }
      stableCommitRafRef.current = requestAnimationFrame(tick);
    };
    stableCommitRafRef.current = requestAnimationFrame(tick);
  }, [commitToReact, getSlotLayoutDims]);

  const clampAndApplyDOM = useCallback((scale: number, x: number, y: number, rotation?: number) => {
    const nat = natRef.current;
    if (!containerRef.current || !nat || !imgRef.current) return;
    const r = containerRef.current.getBoundingClientRect();
    const rot = typeof rotation === "number" ? rotation : (liveRef.current.rotation || 0);
    const ms = minScaleFor(rot);
    const s = Math.max(ms, Math.min(ms * 3, scale));
    const { sw, sh, aabbW, aabbH } = aabbDimsFor(s, rot);
    const minX = r.width - (sw + aabbW) / 2;
    const maxX = (aabbW - sw) / 2;
    const minY = r.height - (sh + aabbH) / 2;
    const maxY = (aabbH - sh) / 2;
    const cx = Math.max(minX, Math.min(maxX, x));
    const cy = Math.max(minY, Math.min(maxY, y));
    liveRef.current = { scale: s, x: cx, y: cy, rotation: rot };
    imgRef.current.style.transform = makeTransformStr(cx, cy, s, rot, sw, sh);
  }, [minScaleFor, aabbDimsFor]);

  const zoomTowardDOM = useCallback((mx: number, my: number, newScale: number) => {
    const st = liveRef.current;
    if (st.scale === 0) return;
    const nat = natRef.current;
    if (!nat) return;
    const k = newScale / st.scale;
    const sw = nat.w * st.scale;
    const sh = nat.h * st.scale;
    const cx = st.x + sw / 2;
    const cy = st.y + sh / 2;
    const ncx = (1 - k) * mx + k * cx;
    const ncy = (1 - k) * my + k * cy;
    const newSw = nat.w * newScale;
    const newSh = nat.h * newScale;
    clampAndApplyDOM(newScale, ncx - newSw / 2, ncy - newSh / 2, st.rotation || 0);
  }, [clampAndApplyDOM]);

  // Reconciles the persisted transform with the current slot dimensions.
  //
  // The "baseline" is the (scale, x, y, slotW, slotH) tuple the user
  // committed at their last edit (or at first fit). Reconcile re-fits the
  // photo to whatever slot it is currently being displayed in, deriving the
  // visual transform from the baseline so the same visible region of the
  // photo stays inside the frame across fullscreen <-> spread toggles,
  // layout swaps, and window resizes.
  //
  // Crucially, when only the slot has changed (no user edit), reconcile
  // applies the new visual to the DOM but does NOT overwrite the baseline.
  // This is what makes the round-trip lossless: every reconcile re-derives
  // from the user's original anchor, so transient layout states (mid
  // animation, ResizeObserver firing during a fullscreen exit, transformer
  // remount after fullscreen page navigation) cannot accumulate drift or
  // permanently shrink the photo. The baseline is only rewritten when the
  // user actually pans/zooms, when an unset photo gets its first fit, or
  // when an old book without saved slot dims needs to be backfilled.
  const reconcileToSlot = useCallback(() => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight || !containerRef.current) return;

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;

    if (!natRef.current || natRef.current.w !== iw || natRef.current.h !== ih) {
      natRef.current = { w: iw, h: ih };
      setImgNat({ w: iw, h: ih });
    }

    // Use the slot's layout-true dimensions (offsetWidth/offsetHeight),
    // not its visually-scaled bounding rect. On mobile, an ancestor wrapper
    // animates its `transform: scale(...)` over ~200ms when toggling
    // fullscreen; reading getBoundingClientRect during that window would
    // return mid-animation values, causing the photo to be fit to an
    // intermediate size and stay there after the transition (CSS transforms
    // don't fire ResizeObserver on the slot, so there's no second pass to
    // correct the fit). Layout dims give us the final target up front, and
    // the parent's visual scale animation then propagates to the photo
    // automatically because the photo lives inside that transform.
    const dims = getSlotLayoutDims();
    const slotW = dims.w;
    const slotH = dims.h;
    // Provide a getBoundingClientRect-shaped object to the existing
    // downstream math without renaming local variables. Width/height are
    // the layout dims; left/top aren't used by the fit math.
    const r = { width: slotW, height: slotH };
    // Skip entirely while the container is hidden or has not laid out yet —
    // a zero-sized slot is a transient state (mid layout swap, mid
    // unmount, display:none parent). Reconciling against it would either
    // crash the math or, worse, write degenerate dims to the baseline.
    // Whatever triggered this call (mount effect, ResizeObserver, onLoad)
    // will fire again once the slot has real dimensions.
    if (r.width <= 0 || r.height <= 0) return;

    const baseline = baselineRef.current;
    const baseRot = baseline.rotation || 0;
    const baseR90 = isRot90Deg(baseRot);
    const newMs = Math.max(r.width / (baseR90 ? ih : iw), r.height / (baseR90 ? iw : ih));
    const newMaxS = newMs * 3;

    // First-ever init for this image — fit cleanly to the current slot and
    // schedule the baseline to be persisted once the slot is observed
    // stable across two animation frames. Deferring avoids locking in an
    // intermediate dimension as the photo's reference frame.
    //
    // The baseline commit is gated on `!isFullscreen` so an unedited photo
    // that mounts inside the fullscreen overlay (e.g. user navigated to a
    // new page in fullscreen) doesn't lock its fullscreen-relative slot
    // dims into the persisted transform — those dims would later mis-scale
    // the photo when the slot remounts in normal spread view. The visual
    // is applied either way; the user just sees a correctly-fitted photo
    // until they edit it (which commits via touchend / pointerup) or until
    // they exit fullscreen and the next reconcile commits a real
    // spread-relative baseline.
    //
    // The refit callback re-derives scale + offsets from the rect at
    // commit time so the persisted `scale` and `slotW`/`slotH` are always
    // consistent (the previous implementation could persist a `scale`
    // computed from the reconcile-time rect alongside `slotW`/`slotH`
    // read at the later commit time, which mis-classified the photo as
    // "manually framed" on the next reconcile).
    if (baseline.scale === 0) {
      // Apply the cover-fit visual but DO NOT commit a baseline. Reasoning:
      // <img>'s naturalWidth here is the small thumbnail (~400 px) — see
      // generateSmallThumbnail in src/lib/imageResize.ts — but the print
      // PDF resolves the photo by sha256 and gets the full-resolution file
      // (~2400 px). If we persist a baseline now, the saved `scale` is
      // calibrated against 400 px and the PDF's pdf-lib re-applies it to
      // the 2400 px image, rendering it ~6x too zoomed (visible only on
      // pages whose ImageTransformer mounted in-studio — usually the
      // first spread, which is what gets shown when the studio opens).
      // Leaving baseline.scale === 0 means the saved book layout has no
      // transform for this slot, and src/lib/pdf/interiorPdf.ts:90
      // takes the cover-fit fallback branch — exactly what fresh fits
      // should produce. Once the user actually pans / pinch-zooms /
      // rotates, those interactions go through commitToReact and persist
      // a real baseline (with the correct dims at commit time) so user
      // edits still round-trip through save → load → PDF correctly.
      const ix = (r.width - iw * newMs) / 2;
      const iy = (r.height - ih * newMs) / 2;
      applyVisualOnly(newMs, ix, iy);
      return;
    }

    const savedSlotW = baseline.slotW;
    const savedSlotH = baseline.slotH;
    const hasSavedDims =
      typeof savedSlotW === "number" && savedSlotW > 0 &&
      typeof savedSlotH === "number" && savedSlotH > 0;

    // Backfill for older books saved before slot dims were tracked: trust
    // the current slot as the baseline (clamped so we don't drift if the
    // photo was overflowing). Same stability deferral as initial-fit so
    // we don't lock in a transient measurement as the new baseline.
    if (!hasSavedDims) {
      const sw = iw * baseline.scale;
      const sh = ih * baseline.scale;
      const cx = Math.max(r.width - sw, Math.min(0, baseline.x));
      const cy = Math.max(r.height - sh, Math.min(0, baseline.y));
      applyVisualOnly(baseline.scale, cx, cy);
      // Same fullscreen-gated commit pattern as the initial-fit branch:
      // never lock in fullscreen-relative slot dims, and refit against the
      // commit-time rect so the persisted scale + slotW/slotH stay
      // self-consistent even if the slot resized between reconcile and
      // commit (e.g. mid-transition).
      commitBaselineWhenStable((rect) => {
        const sw2 = iw * baseline.scale;
        const sh2 = ih * baseline.scale;
        const cx2 = Math.max(rect.width - sw2, Math.min(0, baseline.x));
        const cy2 = Math.max(rect.height - sh2, Math.min(0, baseline.y));
        applyVisualOnly(baseline.scale, cx2, cy2);
      }, true);
      return;
    }

    // Determine whether the slot has meaningfully changed since the
    // baseline was committed. A small tolerance avoids needless re-commits
    // for sub-pixel layout jitter.
    const wDelta = Math.abs((savedSlotW as number) - r.width) / Math.max(1, r.width);
    const hDelta = Math.abs((savedSlotH as number) - r.height) / Math.max(1, r.height);
    const slotChanged = wDelta > 0.02 || hDelta > 0.02;

    if (!slotChanged) {
      // Same slot as the baseline — apply the user's framing, clamped to
      // the current bounds (handles natural-size load, sub-pixel jitter).
      // Committing here is safe because the slot dims match the saved
      // baseline within tolerance.
      const s = Math.max(newMs, Math.min(newMaxS, baseline.scale));
      const { sw, sh, aabbW, aabbH } = aabbDimsFor(s, baseRot);
      const minX = r.width - (sw + aabbW) / 2;
      const maxX = (aabbW - sw) / 2;
      const minY = r.height - (sh + aabbH) / 2;
      const maxY = (aabbH - sh) / 2;
      const cx = Math.max(minX, Math.min(maxX, baseline.x));
      const cy = Math.max(minY, Math.min(maxY, baseline.y));
      const live = liveRef.current;
      if (s !== live.scale || cx !== live.x || cy !== live.y || (live.rotation || 0) !== baseRot) {
        liveRef.current = { scale: s, x: cx, y: cy, rotation: baseRot };
        if (imgRef.current) {
          imgRef.current.style.transform = makeTransformStr(cx, cy, s, baseRot, sw, sh);
        }
        if (s !== baseline.scale || cx !== baseline.x || cy !== baseline.y) {
          // Values were nudged by the clamp (e.g. min-scale floor on first
          // load). Persist so the saved baseline stays in sync with what
          // the user actually sees.
          commitToReact();
        }
      }
      return;
    }

    // Slot size genuinely differs from the saved baseline — reconcile
    // visually but do NOT commit. Preserving the baseline across slot
    // changes is what stops fullscreen <-> spread round-trips from
    // accumulating drift or permanently shrinking the photo. The next
    // reconcile (e.g. when the user goes back to the original slot, or
    // exits fullscreen) recomputes from the same anchor.
    const prevMs = Math.max((savedSlotW as number) / iw, (savedSlotH as number) / ih);
    const scaleAtFit = prevMs > 0 && Math.abs(baseline.scale - prevMs) / prevMs < 0.01;
    // The user is "at fit" only if the photo also sits at the centered-fit
    // offsets for the previous slot. A pan-only edit (scale unchanged but
    // x/y shifted off-center) must be preserved across the toggle,
    // otherwise we'd silently discard valid user framing.
    const prevFitX = ((savedSlotW as number) - iw * prevMs) / 2;
    const prevFitY = ((savedSlotH as number) - ih * prevMs) / 2;
    const offsetTolerance = Math.max(1, 0.01 * Math.max((savedSlotW as number), (savedSlotH as number)));
    const positionAtCenteredFit =
      Math.abs(baseline.x - prevFitX) <= offsetTolerance &&
      Math.abs(baseline.y - prevFitY) <= offsetTolerance;
    const unedited = scaleAtFit && positionAtCenteredFit;

    if (unedited) {
      // Unedited (was sitting at centered fit in the previous slot) — re-fit
      // cleanly to the new slot.
      const ix = (r.width - iw * newMs) / 2;
      const iy = (r.height - ih * newMs) / 2;
      applyVisualOnly(newMs, ix, iy);
    } else {
      // Manually framed (zoomed and/or panned) — scale and translate so the
      // same visible region of the photo stays inside the frame, then
      // re-clamp into the new slot. We use the ratio of fit scales rather
      // than a single-axis size ratio so the math stays correct even if the
      // slot's aspect ratio shifts (e.g. layout swap, not just a uniform
      // fullscreen toggle); for fixed-page-aspect toggles the two ratios
      // are identical. The Math.max(newMs, ...) floor guarantees the photo
      // never shrinks below the new slot's "cover" minimum, even if the
      // baseline scale was barely above its own fit.
      const scaleRatio = prevMs > 0 ? newMs / prevMs : 1;
      const proposedScale = baseline.scale * scaleRatio;
      const s = Math.max(newMs, Math.min(newMaxS, proposedScale));
      const sw = iw * s;
      const sh = ih * s;
      const cx = Math.max(r.width - sw, Math.min(0, baseline.x * scaleRatio));
      const cy = Math.max(r.height - sh, Math.min(0, baseline.y * scaleRatio));
      applyVisualOnly(s, cx, cy);
    }
  }, [applyVisualOnly, commitToReact, commitBaselineWhenStable, getSlotLayoutDims]);

  useEffect(() => {
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth) {
      reconcileToSlot();
    }
  }, [reconcileToSlot, photo.url]);

  // Re-reconcile whenever the slot itself resizes at runtime (e.g. mobile
  // fullscreen toggle, window resize, layout switch). Mount-time observation
  // is harmlessly a no-op when the image hasn't loaded yet — onLoad will
  // handle the first reconcile in that case.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (!natRef.current) return;
      const im = imgRef.current;
      if (!im || !im.complete || !im.naturalWidth) return;
      reconcileToSlot();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [reconcileToSlot]);

  useEffect(() => {
    if (isActive && imgNat) {
      onRegisterCallbacksRef.current?.({
        onZoomIn: () => {
          if (!containerRef.current) return;
          const r = containerRef.current.getBoundingClientRect();
          const newScale = Math.min(getMinScale() * 3, liveRef.current.scale * 1.15);
          zoomTowardDOM(r.width / 2, r.height / 2, newScale);
          commitToReact();
        },
        onZoomOut: () => {
          if (!containerRef.current) return;
          const r = containerRef.current.getBoundingClientRect();
          const newScale = Math.max(getMinScale(), liveRef.current.scale / 1.15);
          zoomTowardDOM(r.width / 2, r.height / 2, newScale);
          commitToReact();
        },
        onReset: () => {
          const nat = natRef.current;
          if (!containerRef.current || !nat) return;
          const r = containerRef.current.getBoundingClientRect();
          const ms = minScaleFor(0);
          clampAndApplyDOM(ms, (r.width - nat.w * ms) / 2, (r.height - nat.h * ms) / 2, 0);
          commitToReact();
        },
        onRotate: () => {
          const nat = natRef.current;
          if (!containerRef.current || !nat) return;
          const cur = liveRef.current;
          const newRot = (((cur.rotation || 0) + 90) % 360);
          const sw = nat.w * cur.scale;
          const sh = nat.h * cur.scale;
          const ccx = cur.x + sw / 2;
          const ccy = cur.y + sh / 2;
          const ms = minScaleFor(newRot);
          const newScale = Math.max(ms, cur.scale);
          const newSw = nat.w * newScale;
          const newSh = nat.h * newScale;
          clampAndApplyDOM(newScale, ccx - newSw / 2, ccy - newSh / 2, newRot);
          commitToReact();
        },
      });
    }
  }, [isActive, imgNat, getMinScale, minScaleFor, zoomTowardDOM, clampAndApplyDOM, commitToReact]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!isActive || !containerRef.current || !natRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    cancelPendingStableCommit();
    if (wheelTimeoutRef.current) clearTimeout(wheelTimeoutRef.current);
    wheelTimeoutRef.current = setTimeout(() => { commitToReact(); }, 150);
    const r = containerRef.current.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const ms = getMinScale();
    const zoomFactor = 1 - e.deltaY * 0.005;
    const newScale = Math.max(ms, Math.min(ms * 3, liveRef.current.scale * zoomFactor));
    zoomTowardDOM(mx, my, newScale);
  }, [isActive, getMinScale, zoomTowardDOM, commitToReact]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (!isActive) return;
    e.stopPropagation();
    e.preventDefault();
    cancelPendingStableCommit();
    isDraggingRef.current = true;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    initImgPosRef.current = { x: liveRef.current.x, y: liveRef.current.y };
    if (containerRef.current) containerRef.current.setPointerCapture(e.pointerId);
  }, [isActive, cancelPendingStableCommit]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current || !isActive) return;
    clampAndApplyDOM(
      liveRef.current.scale,
      initImgPosRef.current.x + (e.clientX - startPosRef.current.x),
      initImgPosRef.current.y + (e.clientY - startPosRef.current.y)
    );
  }, [isActive, clampAndApplyDOM]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      commitToReact();
    }
    if (containerRef.current) containerRef.current.releasePointerCapture(e.pointerId);
  }, [commitToReact]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (!isActive) return;
    cancelPendingStableCommit();
    if (e.touches.length === 2 && containerRef.current) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const r = containerRef.current.getBoundingClientRect();
      pinchRef.current = {
        dist,
        scale: liveRef.current.scale,
        cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
        cy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
      };
    } else if (e.touches.length === 1) {
      isDraggingRef.current = true;
      startPosRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      initImgPosRef.current = { x: liveRef.current.x, y: liveRef.current.y };
    }
  }, [isActive, cancelPendingStableCommit]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!isActive || !natRef.current) return;
    if (e.touches.length === 2 && pinchRef.current) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const ms = getMinScale();
      const newScale = Math.max(ms, Math.min(ms * 3, pinchRef.current.scale * (dist / pinchRef.current.dist)));
      zoomTowardDOM(pinchRef.current.cx, pinchRef.current.cy, newScale);
    } else if (e.touches.length === 1 && isDraggingRef.current) {
      clampAndApplyDOM(
        liveRef.current.scale,
        initImgPosRef.current.x + (e.touches[0].clientX - startPosRef.current.x),
        initImgPosRef.current.y + (e.touches[0].clientY - startPosRef.current.y)
      );
    }
  }, [isActive, getMinScale, zoomTowardDOM, clampAndApplyDOM]);

  const handleTouchEnd = useCallback(() => {
    isDraggingRef.current = false;
    pinchRef.current = null;
    commitToReact();
  }, [commitToReact]);

  useEffect(() => {
    return () => {
      if (wheelTimeoutRef.current) clearTimeout(wheelTimeoutRef.current);
      if (stableCommitRafRef.current !== null) {
        cancelAnimationFrame(stableCommitRafRef.current);
        stableCommitRafRef.current = null;
      }
    };
  }, []);

  const initialized = imgNat !== null && liveRef.current.scale > 0;

  return (
    <div 
      ref={containerCallbackRef}
      className={cn(
        "w-full h-full touch-none select-none relative",
        isActive ? "cursor-grab z-[65] overflow-visible" : "cursor-pointer overflow-hidden"
      )}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onClick={(e) => { if (isActive) e.stopPropagation(); }}
    >
      <img
        ref={imgRef}
        src={photo.url}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        className="pointer-events-none will-change-transform max-w-none"
        style={initialized ? {
          position: 'absolute',
          top: 0,
          left: 0,
          transformOrigin: '0 0',
          transform: makeTransformStr(
            liveRef.current.x,
            liveRef.current.y,
            liveRef.current.scale,
            liveRef.current.rotation || 0,
            (natRef.current?.w || 0) * liveRef.current.scale,
            (natRef.current?.h || 0) * liveRef.current.scale,
          ),
        } : {
          width: '100%',
          height: '100%',
          objectFit: 'cover' as const,
        }}
        onLoad={reconcileToSlot}
      />
      {isActive && (
        <div 
          className="absolute inset-0 pointer-events-none z-[10] border-[2.5px] border-white/90 rounded-sm"
          style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.65)' }}
        />
      )}
    </div>
  );
}

/**
 * Visual SVG diagram for layout options
 * Clean, minimal, using brand-aware colors (light fill + border)
 */
function LayoutDiagram({ layout, isLandscape, isSelected }: { layout: string, isLandscape: boolean, isSelected: boolean }) {
  const strokeColor = isSelected ? "rgba(255,255,255,0.7)" : "rgba(62,47,47,0.3)";
  const fillColor = isSelected ? "rgba(255,255,255,0.25)" : "rgba(62,47,47,0.1)";
  const bgFill = isSelected ? "transparent" : "rgba(62,47,47,0.02)";
  
  // Outer dimensions of the "page" in the SVG
  const width = isLandscape ? 40 : 32;
  const height = 32;
  const viewBox = `0 0 ${width} ${height}`;

  return (
    <svg width={isLandscape ? 44 : 36} height={36} viewBox={viewBox} className="overflow-visible">
      {/* Background Page */}
      <rect x="0" y="0" width={width} height={height} fill={bgFill} stroke={strokeColor} strokeWidth="0.5" />
      
      {layout === "One Photo" && (
        <rect x={width*0.2} y={height*0.2} width={width*0.6} height={height*0.6} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
      )}
      
      {layout === "Full Page" && (
        <rect x="0" y="0" width={width} height={height} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
      )}
      
      {layout === "Side by Side" && (
        <>
          <rect x="0" y="0" width={width*0.5 - 0.5} height={height} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
          <rect x={width*0.5 + 0.5} y="0" width={width*0.5 - 0.5} height={height} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
        </>
      )}
      
      {layout === "Stacked" && (
        <>
          <rect x="0" y="0" width={width} height={height*0.5 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
          <rect x="0" y={height*0.5 + 0.5} width={width} height={height*0.5 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
        </>
      )}
      
      {layout === "Big + Small" && (
        <>
          <rect x="0" y="0" width={width} height={height*0.65 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
          <rect x="0" y={height*0.65 + 0.5} width={width} height={height*0.35 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
        </>
      )}
      
      {layout === "One Big, Two Small" && (
        <>
          <rect x="0" y="0" width={width*0.6 - 0.5} height={height} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
          <rect x={width*0.6 + 0.5} y="0" width={width*0.4 - 0.5} height={height*0.5 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
          <rect x={width*0.6 + 0.5} y={height*0.5 + 0.5} width={width*0.4 - 0.5} height={height*0.5 - 0.5} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
        </>
      )}

      {layout === "6 Photo Grid" && (() => {
        const cols = isLandscape ? 3 : 2;
        const rows = isLandscape ? 2 : 3;
        const gap = 0.5;
        const cellW = (width - gap * (cols - 1)) / cols;
        const cellH = (height - gap * (rows - 1)) / rows;
        const rects = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            rects.push(
              <rect key={`${r}-${c}`} x={c * (cellW + gap)} y={r * (cellH + gap)} width={cellW} height={cellH} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
            );
          }
        }
        return <>{rects}</>;
      })()}

      {layout === "9 Photo Grid" && (() => {
        const cols = 3;
        const rows = 3;
        const gap = 0.5;
        const cellW = (width - gap * (cols - 1)) / cols;
        const cellH = (height - gap * (rows - 1)) / rows;
        const rects = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            rects.push(
              <rect key={`${r}-${c}`} x={c * (cellW + gap)} y={r * (cellH + gap)} width={cellW} height={cellH} fill={fillColor} stroke={strokeColor} strokeWidth="0.5" />
            );
          }
        }
        return <>{rects}</>;
      })()}
    </svg>
  );
}
