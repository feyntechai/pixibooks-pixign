"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type MobileToastTone = "error" | "warning";

export interface MobileToastProps {
  message: string | null;
  onDismiss: () => void;
  tone?: MobileToastTone;
  autoDismissMs?: number;
}

export function MobileToast({
  message,
  onDismiss,
  tone = "error",
  autoDismissMs = 6000,
}: MobileToastProps) {
  useEffect(() => {
    if (!message || !autoDismissMs) return;
    const t = setTimeout(onDismiss, autoDismissMs);
    return () => clearTimeout(t);
  }, [message, autoDismissMs, onDismiss]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed left-1/2 -translate-x-1/2 z-[10000]",
        "bottom-4 sm:bottom-6",
        "max-w-[min(92vw,420px)] w-max",
        "flex items-start gap-3 px-4 py-3 rounded-xl shadow-lg",
        "font-sans text-sm text-white",
        tone === "error" ? "bg-red-700/95" : "bg-amber-700/95",
      )}
    >
      <span className="flex-1 leading-snug">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="shrink-0 -mr-1 -mt-1 p-1 rounded hover:bg-white/10 transition-colors"
      >
        <X size={16} />
      </button>
    </div>
  );
}
