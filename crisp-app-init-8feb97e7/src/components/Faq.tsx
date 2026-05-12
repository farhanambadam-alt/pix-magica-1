import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const faqs = [
  {
    q: "Do guests need to download an app?",
    a: "Never. Guests scan a QR code, take one selfie in their browser, and instantly see their photos. No login, no app, no friction.",
  },
  {
    q: "How accurate is the face matching?",
    a: "Pixmagic uses a model fine-tuned on South Asian faces, achieving 99.4% accuracy across our last 200 events — even with low light, masks, or sunglasses.",
  },
  {
    q: "What happens to the face data?",
    a: "Face embeddings are stored only for the duration of the event and auto-deleted after 90 days. Original photos remain yours, always.",
  },
  {
    q: "Can I add my studio's branding?",
    a: "Yes — your logo, colors, and a personal welcome message appear on every guest's screen. Studio plan and above.",
  },
  {
    q: "What about really large events?",
    a: "We routinely handle weddings with 50,000+ photos and 1,500+ guests. Galleries stay snappy thanks to edge delivery from Indian data centers.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="relative py-24 md:py-32">
      <div className="mx-auto max-w-3xl px-5">
        <div className="text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-saffron">
            FAQ
          </p>
          <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl">
            Questions, answered.
          </h2>
        </div>

        <Accordion type="single" collapsible className="mt-12 space-y-3">
          {faqs.map((f, i) => (
            <AccordionItem
              key={f.q}
              value={`item-${i}`}
              className="overflow-hidden rounded-2xl border border-border bg-card px-5 shadow-soft"
            >
              <AccordionTrigger className="py-5 text-left font-display text-lg font-medium hover:no-underline">
                {f.q}
              </AccordionTrigger>
              <AccordionContent className="pb-5 text-muted-foreground">
                {f.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}
