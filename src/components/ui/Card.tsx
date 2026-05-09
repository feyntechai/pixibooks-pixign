import { HTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          "bg-white border border-border rounded-brand p-6 lg:p-8 hover:shadow-card hover:-translate-y-0.5 transition-all duration-200",
          className
        )}
        {...props}
      />
    );
  }
);

Card.displayName = "Card";
