"use client";

import { motion } from "framer-motion";
import { Container } from "../ui/Container";

export function BuiltToLast() {
  const features = [
    {
      num: "1",
      title: "Spill-safe coating",
      body: "Life happens. Juice spills, rainy days, curious toddlers. Your memories stay safe through all of it.",
    },
    {
      num: "2",
      title: "Non-tearable pages",
      body: "Thick, durable pages that hold up to years of flipping. No matter how many hands turn them.",
    },
    {
      num: "3",
      title: "Handled with love",
      body: "Every book is reviewed and prepared by our team before it leaves. Because your memories deserve care, not just processing.",
    },
  ];

  return (
    <section className="bg-brown py-[var(--section-py)] relative w-full overflow-hidden">
      {/* Noise Texture */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none bg-[url('data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22noiseFilter%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.65%22 numOctaves=%223%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23noiseFilter)%22/%3E%3C/svg%3E')] mix-blend-overlay" />

      <Container className="relative z-10 text-cream">
        <div className="flex flex-col items-center text-center max-w-[640px] mx-auto mb-12 lg:mb-16">
          <motion.span
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-sans font-medium text-[11px] tracking-widest uppercase text-cream/60 mb-6 block"
          >
            BUILT TO LAST
          </motion.span>
          
          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
            className="font-serif text-h1 text-cream leading-tight"
          >
            Pages as durable as the <br />
            <em className="italic text-blush font-serif">memories inside.</em>
          </motion.h2>
          
          <motion.p
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
            className="font-sans text-body text-cream/75 leading-normal mt-4"
          >
            Every PixiBook is printed on non-tearable, spill-safe pages.
            Designed to survive years of handling, little fingers, and the test
            of time. When you open it again a decade from now, it will look and
            feel exactly as it did on day one.
          </motion.p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 md:divide-x divide-cream/20 gap-8 md:gap-0">
          {features.map((feature, i) => (
            <motion.div
              key={feature.num}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: i * 0.15 }}
              className={`flex flex-col ${i === 0 ? "md:pr-8" : i === features.length - 1 ? "md:pl-8" : "md:px-8"}`}
            >
              <div className="flex items-center gap-4 mb-3">
                <div className="font-serif text-xl text-cream opacity-50">
                  {feature.num}
                </div>
                <h3 className="font-serif text-h3 text-cream">
                  {feature.title}
                </h3>
              </div>
              <p className="font-sans text-body text-cream/70 leading-normal">
                {feature.body}
              </p>
            </motion.div>
          ))}
        </div>
      </Container>
    </section>
  );
}
