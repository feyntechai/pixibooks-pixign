"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { Container } from "../ui/Container";
import { Section } from "../ui/Section";
import { Eyebrow } from "../ui/Eyebrow";
import { Button } from "../ui/Button";

export function Pricing() {
  const [activeIndex, setActiveIndex] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.innerWidth < 768 && containerRef.current) {
      const container = containerRef.current;
      const middleCard = container.children[1] as HTMLElement;
      if (middleCard) {
        container.scrollLeft = middleCard.offsetLeft - (container.offsetWidth - middleCard.offsetWidth) / 2;
      }
    }
  }, []);

  const handleScroll = () => {
    if (!containerRef.current || window.innerWidth >= 768) return;
    
    const container = containerRef.current;
    const scrollLeft = container.scrollLeft;
    const itemWidth = container.scrollWidth / plans.length;
    
    const newIndex = Math.round(scrollLeft / itemWidth);
    if (newIndex !== activeIndex && newIndex >= 0 && newIndex < plans.length) {
      setActiveIndex(newIndex);
    }
  };

  const plans = [
    {
      num: "1",
      name: "The Keepsake",
      slug: "small",
      size: "6.25 × 6.25 INCH",
      price: "Rs. 2,000",
      details: "per book · 24 pages",
      body: "Compact, intimate, and deeply personal. Ideal for baby books, first-year albums, and close-knit family stories.",
      buttonType: "primary" as const,
      isFeatured: false,
    },
    {
      num: "2",
      name: "The Story",
      slug: "medium",
      size: "9 × 9 INCH",
      price: "Rs. 2,800",
      details: "per book · 24 pages",
      body: "The perfect balance of photos and space. Our most popular format, chosen for weddings, birthdays, and family milestones.",
      buttonType: "primary" as const,
      isFeatured: true,
    },
    {
      num: "3",
      name: "The Journey",
      slug: "large",
      size: "A4 LANDSCAPE",
      price: "Rs. 3,600",
      details: "per book · 24 pages",
      body: "Wide, sweeping, and cinematic. Made for travel stories, grand adventures, and photographs that deserve real room to breathe.",
      buttonType: "primary" as const,
      isFeatured: false,
    },
  ];

  return (
    <Section id="pricing" className="bg-cream overflow-visible">
      <Container>
        <div className="text-center mb-16 lg:mb-24 flex flex-col items-center">
          <Eyebrow className="mb-4">CHOOSE YOUR FORMAT</Eyebrow>
          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-serif text-h1 text-brown leading-tight"
          >
            Every story has a <em className="italic text-blush font-serif">perfect size.</em>
          </motion.h2>
        </div>

        <div 
          ref={containerRef}
          onScroll={handleScroll}
          className="flex md:grid md:grid-cols-3 gap-6 overflow-x-auto md:overflow-visible snap-x snap-mandatory no-scrollbar px-[11vw] md:px-0 -mx-[var(--container-px)] md:mx-0 py-8 lg:py-0"
        >
          {plans.map((plan, i) => (
            <motion.div
              key={plan.name}
              initial={{ opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: i * 0.15 }}
              data-num={plan.num}
              className={`pricing-card relative flex flex-col justify-between flex-shrink-0 md:flex-shrink snap-center w-[78vw] md:w-auto bg-white border border-border rounded-brand p-8 hover:md:-translate-y-1.5 hover:md:shadow-card transition-all duration-200 ${
                plan.isFeatured ? "is-featured" : ""
              }`}
            >
              {plan.isFeatured && (
                <div className="absolute top-4 right-4 bg-blush/20 text-brown font-sans font-semibold text-[11px] tracking-widest uppercase px-3 py-1 rounded-full z-10">
                  MOST LOVED
                </div>
              )}

              <div className="flex flex-col relative z-20">
                <h3 className="font-serif text-h2 mt-2 text-brown">
                  {plan.name}
                </h3>
                
                <Eyebrow className="mt-1 text-sm text-body-color">
                  {plan.size}
                </Eyebrow>

                <div className="h-[1px] w-full my-6 bg-border" />

                <div className="font-serif text-h3 text-brown">
                  {plan.price}
                </div>
                
                <div className="text-sm mt-1 text-body-color">
                  {plan.details}
                </div>

                <p className="font-sans text-body leading-normal mt-6 mb-8 text-body-color">
                  {plan.body}
                </p>
              </div>

              <Link href={`/create?size=${plan.slug}`} className="w-full relative z-20">
                <Button
                  variant={plan.buttonType}
                  className="w-full"
                >
                  CREATE THIS SIZE
                </Button>
              </Link>
            </motion.div>
          ))}
        </div>

        {/* Pagination Dots (Mobile Only) */}
        <div className="flex justify-center items-center gap-2.5 mt-4 md:hidden">
          {plans.map((_, i) => (
            <div 
              key={i} 
              className={cn(
                "h-1.5 rounded-full transition-all duration-300",
                activeIndex === i 
                  ? "bg-brown w-6" 
                  : "bg-brown/20 w-1.5"
              )}
            />
          ))}
        </div>

        <style jsx>{`
          .no-scrollbar::-webkit-scrollbar {
            display: none !important;
          }
          .no-scrollbar {
            -ms-overflow-style: none !important;
            scrollbar-width: none !important;
          }
          .pricing-card::before {
            content: attr(data-num);
            position: absolute;
            top: 16px;
            left: 20px;
            font-family: serif; /* Fallback, usually matches theme font-serif */
            font-size: 120px;
            font-weight: 700;
            line-height: 1;
            z-index: 0;
            opacity: 0.07;
            color: #2C1F1F;
            pointer-events: none;
            user-select: none;
            transition: color 0.3s ease;
          }
          .pricing-card.is-featured::before {
            color: #2C1F1F;
          }
        `}</style>

        <p className="text-center mt-12 font-sans text-sm text-body-color lg:mt-16">
          All books start at 24 pages. Add extra pages at checkout.
        </p>
      </Container>
    </Section>
  );
}
