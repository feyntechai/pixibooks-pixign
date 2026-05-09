"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { motion } from "framer-motion";
import { Upload, ChevronDown, Sparkles, FlaskConical, X } from "lucide-react";
import { useStudio } from "@/context/StudioContext";
import { useRouter } from "next/navigation";
import { Photo } from "@/lib/AutoFlowEngine";
import { cn } from "@/lib/utils";
import {
  isAcceptableImageFile,
  mapWithConcurrency,
  photoFromResizedImage,
  resizeImageFileWithMeta,
  urlToResizedImage,
  generateSmallThumbnail,
  type ResizedImage,
} from "@/lib/imageResize";
import { MobileToast } from "@/components/studio/MobileToast";
import { clientLog } from "@/lib/clientLog";

// On phones, decoding many 4-6K-pixel JPEGs into <canvas> at the same time
// is the dominant remaining intake-OOM source. Cap concurrent decode jobs.
const RESIZE_CONCURRENCY = 2;

const CATEGORIES = [
  "Wedding",
  "Travel",
  "Pregnancy",
  "Family",
  "Baby's First Year",
  "Birthday",
  "Anniversary",
  "Everyday Magic",
];

// Canonical builder lives in `@/lib/imageResize` so this onboarding flow
// and the in-studio `intakeRawFiles` helper can't drift on how
// orientation/dimensions/ids are derived. The shared helper returns a
// structurally-compatible shape; cast locally to the concrete `Photo`.
const photoFromResized = (r: ResizedImage, url: string): Photo =>
  photoFromResizedImage(r, url) as Photo;

