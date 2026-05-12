import { createFileRoute } from "@tanstack/react-router";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { StudioSection } from "@/components/StudioSection";
import { Trust } from "@/components/Trust";
import { Pricing } from "@/components/Pricing";
import { Faq } from "@/components/Faq";
import { CtaFooter } from "@/components/CtaFooter";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pixmagic — Their photos. Magically in their hands." },
      {
        name: "description",
        content:
          "Pixmagic is the AI photo delivery platform for Indian studios. Guests scan their face once and instantly receive only their own event photos.",
      },
      { property: "og:title", content: "Pixmagic — AI photo delivery for Indian studios" },
      {
        property: "og:description",
        content:
          "Face recognition that delivers every guest only their own photos — instantly, beautifully, with no login.",
      },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* Google Fonts */}
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap"
        rel="stylesheet"
      />
      <Header />
      <main id="main-content">
        <Hero />
        <HowItWorks />
        <StudioSection />
        <Trust />
        <Pricing />
        <Faq />
        <CtaFooter />
      </main>
    </div>
  );
}
