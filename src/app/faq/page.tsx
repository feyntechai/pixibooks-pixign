"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { FaqSection } from "@/components/sections/FaqSection";
import { cn } from "@/lib/utils";

const tabs = ["FAQ", "Privacy", "Shipping", "Returns", "Terms"];

const PrivacyContent = () => (
  <div className="max-w-[720px] mx-auto text-body-color pb-16">
    <h3 className="font-serif text-h3 text-brown mb-3 mt-0">Privacy Policy</h3>
    <p className="font-sans text-body leading-normal mb-4">
      This website is operated by PixiBooks by PIXIGN. Throughout the site, the terms 'we', 'us' and 'our' refer to PixiBooks by PIXIGN. Your privacy is important to us. This policy explains what information we collect, how we use it, and how we protect it.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Information We Collect</h3>
    <p className="font-sans text-body leading-normal mb-4">
      We collect information you provide when placing an order — including your name, email address, phone number, delivery address, and the photos you upload to create your PixiBook. We may also collect device and browser information when you visit our website.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Photos You Upload</h3>
    <p className="font-sans text-body leading-normal mb-4">
      The photos you upload are used solely to create your personalised PixiBook. They are not stored beyond what is necessary to fulfil your order and are never shared, reproduced, or used without your consent.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">How We Use Your Information</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Your information is used to process and deliver your order, send order-related notifications, provide customer support, and improve our services. We do not sell, rent, or share your personal data with third parties for marketing purposes.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Data Security</h3>
    <p className="font-sans text-body leading-normal mb-4">
      We use secure systems to protect your data. All transactions are encrypted and processed through trusted payment gateways. Credit card information is always encrypted during transfer over networks.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Cookies</h3>
    <p className="font-sans text-body leading-normal mb-4">
      We use cookies to improve our site experience and understand how visitors interact with our platform. You may disable cookies through your browser settings, though this may affect certain features of the site.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Changes to This Policy</h3>
    <p className="font-sans text-body leading-normal mb-4">
      We reserve the right to update this Privacy Policy at any time. Changes will be posted on this page. Your continued use of our website following any changes constitutes your acceptance of the updated policy.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Contact</h3>
    <p className="font-sans text-body leading-normal mb-4">
      For any privacy-related queries, please reach us at pixign31@gmail.com.
    </p>
  </div>
);

const ShippingContent = () => (
  <div className="max-w-[720px] mx-auto text-body-color pb-16">
    <h3 className="font-serif text-h3 text-brown mb-3 mt-0">Shipping Policy</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Every PixiBook is custom-made with care. Please read our shipping policy carefully so you know what to expect after placing your order.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Order Processing Time</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Once your order is confirmed and payment is received, your PixiBook is carefully prepared and dispatched within 2–4 working days.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Delivery Time</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Standard delivery within India takes 5 to 7 working days after dispatch, depending on your location. Delivery timelines may vary during peak seasons or due to courier delays beyond our control.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Shipping Charges</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Shipping charges, if applicable, will be clearly displayed at checkout before you complete your order.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Order Tracking</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Once your PixiBook is dispatched, you will receive a tracking number via email or WhatsApp so you can follow your delivery every step of the way.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Incorrect Address</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Please ensure your delivery address is accurate at the time of placing your order. PixiBooks by PIXIGN is not responsible for delays or failed deliveries caused by an incorrect address provided by the customer.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Damaged in Transit</h3>
    <p className="font-sans text-body leading-normal mb-4">
      In the rare event your PixiBook arrives damaged, please contact us within 48 hours of delivery with photographs of the damage. Return the book to us and we will reprint and reship it to you completely free of charge.
    </p>
  </div>
);

const ReturnsContent = () => (
  <div className="max-w-[720px] mx-auto text-body-color pb-16">
    <h3 className="font-serif text-h3 text-brown mb-3 mt-0">Our Promise to You</h3>
    <p className="font-sans text-body leading-normal mb-4">
      Every PixiBook is personalised, printed, and prepared exclusively for you. Because of the custom nature of each order, we do not offer refunds or returns once your order is confirmed. We encourage you to review all details carefully before placing your order. Our team is always happy to help if you have questions beforehand.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Damaged in Transit</h3>
    <p className="font-sans text-body leading-normal mb-4">
      In the rare event your PixiBook arrives damaged in transit, we will make it right. Simply contact us within 48 hours of delivery with photographs, return the book to us, and we will reprint and reship it — completely free of charge. <br /><br />
      Because your memories deserve nothing less than perfection.
    </p>
  </div>
);

