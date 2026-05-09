import { HTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

export const Section = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    return (
      <section
        ref={ref}
        className={cn(
          "py-[var(--section-py)]",
          className
        )}
        {...props}
      />
    );
  }
);

Section.displayName = "Section";
