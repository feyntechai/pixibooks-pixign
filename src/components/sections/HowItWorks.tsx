"use client";

import { motion } from "framer-motion";
import { Container } from "../ui/Container";
import { Section } from "../ui/Section";
import { Eyebrow } from "../ui/Eyebrow";

export function HowItWorks() {
  const steps = [
    {
      num: "1",
      stepEyebrow: "STEP 01",
      title: "Choose your moments",
      desc: "Upload any photos from your phone, gallery, or drive. Pick the ones that made you feel something. Big milestones or quiet everyday moments.",
    },
    {
      num: "2",
      stepEyebrow: "STEP 02",
      title: "AI tells your story",
      desc: "Our smart layout engine arranges your photos into beautifully composed pages. No design skills needed. Review and personalise in minutes.",
    },
    {
      num: "3",
      stepEyebrow: "STEP 03",
      title: "It arrives at your door",
      desc: "We carefully print and prepare your PixiBook within 2–4 working days. Then it's on its way, a keepsake ready to live on your shelf forever.",
    },
  ];

  return (
    <Section id="how-it-works" className="bg-brown overflow-hidden">
      <Container>
        <div className="text-center mb-16 flex flex-col items-center">
          <Eyebrow onDark className="mb-4">THE PROCESS</Eyebrow>
          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-serif text-h1 text-cream leading-tight"
          >
            From photos to pages,{" "}
            <em className="italic text-blush font-serif">in just 5 minutes.</em>
          </motion.h2>
        </div>

        {/* Desktop 3-col */}
        <div className="relative">
          {/* Desktop horizontal connector line */}
          <div className="hidden md:block absolute top-[6px] left-[16%] right-[16%] h-[1px] border-t border-dashed border-cream/20 z-0" />

          <div className="hidden md:grid grid-cols-3 gap-8 relative z-10">
            {steps.map((step, i) => (
              <motion.div
                key={step.num}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: i * 0.15 }}
                className="flex flex-col items-center text-center"
              >
                {/* Node */}
                <div className="w-3 h-3 rounded-full bg-brown border-2 border-cream/30 mb-6 relative z-10" />

                <Eyebrow onDark className="mb-2">{step.stepEyebrow}</Eyebrow>
                <h3 className="font-serif text-h3 text-cream mb-3">{step.title}</h3>
                <p className="font-sans text-body text-cream/70 leading-normal max-w-[260px]">{step.desc}</p>
              </motion.div>
            ))}
          </div>

          {/* Mobile vertical timeline */}
          <div className="flex md:hidden flex-col gap-10 relative">
            {/* Vertical line */}
            <div className="absolute left-[11px] top-4 bottom-4 w-[1px] bg-cream/10 z-0" />

            {steps.map((step, i) => (
              <motion.div
                key={step.num}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: i * 0.15 }}
                className="flex gap-6 relative z-10"
              >
                {/* Node */}
                <div className="shrink-0 w-[22px] h-[22px] rounded-full bg-brown border-2 border-cream/30 mt-1" />

                <div className="flex flex-col">
                  <Eyebrow onDark className="mb-1">{step.stepEyebrow}</Eyebrow>
                  <h3 className="font-serif text-h3 text-cream mb-2">{step.title}</h3>
                  <p className="font-sans text-body text-cream/70 leading-normal">{step.desc}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </Container>
    </Section>
  );
}
