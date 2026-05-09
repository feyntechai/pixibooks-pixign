"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { Container } from "../ui/Container";
import { Eyebrow } from "../ui/Eyebrow";
import { Button } from "../ui/Button";
import { AuthModal } from "../ui/AuthModal";
import { useSession } from "@/lib/auth-client";
import Link from "next/link";

export function Hero() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [authOpen, setAuthOpen] = useState(false);

  const handleCreateClick = (e: React.MouseEvent) => {
    if (status === "loading") {
      e.preventDefault();
      return;
    }
    if (!session?.user) {
      e.preventDefault();
      setAuthOpen(true);
    }
  };

  return (
    <section className="min-h-screen bg-cream pt-[56px] md:pt-[64px] flex items-center relative overflow-hidden">
      <Container className="w-full z-10 py-12 md:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-[55%_45%] gap-12 lg:gap-16 items-center">
          {/* Left Col */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col z-20 text-center lg:text-left items-center lg:items-start"
          >
            <Eyebrow className="mb-6 text-body-color tracking-widest">
              BY PIXIGN — AHMEDABAD, INDIA
            </Eyebrow>
            <h1 className="font-serif text-display font-bold leading-tight text-brown mb-6">
              Hold your memories in your <em className="italic text-blush font-serif">hands,</em> not just your phone.
            </h1>
            <p className="font-sans text-body text-body-color leading-normal max-w-[480px] mb-10">
              Every photo tells a story. PixiBooks gathers your most precious
              moments and transforms them into a beautifully printed keepsake.
              Designed by AI, delivered to your door in days.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 w-full sm:w-auto">
              <Link href="/create" className="w-full sm:w-auto" onClick={handleCreateClick}>
                <Button variant="primary" className="w-full">CREATE YOUR PIXIBOOK</Button>
              </Link>
              <Link href="#how-it-works" className="w-full sm:w-auto">
                <Button variant="ghost" className="w-full">SEE HOW IT WORKS</Button>
              </Link>
            </div>
          </motion.div>

          {/* Right Col */}
          <div className="relative w-full flex justify-center lg:justify-end items-center z-10 mt-8 lg:mt-0 px-4 sm:px-0">
            {/* Radial BG */}
            <div className="absolute inset-[-40px] sm:inset-[-80px] lg:inset-[-150px] bg-[radial-gradient(ellipse_at_center,_#F0E8DC_0%,_transparent_70%)] rounded-full -z-10" />

            {/* Book Mockup Container */}
            <div className="w-full max-w-[240px] sm:max-w-[320px] lg:max-w-[420px] mx-auto lg:mr-16 [perspective:1000px]">
              <motion.div
                className="w-full aspect-[3/4] bg-brown shadow-[0_20px_50px_rgba(62,47,47,0.25)] relative flex flex-col items-center justify-center rounded-[2px] cursor-pointer origin-center"
                animate={{ 
                  y: [0, -12, 0],
                  rotateY: -12,
                  rotateX: 4
                }}
                transition={{ 
                  y: { duration: 3, ease: "easeInOut", repeat: Infinity },
                  rotateY: { duration: 0 },
                  rotateX: { duration: 0 }
                }}
                style={{ 
                  transformStyle: 'preserve-3d',
                  maxWidth: "100%" 
                }}
              >
                {/* Book Spine/Thickness */}
                <div className="absolute right-0 top-0 bottom-0 w-[12px] h-full bg-black/20 origin-left [transform:rotateY(90deg)_translateX(100%)]" />

                <div className="absolute inset-0 bg-gradient-to-tr from-black/20 to-transparent pointer-events-none" />
                
                {/* Inner Border Frame */}
                <div className="absolute inset-3 sm:inset-5 lg:inset-7 border border-cream/20 pointer-events-none z-10" />

                <span className="font-serif italic text-cream px-6 sm:px-8 text-center text-base sm:text-lg lg:text-xl relative z-10 select-none">
                  Our First Year
                </span>
                <span className="font-sans text-cream/70 text-[10px] sm:text-xs mt-2 relative z-10 select-none">
                  2024
                </span>

                {/* Badge */}
                <div className="absolute top-[-10px] sm:top-[-20px] right-[-10px] sm:right-[-20px] w-[56px] h-[56px] sm:w-[80px] sm:h-[80px] bg-brown rounded-full flex flex-col items-center justify-center shadow-lg border border-cream/10 z-20">
                  <span className="font-serif font-bold text-lg sm:text-2xl text-cream leading-none">
                    5
                  </span>
                  <span className="font-sans text-[6px] sm:text-[8px] uppercase tracking-[0.2em] font-semibold text-cream/90 text-center leading-tight mt-1">
                    MIN TO <br /> CREATE
                  </span>
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      </Container>
      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        defaultTab="login"
        onSuccess={() => router.push("/create")}
      />
    </section>
  );
}
