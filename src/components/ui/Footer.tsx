import Link from "next/link";
import { Container } from "./Container";
import { Eyebrow } from "./Eyebrow";

export function Footer() {
  const exploreLinks = [
    { name: "Our Story", href: "/#why" },
    { name: "How It Works", href: "/#how-it-works" },
    { name: "Pricing", href: "/#pricing" },
  ];

  const connectLinks = [
    { name: "Instagram", href: "#" },
    { name: "Contact", href: "mailto:pixign31@gmail.com" },
    { name: "Privacy Policy", href: "/faq" },
    { name: "Terms & Policies", href: "/faq" },
  ];

  return (
    <footer className="bg-brown py-16">
      <Container>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-16">
          {/* Col 1 */}
          <div>
            <div className="font-serif font-bold text-[24px]">
              <span className="text-blush">Pixi</span>
              <span className="text-cream">Books</span>
            </div>
            <p className="font-sans text-sm text-cream/60 leading-normal mt-3 max-w-[260px]">
              Every PixiBook is personalised, printed, and prepared exclusively for you. Because your memories deserve nothing less than perfection.
            </p>
          </div>

          {/* Col 2 */}
          <div>
            <Eyebrow onDark className="mb-4 text-cream/40">EXPLORE</Eyebrow>
            <div className="flex flex-col gap-3">
              {exploreLinks.map((link) => (
                <Link
                  key={link.name}
                  href={link.href}
                  className="group relative w-fit font-sans text-sm text-cream/75 hover:text-cream transition-colors"
                >
                  {link.name}
                  <span className="absolute bottom-0 left-0 h-[1px] w-0 bg-cream transition-all duration-200 group-hover:w-full" />
                </Link>
              ))}
            </div>
          </div>

          {/* Col 3 */}
          <div>
            <Eyebrow onDark className="mb-4 text-cream/40">CONNECT</Eyebrow>
            <div className="flex flex-col gap-3">
              {connectLinks.map((link) => (
                <Link
                  key={link.name}
                  href={link.href}
                  className="group relative w-fit font-sans text-sm text-cream/75 hover:text-cream transition-colors"
                >
                  {link.name}
                  <span className="absolute bottom-0 left-0 h-[1px] w-0 bg-cream transition-all duration-200 group-hover:w-full" />
                </Link>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-16 pt-6 border-t border-cream/10 flex flex-col md:flex-row justify-between items-center text-center gap-4">
          <span className="font-sans text-[11px] text-cream/40">
            © 2026 PIXIGN · Ahmedabad, Gujarat, India
          </span>
          <span className="font-sans text-[11px] text-cream/40">
            Memories, beautifully preserved.
          </span>
        </div>
      </Container>
    </footer>
  );
}
