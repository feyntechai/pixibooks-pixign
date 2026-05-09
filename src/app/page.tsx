import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { Hero } from "@/components/sections/Hero";
import { Ticker } from "@/components/sections/Ticker";
import { WhyPixiBooks } from "@/components/sections/WhyPixiBooks";
import { HowItWorks } from "@/components/sections/HowItWorks";
import { Pricing } from "@/components/sections/Pricing";
import { BuiltToLast } from "@/components/sections/BuiltToLast";
import { Testimonials } from "@/components/sections/Testimonials";
import { ClosingCta } from "@/components/sections/ClosingCta";
import { FaqSection } from "@/components/sections/FaqSection";

export default function LandingPage() {
  return (
    <>
      <Navbar />
      <main className="flex flex-col w-full selection:bg-blush/30">
        <Hero />
        <Ticker />
        <WhyPixiBooks />
        <HowItWorks />
        <Pricing />
        <BuiltToLast />
        <Testimonials />
        <ClosingCta />
        <FaqSection />
      </main>
      <Footer />
    </>
  );
}
