import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";

export default function TestPage() {
  return (
    <main className="min-h-screen bg-cream selection:bg-blush/30">
      <Section>
        <Container>
          <div className="space-y-16">
            <div>
              <h1 className="text-h1 font-serif text-brown mb-4 tracking-tight">Design Token Verification</h1>
              <p className="text-body text-body-color max-w-2xl leading-normal">
                This page tests the <em className="italic text-blush font-serif">PixiBooks</em> BLOCK 0 design token implementation.
                Below you will see combinations of colors, typography scales, and core component setups.
              </p>
            </div>

            {/* Typography */}
            <div className="space-y-4">
              <Eyebrow>Typography Scale</Eyebrow>
              <div className="p-8 bg-white border border-border rounded-sm space-y-6">
                <div>
                  <span className="text-sm text-body-color mb-1 block">Display (clamp)</span>
                  <h1 className="text-display font-serif text-brown leading-tight tracking-tight">Hold your memories in your hands.</h1>
                </div>
                <div>
                  <span className="text-sm text-body-color mb-1 block">Heading 1 (clamp)</span>
                  <h1 className="text-h1 font-serif text-brown leading-tight tracking-tight">Because a gallery can&apos;t give you goosebumps.</h1>
                </div>
                <div>
                  <span className="text-sm text-body-color mb-1 block">Heading 2 (clamp)</span>
                  <h2 className="text-h2 font-serif text-brown leading-tight tracking-tight">Every story has a perfect size.</h2>
                </div>
                <div>
                  <span className="text-sm text-body-color mb-1 block">Heading 3 (clamp)</span>
                  <h3 className="text-h3 font-serif text-brown leading-tight tracking-tight">Choose your moments</h3>
                </div>
                <div>
                  <span className="text-sm text-body-color mb-1 block">Body Copy (16px)</span>
                  <p className="text-body text-body-color leading-normal">
                    You&apos;ve taken thousands of photos. But when did you last actually sit down and relive them? They quietly disappear, buried under screenshots and forgotten in folders.
                  </p>
                </div>
              </div>
            </div>

            {/* Colors */}
            <div className="space-y-4">
              <Eyebrow>Brand Palette</Eyebrow>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="p-6 bg-cream border border-border flex flex-col items-center justify-center">
                  <span className="text-sm text-brown font-medium block">Cream</span>
                  <span className="text-sm text-body-color">var(--cream)</span>
                </div>
                <div className="p-6 bg-brown flex flex-col items-center justify-center text-cream">
                  <span className="text-sm font-medium block">Brown</span>
                  <span className="text-sm opacity-80">var(--brown)</span>
                </div>
                <div className="p-6 bg-blush flex flex-col items-center justify-center text-brown">
                  <span className="text-sm font-medium block">Blush</span>
                  <span className="text-sm opacity-80">var(--blush)</span>
                </div>
                <div className="p-6 bg-white border border-border flex flex-col items-center justify-center text-body-color">
                  <span className="text-sm font-medium block">Border & Body</span>
                  <span className="text-sm">#E8E0D8 / #6B5B5B</span>
                </div>
              </div>
            </div>

            {/* Components */}
            <div className="space-y-4">
              <Eyebrow>Core Components</Eyebrow>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                
                <Card>
                  <Eyebrow className="mb-2">Card Example</Eyebrow>
                  <h3 className="text-h3 font-serif text-brown mb-3">The Keepsake</h3>
                  <p className="text-body text-body-color mb-6">
                    Compact, intimate, and deeply personal. Ideal for baby
                    books, first-year albums, and close-knit family stories.
                  </p>
                  <div className="flex flex-wrap gap-4">
                    <Button variant="primary">Create this size</Button>
                    <Button variant="ghost">Learn More</Button>
                  </div>
                </Card>

                <div className="p-8 bg-brown text-cream flex flex-col justify-center rounded-sm">
                  <Eyebrow onDark className="mb-2">Dark Surface test</Eyebrow>
                  <h3 className="text-h3 font-serif mb-3">Beautiful Contrasts</h3>
                  <p className="text-body text-cream/75 mb-6">
                    Testing typography tints and spacing on dark brown background.
                  </p>
                  <div className="flex gap-4">
                    <Button variant="primary" className="bg-cream text-brown hover:bg-cream/90">Light Button</Button>
                  </div>
                </div>

              </div>
            </div>

            {/* Placeholder Image Test */}
            <div className="space-y-4">
              <Eyebrow>Placeholder Image Test (placehold.co)</Eyebrow>
              <div className="aspect-[4/5] max-w-[320px] rounded-sm overflow-hidden shadow-book">
                <img 
                  src="https://placehold.co/800x1000/E8E0D8/3E2F2F?text=Photo+Slot\n4:5+Ratio&font=Playfair+Display" 
                  alt="Placeholder 4:5" 
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

          </div>
        </Container>
      </Section>
    </main>
  );
}