export function OnboardingFlow() {
  const router = useRouter();
  const {
    setCategory,
    addPhotos,
    setOnboardingComplete,
    uploadProgress,
    currentBookSaveStatus,
  } = useStudio();

  const [selectedCat, setSelectedCat] = useState("Wedding");
  // Resized files plus their output dimensions, so we never re-decode just
  // to read width/height in the generate step.
  const [resizedImages, setResizedImages] = useState<ResizedImage[]>([]);
  const [testUrls, setTestUrls] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isLoadingTest, setIsLoadingTest] = useState(false);
  // Live progress during the resize/HEIC-decode pass. Without this the
  // modal sits silent for many seconds when a user drops a large HEIC
  // batch — they get no signal that the app is working until the final
  // toast / counter appears, which feels broken.
  const [processing, setProcessing] = useState<{ done: number; total: number } | null>(null);
  // Set true after Generate is clicked. Holds the user on a "Designing
  // your book…" screen until every photo is uploaded to the server AND
  // the first book save lands. Without this gate, mobile Safari mounts
  // the studio (60+ thumbnail <img> elements, layout engine, etc.) while
  // the upload pipeline is still running, hits its memory ceiling, and
  // the OS kills the tab — the user is silently reloaded back to this
  // modal with no progress saved.
  const [isPreparing, setIsPreparing] = useState(false);
  // True once an unrecoverable failure happens during prep (e.g. uploads
  // stuck after retries, or save errored). Surfaces a "Try again" button
  // instead of a hung progress bar.
  const [prepareError, setPrepareError] = useState<string | null>(null);
  // Surfaces resize/load/generate failures so users see something more
  // useful than a stuck spinner — mirrors the checkout-step toast UX.
  const [errorToast, setErrorToast] = useState<string | null>(null);
  // Accumulate failed/ok counts across rapid successive drops so the toast
  // shows the running total instead of just the most recent batch's count.
  // Reset whenever the user dismisses the toast.
  const failedAccumRef = useRef(0);
  const okAccumRef = useRef(0);
  const accumulateFailures = useCallback((failed: number, ok: number) => {
    if (failed <= 0) return;
    failedAccumRef.current += failed;
    okAccumRef.current += ok;
    const f = failedAccumRef.current;
    const o = okAccumRef.current;
    setErrorToast(
      `Couldn't read ${f} photo${f === 1 ? "" : "s"}. The other${
        o === 1 ? " one is" : "s are"
      } ready.`,
    );
  }, []);
  const dismissErrorToast = useCallback(() => {
    failedAccumRef.current = 0;
    okAccumRef.current = 0;
    setErrorToast(null);
  }, []);

  // While we're holding the user on the prep screen, watch for
  //   1) every photo finished uploading (no pending/uploading, no failed), and
  //   2) the first book save landed in the DB (status === "saved").
  // When both are true, flip onboardingComplete and the studio mounts.
  //
  // Failures during prep are deliberately NOT treated as immediate errors —
  // the upload queue auto-retries network failures on tab foreground/online
  // events (its `kick()` path), and on iOS Safari the most common cause of
  // mid-prep failure is autolock backgrounding the tab. Erroring eagerly
  // there means a phone that locked for 2 seconds shows "Hit a snag" even
  // though the queue would recover the moment the tab is foreground again.
  //
  // We only error out on:
  //   - `currentBookSaveStatus === "error"` — the save itself rejected, the
  //     queue can't recover this, the user has to retry.
  //   - A long stall (`STALL_MS` of no forward progress) — covers the case
  //     where the user is genuinely offline and nothing will recover. We
  //     surface a retry-via-reload before they sit forever.
  //
  // Until either of those, we keep showing progress; partial failures are
  // reflected in the failed counter the queue tracks but don't gate the UI.
  useEffect(() => {
    if (!isPreparing) return;

    if (currentBookSaveStatus === "error") {
      clientLog("onboard.preparing.error", "save status === 'error'");
      setPrepareError("Couldn't save your book. Try again — your photos are safe on the server.");
      return;
    }

    const uploadsDone =
      !!uploadProgress &&
      uploadProgress.total > 0 &&
      uploadProgress.done >= uploadProgress.total &&
      uploadProgress.uploading === 0 &&
      uploadProgress.pending === 0 &&
      uploadProgress.failed === 0;
    if (uploadsDone && currentBookSaveStatus === "saved") {
      clientLog("onboard.preparing.unlock", "uploads done + save landed → studio mounting", {
        extra: { uploadProgress },
      });
      setIsPreparing(false);
      setOnboardingComplete(true);
    }
  }, [isPreparing, uploadProgress, currentBookSaveStatus, setOnboardingComplete]);

  // Stall detection: if `uploadProgress.done` hasn't advanced for a while,
  // assume the user is offline / the queue is genuinely stuck and surface a
  // retry option. Reset the timer every time we see real progress.
  const STALL_MS = 45_000;
  const lastProgressRef = useRef<{ done: number; failed: number; at: number }>({
    done: 0,
    failed: 0,
    at: 0,
  });
  useEffect(() => {
    if (!isPreparing) return;
    if (!uploadProgress) return;
    const last = lastProgressRef.current;
    const now = Date.now();
    if (
      uploadProgress.done !== last.done ||
      uploadProgress.failed !== last.failed ||
      last.at === 0
    ) {
      lastProgressRef.current = {
        done: uploadProgress.done,
        failed: uploadProgress.failed,
        at: now,
      };
      return;
    }
    // No movement since last tick. Schedule a stall check.
    const timeout = setTimeout(() => {
      // Re-check once the timer fires; if uploads have since moved on, no-op.
      const cur = lastProgressRef.current;
      if (
        uploadProgress.done === cur.done &&
        uploadProgress.failed === cur.failed &&
        Date.now() - cur.at >= STALL_MS
      ) {
        const stuck = uploadProgress.total - uploadProgress.done;
        setPrepareError(
          `${stuck} photo${stuck === 1 ? "" : "s"} stuck — check your connection and try again.`,
        );
      }
    }, STALL_MS);
    return () => clearTimeout(timeout);
  }, [isPreparing, uploadProgress]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totalCount = resizedImages.length + testUrls.length;

  // ── Load test images from the /api/dev-images endpoint ─────────────────────
  const handleLoadTestImages = async () => {
    setIsLoadingTest(true);
    try {
      const res = await fetch("/api/dev-images");
      const { files: names } = await res.json();
      const urls: string[] = (names as string[]).map(
        n => `/api/dev-images/${encodeURIComponent(n)}`
      );
      // Use the test set as-is (no duplication). On phones, doubling the
      // photo count to 56 was the difference between a generate run finishing
      // and the tab being killed by the OS for using too much memory.
      setTestUrls(urls);
      setResizedImages([]); // clear any manual selection
    } catch (e) {
      console.error("Failed to load test images", e);
      setErrorToast("Couldn't load the test images. Please try again.");
    } finally {
      setIsLoadingTest(false);
    }
  };

  // ── Drag-and-drop ───────────────────────────────────────────────────────────
  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setIsDragging(false), []);

  // Single intake path used by both drop and file-picker so progress
  // reporting and error handling can't drift between the two.
  const ingestFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setTestUrls([]);
    let done = 0;
    setProcessing({ done: 0, total: files.length });
    const startedAt = Date.now();
    const heicCount = files.filter(f => /\.(heic|heif)$/i.test(f.name) || /heic|heif/i.test(f.type)).length;
    clientLog("onboard.intake.start", `dropped ${files.length} files (${heicCount} heic)`, {
      extra: {
        count: files.length,
        heic: heicCount,
        types: Array.from(new Set(files.map(f => f.type || "?"))),
        sizes: files.slice(0, 5).map(f => f.size),
      },
    });
    try {
      const resized = await mapWithConcurrency(
        files,
        RESIZE_CONCURRENCY,
        async (f) => {
          const fStart = Date.now();
          const isHeic = /\.(heic|heif)$/i.test(f.name) || /heic|heif/i.test(f.type);
          clientLog(isHeic ? "heic.client.start" : "resize.client.start", f.name, { ref: f.name.slice(0, 40), extra: { size: f.size, type: f.type } });
          const r = await resizeImageFileWithMeta(f);
          done++;
          setProcessing({ done, total: files.length });
          if (r) {
            clientLog(isHeic ? "heic.client.ok" : "resize.client.ok", f.name, { ref: f.name.slice(0, 40), extra: { elapsedMs: Date.now() - fStart, outSize: r.file.size, w: r.width, h: r.height } });
          } else {
            clientLog(isHeic ? "heic.client.fail" : "resize.client.fail", f.name, { ref: f.name.slice(0, 40), extra: { elapsedMs: Date.now() - fStart } });
          }
          return r;
        },
      );
      const ok = resized.filter((r): r is ResizedImage => !!r);
      const dropCount = resized.length - ok.length;
      setResizedImages(prev => [...prev, ...ok]);
      accumulateFailures(dropCount, ok.length);
      clientLog("onboard.intake.done", `${ok.length} ok / ${dropCount} failed`, {
        extra: { elapsedMs: Date.now() - startedAt, ok: ok.length, failed: dropCount },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[OnboardingFlow] resize failed", err);
      clientLog("onboard.intake.fail", msg, { extra: { elapsedMs: Date.now() - startedAt } });
      setErrorToast("Couldn't process some of those photos. Please try again.");
    } finally {
      setProcessing(null);
    }
  }, [accumulateFailures]);

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    // Accept normal image MIMEs *and* `.heic`/`.heif` files whose MIME the
    // browser left blank — Safari and some Android browsers return an empty
    // `type` for HEIC files chosen out of the camera roll, and filtering
    // purely on `image/*` would silently drop them.
    const dropped = Array.from(e.dataTransfer.files).filter(isAcceptableImageFile);
    await ingestFiles(dropped);
  }, [ingestFiles]);

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const picked = Array.from(e.target.files).filter(isAcceptableImageFile);
    e.target.value = "";
    await ingestFiles(picked);
  };

  // ── Generate ────────────────────────────────────────────────────────────────
  const handleGenerate = async () => {
    if (totalCount === 0) return;
    setIsGenerating(true);
    setCategory(selectedCat);

    try {
      let photos: Photo[];
      let outFiles: File[];
      // Track the small thumb File per photo (null when generation failed)
      // so we can forward it to the upload pipeline. Falling back to
      // `r.file` for the blob URL is fine, but uploading r.file as the
      // "thumb" would defeat the point — keep the thumb upload genuine.
      let thumbsForUpload: (File | null)[];

      if (testUrls.length > 0) {
        // Fetch + resize test images with bounded concurrency so the dev test
        // path exercises the same memory profile a real phone would see at 24+
        // photos. Each item resolves to a `ResizedImage` so we get dimensions
        // back without a second decode pass.
        let done = 0;
        setProcessing({ done: 0, total: testUrls.length });
        const resized = await mapWithConcurrency(
          testUrls,
          RESIZE_CONCURRENCY,
          async (u) => {
            const name = decodeURIComponent(u.split("/").pop() || "test.jpg");
            const r = await urlToResizedImage(u, name);
            done++;
            setProcessing({ done, total: testUrls.length });
            return r;
          },
        );
        setProcessing(null);
        const items = resized.filter((r): r is ResizedImage => !!r);
        outFiles = items.map(r => r.file);
        // Generate small thumbnails for display so the studio doesn't decode
        // the 2400 px JPEGs into 23 MB RGBA bitmaps. See generateSmallThumbnail.
        const thumbResults = await mapWithConcurrency(items, RESIZE_CONCURRENCY, async (r) => {
          return await generateSmallThumbnail(r.file);
        });
        thumbsForUpload = thumbResults;
        photos = items.map((r, i) =>
          photoFromResized(r, URL.createObjectURL(thumbResults[i] ?? r.file)),
        );
      } else {
        outFiles = resizedImages.map(r => r.file);
        const thumbResults = await mapWithConcurrency(resizedImages, RESIZE_CONCURRENCY, async (r) => {
          return await generateSmallThumbnail(r.file);
        });
        thumbsForUpload = thumbResults;
        photos = resizedImages.map((r, i) =>
          photoFromResized(r, URL.createObjectURL(thumbResults[i] ?? r.file)),
        );
      }
      clientLog("onboard.generate.click", `${photos.length} photos, category=${selectedCat}`, { extra: { count: photos.length, category: selectedCat } });
      addPhotos(photos, outFiles, undefined, thumbsForUpload);
      // Flip into the "preparing" state so we render the gated loading
      // screen below. The effect above watches uploadProgress + save
      // status and unlocks the studio once everything is durably saved
      // server-side. Note: the studio is NOT mounted yet, so we don't
      // pay for 60 thumbnails / spread renders during the upload phase.
      setIsPreparing(true);
      clientLog("onboard.preparing.start", `gating studio on ${photos.length} uploads + first save`);
    } catch (err) {
      console.error("[OnboardingFlow] handleGenerate failed", err);
      const raw = err instanceof Error ? err.message : "";
      // Same friendly hint as the checkout step — these are the strings
      // browsers swap in when a tab is killed for using too much memory.
      const isMemoryFailure = /load failed|network|aborted|out of memory|allocation/i.test(raw);
      setErrorToast(
        isMemoryFailure
          ? "We ran out of memory preparing your book. Please try again with fewer photos at a time."
          : "Something went wrong creating your book. Please try again.",
      );
      setIsGenerating(false);
      setProcessing(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-brown/30 backdrop-blur-sm p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25, ease: "easeOut" }}
        className="bg-cream rounded-brand shadow-book w-full max-w-[480px] p-8 flex flex-col gap-6 relative"
      >
        {/* Close Button */}
        <button 
          onClick={() => router.push("/")}
          className="absolute top-4 right-4 p-2 text-brown/40 hover:text-brown hover:bg-brown/5 rounded-full transition-all duration-200"
          aria-label="Close"
        >
          <X size={20} />
        </button>

        {isPreparing ? (
          (() => {
            const total = uploadProgress?.total ?? totalCount;
            const done = uploadProgress?.done ?? 0;
            const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
            const allUploaded =
              !!uploadProgress &&
              uploadProgress.total > 0 &&
              uploadProgress.done >= uploadProgress.total &&
              uploadProgress.uploading === 0 &&
              uploadProgress.pending === 0;
            const phase = prepareError
              ? "error"
              : !allUploaded
              ? "uploading"
              : currentBookSaveStatus === "saved"
              ? "done"
              : "saving";
            return (
              <div className="flex flex-col items-center gap-5 py-4">
                <div className="w-14 h-14 rounded-full bg-brown/10 text-brown flex items-center justify-center">
                  {phase === "error" ? (
                    <X size={26} className="text-red-500" />
                  ) : (
                    <div className="w-6 h-6 border-[3px] border-brown/20 border-t-brown rounded-full animate-spin" />
                  )}
                </div>
                <div className="text-center">
                  <h2 className="font-serif text-[24px] text-brown leading-tight mb-1">
                    {phase === "error"
                      ? "Hit a snag"
                      : phase === "saving"
                      ? "Finalizing your book…"
                      : phase === "done"
                      ? "Almost there…"
                      : "Designing your book…"}
                  </h2>
                  <p className="font-sans text-sm text-body-color">
                    {phase === "error"
                      ? prepareError
                      : phase === "uploading"
                      ? `Saving ${done} of ${total} photo${total === 1 ? "" : "s"}.`
                      : "Just a moment — keeping your work safe before we open the studio."}
                  </p>
                </div>
                <div className="w-full h-1.5 bg-brown/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brown transition-all duration-300"
                    style={{ width: phase === "uploading" ? `${pct}%` : "100%" }}
                  />
                </div>
                <p className="text-[11px] text-body-color/60 font-sans italic text-center px-2">
                  {phase === "error"
                    ? "Whatever finished uploading is already safe on our servers — try again after reloading."
                    : "Please keep this tab in the foreground. If your phone locks the screen we may need to retry."}
                </p>
                {phase === "error" && (
                  <button
                    onClick={() => { if (typeof window !== "undefined") window.location.reload(); }}
                    className="w-full py-3 rounded-brand font-sans font-medium text-sm tracking-widest uppercase bg-brown text-cream hover:bg-brown/90 shadow-sm"
                  >
                    Reload
                  </button>
                )}
              </div>
            );
          })()
        ) : (<>
        {/* Header */}
        <div>
          <h2 className="font-serif text-[26px] text-brown leading-tight mb-1">
            Create your PixiBook
          </h2>
          <p className="font-sans text-sm text-body-color">
            Pick an occasion and upload your photos — we&apos;ll handle the rest.
          </p>
        </div>

        {/* Occasion dropdown */}
        <div className="flex flex-col gap-2">
          <label className="font-sans text-[11px] uppercase tracking-widest font-bold text-body-color/70">
            Occasion
          </label>
          <div className="relative">
            <select
              value={selectedCat}
              onChange={e => setSelectedCat(e.target.value)}
              className="w-full appearance-none border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none transition-colors cursor-pointer pr-10"
            >
              {CATEGORIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-body-color pointer-events-none" />
          </div>
        </div>

        {/* Upload area */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="font-sans text-[11px] uppercase tracking-widest font-bold text-body-color/70">
              Photos{totalCount > 0 && ` · ${totalCount} ready`}
            </label>

            {/* DEV ONLY: Load test images button */}
            <button
              type="button"
              onClick={handleLoadTestImages}
              disabled={isLoadingTest}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-dashed border-brown/30 text-[11px] font-sans text-brown/60 hover:border-brown/60 hover:text-brown transition-colors"
            >
              <FlaskConical size={11} />
              {isLoadingTest ? "Loading…" : testUrls.length > 0 ? `${testUrls.length} test imgs loaded` : "Load test images"}
            </button>
          </div>

          <div
            onClick={() => { if (!processing) fileInputRef.current?.click(); }}
            onDragOver={processing ? undefined : onDragOver}
            onDragLeave={processing ? undefined : onDragLeave}
            onDrop={processing ? (e) => e.preventDefault() : onDrop}
            aria-busy={!!processing}
            className={cn(
              "border-2 border-dashed rounded-brand h-[130px] flex flex-col items-center justify-center gap-2 transition-all duration-200 select-none",
              processing
                ? "border-brown/40 bg-brown/[0.03] cursor-wait"
                : isDragging
                ? "border-brown bg-brown/5 scale-[1.01] cursor-pointer"
                : totalCount > 0
                ? "border-brown/40 bg-white cursor-pointer"
                : "border-border bg-white hover:border-brown/40 hover:bg-brown/[0.02] cursor-pointer"
            )}
          >
            {processing ? (
              <>
                <div className="w-10 h-10 rounded-full bg-brown/10 text-brown flex items-center justify-center">
                  <div className="w-4 h-4 border-2 border-brown/30 border-t-brown rounded-full animate-spin" />
                </div>
                <p className="font-sans text-sm font-medium text-brown">
                  Preparing {processing.done} of {processing.total} photo{processing.total === 1 ? "" : "s"}…
                </p>
                <div className="w-2/3 h-1 bg-brown/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brown transition-all duration-200"
                    style={{
                      width: `${Math.min(100, Math.round((processing.done / Math.max(1, processing.total)) * 100))}%`,
                    }}
                  />
                </div>
              </>
            ) : (
              <>
                <div className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center transition-colors",
                  totalCount > 0 ? "bg-brown/10 text-brown" : "bg-cream text-brown/50"
                )}>
                  <Upload size={18} />
                </div>
                {totalCount > 0 ? (
                  <p className="font-sans text-sm font-medium text-brown text-center">
                    {totalCount} photo{totalCount !== 1 ? "s" : ""} ready
                    <span className="text-body-color font-normal ml-1">· click to change</span>
                  </p>
                ) : (
                  <>
                    <p className="font-sans text-sm font-medium text-brown">Drop photos here</p>
                    <p className="font-sans text-xs text-body-color">or click to browse</p>
                  </>
                )}
              </>
            )}
          </div>
          <div className="flex justify-between items-center px-1">
             <p className="text-[10px] text-body-color/60 font-sans italic">Minimum 24 photos required</p>
             {totalCount > 0 && totalCount < 24 && (
               <p className="text-[10px] text-red-400 font-bold font-sans animate-pulse">Need {24 - totalCount} more</p>
             )}
          </div>
          <input ref={fileInputRef} type="file" multiple accept="image/*,image/heic,image/heif,.heic,.heif" className="hidden" onChange={onFileChange} />
        </div>

        {/* Generate button */}
        <button
          onClick={handleGenerate}
          disabled={totalCount < 24 || isGenerating || !!processing}
          className={cn(
            "w-full py-3.5 rounded-brand font-sans font-medium text-sm tracking-widest uppercase transition-all duration-200 flex items-center justify-center gap-2",
            totalCount >= 24 && !isGenerating && !processing
              ? "bg-brown text-cream hover:bg-brown/90 shadow-sm"
              : "bg-brown/20 text-brown/40 cursor-not-allowed"
          )}
        >
          {isGenerating ? (
            <>
              <div className="w-4 h-4 border-2 border-cream/30 border-t-cream rounded-full animate-spin" />
              Designing your book…
            </>
          ) : (
            <>
              <Sparkles size={15} />
              Generate My PixiBook
            </>
          )}
        </button>
        </>)}
      </motion.div>
      <MobileToast message={errorToast} onDismiss={dismissErrorToast} />
    </div>
  );
}
