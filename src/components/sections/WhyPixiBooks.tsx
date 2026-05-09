"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { Container } from "../ui/Container";

export function WhyPixiBooks() {
  return (
    <section id="why" className="bg-cream py-[var(--section-py)] relative w-full overflow-hidden">
      {/* Noise Texture */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22noiseFilter%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.65%22 numOctaves=%223%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23noiseFilter)%22/%3E%3C/svg%3E')] mix-blend-overlay" />

      <Container className="relative z-10">
        <div className="text-center mb-12 flex flex-col items-center max-w-[640px] mx-auto">
          <motion.span
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-sans font-medium text-[11px] tracking-[0.15em] uppercase text-body-color mb-6 block"
          >
            WHY PIXIBOOKS
          </motion.span>

          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
            className="font-serif text-h1 text-brown leading-tight mb-8"
          >
            Because a gallery can&apos;t give you{" "}
            <em className="italic text-blush font-serif">goosebumps.</em>
          </motion.h2>

          <motion.div
            initial={{ width: 0 }}
            whileInView={{ width: "100%" }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, ease: "easeOut", delay: 0.2 }}
            className="h-[1px] bg-brown/10 mb-0"
          />
        </div>

        {/* 2-col Content: LEFT = paragraphs, RIGHT = book mockup */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-12 md:gap-16 items-center">

          {/* LEFT content box: 3 paragraphs */}
          <div className="flex flex-col pt-4 md:pt-8 order-2 md:order-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-10">
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.3 }}
                className="flex flex-col gap-6"
              >
                <p className="font-sans text-body text-body-color leading-normal">
                  You&apos;ve taken thousands of photos. But when did you last
                  actually sit down and relive them? They quietly disappear,
                  buried under screenshots and forgotten in folders.
                </p>
                <p className="font-sans text-body text-body-color leading-normal">
                  PixiBooks changes that. We take your favourite moments and
                  turn them into something real. A book you can hold, pass
                  around, and open again years from now with a full heart.
                </p>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.4 }}
              >
                <p className="font-sans text-body text-body-color leading-normal">
                  With AI-powered smart layouts, your photos are arranged into
                  stunning pages automatically. No design skills. No effort.
                  Just memories, beautifully preserved.
                </p>
              </motion.div>
            </div>
          </div>

          {/* RIGHT: book mockup — stays bg-brown with text-cream to look like a book */}
          {/* RIGHT content box: book mockup */}
          <motion.div
            initial={{ opacity: 0, y: 32 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1], delay: 0.3 }}
            className="flex flex-col items-center md:items-start pt-0 md:pt-8 order-1 md:order-2"
          >
            <div className="w-[260px] aspect-[3/4] bg-brown border border-brown rounded-[2px] flex flex-col items-center justify-center p-8 shadow-book relative">
              {/* Inner Border Frame */}
              <div className="absolute inset-4 sm:inset-5 border border-cream/20 pointer-events-none z-10" />

              <span className="font-serif italic text-cream text-[20px] mb-2 text-center relative z-10">
                Our First Year
              </span>
              <span className="font-sans text-xs text-cream/80 relative z-10">2024</span>
            </div>
            <p className="font-serif italic text-sm text-brown/60 mt-4 text-center w-[260px]">
              &quot;A timeless treasure of memories.&quot;
            </p>
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
