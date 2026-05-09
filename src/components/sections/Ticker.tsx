"use client";

import { motion } from "framer-motion";

export function Ticker() {
  const content = [
    "BABY MILESTONES ✦",
    "TRAVEL ADVENTURES ✦",
    "WEDDING MEMORIES ✦",
    "FAMILY PORTRAITS ✦",
    "PREGNANCY JOURNEYS ✦",
    "BIRTHDAY CELEBRATIONS ✦",
    "FIRST STEPS & FIRSTS ✦",
    "EVERYDAY MAGIC ✦",
  ];

  return (
    <section className="w-full bg-brown h-[44px] overflow-hidden flex items-center group">
      <motion.div
        className="flex whitespace-nowrap items-center font-sans text-[11px] tracking-widest uppercase text-cream/80"
        initial={{ x: 0 }}
        animate={{ x: "-50%" }}
        transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
        style={{ width: "max-content", ["--tw-group-hover-animation-play-state" as any]: "paused" }}
      >
        <span className="flex group-hover:[animation-play-state:paused] mr-8">
          {content.map((text, i) => (
            <span key={i} className="mx-6">
              {text}
            </span>
          ))}
        </span>
        <span className="flex group-hover:[animation-play-state:paused]">
          {content.map((text, i) => (
            <span key={`dup-${i}`} className="mx-6">
              {text}
            </span>
          ))}
        </span>
      </motion.div>
    </section>
  );
}
