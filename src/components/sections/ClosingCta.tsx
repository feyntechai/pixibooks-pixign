"use client";

import { motion } from "framer-motion";
import { Container } from "../ui/Container";
import { Section } from "../ui/Section";
import { Eyebrow } from "../ui/Eyebrow";
import { Button } from "../ui/Button";
import Link from "next/link";

export function ClosingCta() {
  return (
    <Section className="bg-brown pt-12 pb-[var(--section-py)]">
      <Container>
        <div className="flex flex-col items-center text-center max-w-[640px] mx-auto">
          <Eyebrow onDark className="mb-4">BEGIN YOUR STORY</Eyebrow>
          
          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-serif text-h1 text-cream leading-tight mb-6"
          >
            One day you&apos;ll open it and feel it <em className="italic text-blush font-serif">all over again.</em>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.1 }}
            className="font-sans text-body text-cream/70 leading-normal mb-10"
          >
            Maybe years from now. Maybe with your children, or your
            grandchildren. You&apos;ll turn each page and those moments will rush
            back. The warmth, the laughter, the people who made life beautiful.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.2 }}
            className="w-full sm:w-auto"
          >
            <Link href="/create">
              <Button variant="primary" className="w-full sm:w-auto bg-cream text-brown hover:bg-cream/90">
                Create your PixiBook
              </Button>
            </Link>
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="font-serif text-sm text-cream/40 italic mt-6"
          >
            A Timeless Treasure of Memories.
          </motion.p>
        </div>
      </Container>
    </Section>
  );
}
