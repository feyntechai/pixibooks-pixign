import { HTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

export const Container = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "max-w-[var(--container-max)] mx-auto px-[var(--container-px)]",
          className
        )}
        {...props}
      />
    );
  }
);

Container.displayName = "Container";
