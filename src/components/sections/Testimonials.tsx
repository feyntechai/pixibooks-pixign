"use client";

import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { Container } from "../ui/Container";
import { Section } from "../ui/Section";
import { Eyebrow } from "../ui/Eyebrow";

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(" ");
}

export function Testimonials() {
  const reviews = [
    {
      name: "Priya M.",
      book: "Baby Milestones Book · 9×9",
      text: "I cried when I opened it. Seeing my daughter's first year laid out like a real book. I didn't realise how much I needed this.",
    },
    {
      name: "Rahul & Deepa S.",
      book: "Wedding Album · A4 Landscape",
      text: "We gave it as a wedding gift. The couple said it was the most thoughtful thing they received. The quality was stunning.",
    },
    {
      name: "Anjali T.",
      book: "Family Travel Book · 9×9",
      text: "So easy to make. 10 minutes and it was done. When it arrived I couldn't believe something so beautiful took such little effort.",
    },
  ];

  const interleaved = [
    reviews[0],
    reviews[1],
    reviews[2],
    reviews[1],
    reviews[0],
    reviews[1],
  ];

  const [isPaused, setIsPaused] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartX = useRef(0);
  const dragScrollLeft = useRef(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!trackRef.current) return;
    setIsDragging(true);
    setIsPaused(true);
    dragStartX.current = e.pageX;
    dragScrollLeft.current = trackRef.current.parentElement?.scrollLeft || 0;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !trackRef.current?.parentElement) return;
    e.preventDefault();
    const walk = (e.pageX - dragStartX.current) * 1.5;
    trackRef.current.parentElement.scrollLeft = dragScrollLeft.current - walk;
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const renderCard = (review: typeof reviews[0], i: number) => (
    <div
      key={`${review.name}-${i}`}
      className={cn(
        "relative flex flex-col justify-between p-8 rounded-brand shadow-sm flex-shrink-0 transition-all duration-300",
        "w-[320px] md:w-[360px]",
        "bg-white border border-border text-brown"
      )}
    >
      <div className="flex flex-col">
        <div className="flex items-center gap-2 mb-4">
          <span className="text-blush text-sm tracking-widest">★★★★★</span>
          <span className="font-sans text-[10px] tracking-widest uppercase text-body-color">
            VERIFIED PURCHASE
          </span>
        </div>

        <span className="font-serif text-[40px] leading-none -mb-3 mt-2 text-border">
          &ldquo;
        </span>
        <p className="font-serif italic text-body leading-normal relative z-10 text-brown">
          {review.text}
        </p>
        <span className="font-serif text-[40px] leading-none mb-4 text-border">
          &rdquo;
        </span>
      </div>

      <div className="mt-8 flex flex-col">
        <div className="font-sans font-semibold text-sm text-brown">
          {review.name}
        </div>
        <div className="font-sans text-sm mt-1 text-body-color">
          {review.book}
        </div>
      </div>
    </div>
  );

  return (
    <Section className="bg-cream overflow-hidden pb-12">
      <Container>
        <div className="text-center mb-12 md:mb-20 flex flex-col items-center">
          <Eyebrow className="mb-4">WHAT FAMILIES SAY</Eyebrow>
          <motion.h2
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="font-serif text-h1 text-brown leading-tight"
          >
            Stories from real <em className="italic text-blush font-serif">PixiBook families.</em>
          </motion.h2>
        </div>
      </Container>

      <div
        className="relative w-full overflow-hidden py-5"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => {
          setIsPaused(false);
          setIsDragging(false);
        }}
      >
        <div
          ref={trackRef}
          className="marquee-track flex gap-6 select-none cursor-grab active:cursor-grabbing"
          style={{
            animationPlayState: isPaused ? "paused" : "running",
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {interleaved.map((review, i) => renderCard(review, i))}
          {interleaved.map((review, i) => renderCard(review, i + interleaved.length))}
        </div>
      </div>

      <style jsx>{`
        .marquee-track {
          animation: marquee-scroll 40s linear infinite;
          width: max-content;
        }
        @keyframes marquee-scroll {
          0% {
            transform: translateX(0);
          }
          100% {
            transform: translateX(-50%);
          }
        }
      `}</style>
    </Section>
  );
}
