"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Container } from "../ui/Container";
import { Section } from "../ui/Section";
import { cn } from "@/lib/utils";

const faqs = [
  { question: "What is a PixiBook?", answer: "A PixiBook is a premium, custom-designed photo book that turns your digital memories into a tangible keepsake. Built with high-quality materials to last generations." },
  { question: "How long does delivery take?", answer: "Our standard delivery takes 5 to 7 working days after dispatch, depending on your location within India." },
  { question: "How many photos do I need?", answer: "You can upload up to 40 photos for our base 24-page books. Our smart layouts will automatically arrange them for you." },
  { question: "What paper and print quality do you use?", answer: "We use premium, thick, non-tearable paper with a spill-safe coating to ensure your memories are practically indestructible." },
  { question: "Can I preview the book before ordering?", answer: "Absolutely. Our Studio preview shows exactly how your book will look in real-time as you customize it." },
  { question: "What if my book arrives damaged?", answer: "If your PixiBook arrives damaged, contact us within 48 hours and we will reprint and reship it completely free of charge." },
  { question: "Do you offer refunds or cancellations?", answer: "Because each book is exclusively personalized and printed for you, we cannot offer refunds once the order is placed." },
  { question: "What sizes are available?", answer: "We offer three sizes: The Keepsake (6.25x6.25 inch), The Story (9x9 inch), and The Journey (A4 Landscape)." },
  { question: "Is my data and photos safe?", answer: "Your photos are processed securely and strictly used only to print your book. They are never shared or used elsewhere without consent." },
  { question: "How do I contact you?", answer: "You can reach our team anytime at pixign31@gmail.com." },
];

export function FaqSection({ isFullPage = false }: { isFullPage?: boolean }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const toggle = (i: number) => {
    setOpenIndex(openIndex === i ? null : i);
  };

  const Content = (
    <>
      {!isFullPage && (
        <h2 className="font-serif text-h1 text-brown mb-10 text-center md:text-left">
          Questions, answered.
        </h2>
      )}

      <div className="flex flex-col">
        {faqs.map((faq, i) => {
          const isOpen = openIndex === i;
          return (
            <div 
              key={i} 
              className={cn(
                "border-b border-border transition-all duration-200",
                isOpen ? "border-l-[3px] border-l-blush pl-4 -ml-[19px]" : ""
              )}
            >
              <button
                className="w-full flex justify-between items-center py-5 cursor-pointer group text-left outline-none"
                onClick={() => toggle(i)}
                aria-expanded={isOpen}
              >
                <h3 className="font-sans font-medium text-body text-brown group-hover:opacity-80 transition-opacity">
                  {faq.question}
                </h3>
                <ChevronDown
                  className={cn(
                    "text-brown transition-transform duration-300 shrink-0",
                    isOpen ? "rotate-180" : "rotate-0"
                  )}
                  size={20}
                />
              </button>
              
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    key="content"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: "easeInOut" }}
                    className="overflow-hidden"
                  >
                    <p className="font-sans text-body text-body-color leading-normal pb-6">
                      {faq.answer}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {!isFullPage && (
        <div className="mt-12 flex flex-col text-center md:text-left">
          <span className="font-sans text-sm text-body-color mb-2">
            Need more details? Read our full policies.
          </span>
          <Link
            href="/faq"
            className="font-sans text-sm font-semibold text-brown underline underline-offset-4 hover:opacity-80 transition-opacity"
          >
            PRIVACY · SHIPPING · RETURNS · <span className="whitespace-nowrap">TERMS OF SERVICE →</span>
          </Link>
        </div>
      )}
    </>
  );

  if (isFullPage) {
    return <div className="w-full max-w-[720px] mx-auto pb-16">{Content}</div>;
  }

  return (
    <Section className="bg-cream">
      <Container className="max-w-[720px] mx-auto">
        {Content}
      </Container>
    </Section>
  );
}
