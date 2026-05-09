import { ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "ghost";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          "font-sans font-semibold text-label tracking-wide uppercase px-8 py-3 rounded-brand flex items-center justify-center transition-all duration-200",
          "active:scale-[0.98]",
          variant === "primary" && "bg-brown text-cream hover:bg-brown/90 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-brown",
          variant === "ghost" && "bg-transparent text-brown border border-brown hover:bg-brown/5 disabled:opacity-40 disabled:cursor-not-allowed",
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
