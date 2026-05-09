import { HTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

interface EyebrowProps extends HTMLAttributes<HTMLSpanElement> {
  onDark?: boolean;
}

export const Eyebrow = forwardRef<HTMLSpanElement, EyebrowProps>(
  ({ className, onDark = false, ...props }, ref) => {
    return (
      <span
        ref={ref}
        className={cn(
          "font-sans font-medium text-[11px] tracking-[0.15em] uppercase block",
          onDark ? "text-cream/60" : "text-body-color",
          className
        )}
        {...props}
      />
    );
  }
);

Eyebrow.displayName = "Eyebrow";