const TermsContent = () => (
  <div className="max-w-[720px] mx-auto text-body-color pb-16">
    <h3 className="font-serif text-h3 text-brown mb-3 mt-0">Terms of Service</h3>
    <p className="font-sans text-body leading-normal mb-4">
      This website is operated by PixiBooks by PIXIGN. By visiting our site and purchasing from us, you agree to be bound by the following terms and conditions. Please read these Terms of Service carefully before accessing or using our website.
    </p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 1 — Online Store Terms</h3>
    <p className="font-sans text-body leading-normal mb-4">By agreeing to these Terms of Service, you confirm that you are of legal age. You may not use our products for any illegal or unauthorised purpose nor may you, in the use of our service, violate any laws in your jurisdiction.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 2 — General Conditions</h3>
    <p className="font-sans text-body leading-normal mb-4">We reserve the right to refuse service to anyone for any reason at any time. You agree not to reproduce, duplicate, copy, sell, resell or exploit any portion of the service or access to the service without our express written permission.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 3 — Products and Personalisation</h3>
    <p className="font-sans text-body leading-normal mb-4">All PixiBooks are custom-made based on the photos and preferences you provide. You are responsible for ensuring that all content uploaded, including photographs, is owned by you or that you have the legal right to use it. Once an order is confirmed and enters production, changes or cancellations cannot be accommodated.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 4 — Accuracy of Information</h3>
    <p className="font-sans text-body leading-normal mb-4">We make every effort to display our products as accurately as possible. We cannot guarantee that your device's display of colours will be perfectly accurate. We reserve the right to correct any errors or inaccuracies on our website at any time without prior notice.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 5 — Pricing and Modifications</h3>
    <p className="font-sans text-body leading-normal mb-4">Prices for our products are subject to change without notice. We reserve the right to modify or discontinue any product or service at any time without liability to you or any third party.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 6 — Billing and Account Information</h3>
    <p className="font-sans text-body leading-normal mb-4">You agree to provide current, complete, and accurate purchase and account information for all orders placed with us. You agree to promptly update your account and contact information so that we can complete your transactions and reach you as needed.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 7 — Third-Party Links</h3>
    <p className="font-sans text-body leading-normal mb-4">Our site may contain links to third-party websites. We are not responsible for the content, accuracy, or practices of any third-party sites. We encourage you to review their policies before engaging with them.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 8 — Prohibited Uses</h3>
    <p className="font-sans text-body leading-normal mb-4">You are prohibited from using our site for any unlawful purpose, to infringe on intellectual property rights, to submit false or misleading information, to upload viruses or malicious code, or to interfere with the security of our website or services.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 9 — Disclaimer of Warranties and Limitation of Liability</h3>
    <p className="font-sans text-body leading-normal mb-4">We do not guarantee that our service will be uninterrupted, timely, or error-free. PixiBooks by PIXIGN shall not be liable for any indirect, incidental, or consequential damages arising from your use of our products or services. Our liability is limited to the maximum extent permitted by applicable law.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 10 — Intellectual Property</h3>
    <p className="font-sans text-body leading-normal mb-4">All designs, layouts, and branding associated with PixiBooks by PIXIGN are the intellectual property of PIXIGN. They may not be reproduced, copied, or used without prior written permission.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 11 — Governing Law</h3>
    <p className="font-sans text-body leading-normal mb-4">These Terms of Service are governed by the laws of India. Any disputes shall be subject to the jurisdiction of courts in Ahmedabad, Gujarat.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 12 — Changes to Terms</h3>
    <p className="font-sans text-body leading-normal mb-4">We reserve the right to update these Terms of Service at any time. It is your responsibility to check this page periodically for changes. Your continued use of our website following the posting of any changes constitutes acceptance of those changes.</p>

    <h3 className="font-serif text-h3 text-brown mb-3 mt-10">Section 13 — Contact Information</h3>
    <p className="font-sans text-body leading-normal mb-4">Questions about our Terms of Service should be sent to us at pixign31@gmail.com.</p>
    
    <div className="font-sans text-sm text-body-color mt-10 pt-10 border-t border-border">
      PixiBooks by PIXIGN<br />
      pixign31@gmail.com<br />
      Usmanpura, Ahmedabad, Gujarat – 380004
    </div>
  </div>
);

export default function FaqPage() {
  const [activeTab, setActiveTab] = useState(tabs[0]);

  return (
    <div className="min-h-screen bg-cream selection:bg-blush/30 flex flex-col">
      <Navbar />

      <main className="flex-1 pt-[56px] md:pt-[64px]">
        {/* Header */}
        <Section className="pt-8 md:pt-12 pb-6 md:pb-8">
          <Container className="max-w-[720px] mx-auto px-[var(--container-px)]">
            <h1 className="font-serif text-h1 text-brown mb-3">Policies & FAQ</h1>
            <p className="text-body-color text-body">
              Everything you need to know about PixiBooks.
            </p>
          </Container>
        </Section>

        {/* Tab Bar - fixed the sticky top property to align with matching navbar height breakpoints */}
        <div className="sticky top-[56px] md:top-[64px] z-[100] bg-cream border-b border-border shadow-sm">
          <Container className="max-w-[720px] mx-auto px-[var(--container-px)] relative">
            <div className="flex gap-6 overflow-x-auto no-scrollbar relative items-center">
              {tabs.map((tab) => (
                <button
                  key={tab}
                  className={cn(
                    "font-sans text-sm font-medium pb-3 pt-4 whitespace-nowrap transition-colors relative z-10",
                    activeTab === tab ? "text-brown" : "text-body-color hover:text-brown"
                  )}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                  {activeTab === tab && (
                    <motion.div
                      layoutId="active-tab"
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-brown"
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  )}
                </button>
              ))}
            </div>
          </Container>
        </div>

        {/* Tab Content */}
        <Section className="min-h-[50vh] pt-6 md:pt-8 bg-cream">
          <Container className="max-w-[720px] mx-auto px-[var(--container-px)]">
            <AnimatePresence mode="popLayout">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="w-full"
              >
                {activeTab === "FAQ" && <FaqSection isFullPage />}
                {activeTab === "Privacy" && <PrivacyContent />}
                {activeTab === "Shipping" && <ShippingContent />}
                {activeTab === "Returns" && <ReturnsContent />}
                {activeTab === "Terms" && <TermsContent />}
              </motion.div>
            </AnimatePresence>
          </Container>
        </Section>
      </main>

      <Footer />
    </div>
  );
}
