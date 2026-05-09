"use client";

import { useState, useEffect } from "react";
import { signIn } from "@/lib/auth-client";
import { X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "./Button";
import { cn } from "@/lib/utils";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: "login" | "signup";
  onSuccess?: () => void;
}

export function AuthModal({ isOpen, onClose, defaultTab = "login", onSuccess }: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "signup">(defaultTab);

  useEffect(() => {
    if (isOpen) setTab(defaultTab);
  }, [isOpen, defaultTab]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const resetForm = () => {
    setEmail("");
    setPassword("");
    setName("");
    setPhone("");
    setError("");
    setLoading(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const switchTab = (newTab: "login" | "signup") => {
    setTab(newTab);
    setError("");
  };

  const handleCredentialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (tab === "signup") {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, name, phone }),
        });

        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Failed to create account");
          setLoading(false);
          return;
        }

        const signInRes = await signIn("credentials", { email, password, redirect: false });
        if (!signInRes?.ok) {
          setError(signInRes?.error || "Account created but login failed. Please try logging in.");
          setLoading(false);
          return;
        }
      } else {
        const res = await signIn("credentials", { email, password, redirect: false });
        if (!res?.ok) {
          setError(res?.error || "Invalid email or password");
          setLoading(false);
          return;
        }
      }

      resetForm();
      onSuccess?.();
      onClose();
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-brown/40 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
        >
          <motion.div
            className="bg-cream max-w-[440px] w-full rounded-brand p-6 md:p-8 shadow-book relative"
            initial={{ y: 20, scale: 0.95 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 20, scale: 0.95 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="absolute top-4 right-4 text-body-color hover:text-brown transition-colors"
              onClick={handleClose}
              type="button"
            >
              <X size={20} />
            </button>

            <div className="text-center mb-6">
              <h2 className="font-serif text-[24px] text-brown">
                {tab === "login" ? "Welcome Back" : "Create Account"}
              </h2>
              <p className="font-sans text-sm text-body-color mt-1">
                {tab === "login"
                  ? "Sign in to your PixiBooks account"
                  : "Join PixiBooks to save your creations"}
              </p>
            </div>

            <div className="flex mb-6 border border-border rounded-brand overflow-hidden">
              <button
                type="button"
                className={cn(
                  "flex-1 py-2.5 text-sm font-sans font-medium transition-colors",
                  tab === "login"
                    ? "bg-brown text-cream"
                    : "bg-white text-body-color hover:bg-cream"
                )}
                onClick={() => switchTab("login")}
              >
                Log In
              </button>
              <button
                type="button"
                className={cn(
                  "flex-1 py-2.5 text-sm font-sans font-medium transition-colors",
                  tab === "signup"
                    ? "bg-brown text-cream"
                    : "bg-white text-body-color hover:bg-cream"
                )}
                onClick={() => switchTab("signup")}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleCredentialSubmit} className="flex flex-col gap-3">
              {tab === "signup" && (
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown placeholder:text-body-color/40 focus:border-brown focus:outline-none transition-colors"
                />
              )}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email Address"
                required
                className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown placeholder:text-body-color/40 focus:border-brown focus:outline-none transition-colors"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                required
                minLength={6}
                className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown placeholder:text-body-color/40 focus:border-brown focus:outline-none transition-colors"
              />
              {tab === "signup" && (
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone Number (for order updates)"
                  className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown placeholder:text-body-color/40 focus:border-brown focus:outline-none transition-colors"
                />
              )}

              {error && (
                <p className="text-sm text-red-600 font-sans text-center bg-red-50 rounded-brand px-3 py-2">
                  {error}
                </p>
              )}

              <Button
                type="submit"
                disabled={loading}
                className="w-full py-3 mt-1 text-[13px]"
              >
                {loading
                  ? "Please wait..."
                  : tab === "login"
                  ? "LOG IN"
                  : "CREATE ACCOUNT"}
              </Button>
            </form>

            <p className="text-center text-[12px] text-body-color/60 font-sans mt-4">
              {tab === "login" ? (
                <>
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchTab("signup")}
                    className="text-brown font-medium hover:underline"
                  >
                    Sign up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button
                    type="button"
                    onClick={() => switchTab("login")}
                    className="text-brown font-medium hover:underline"
                  >
                    Log in
                  </button>
                </>
              )}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
