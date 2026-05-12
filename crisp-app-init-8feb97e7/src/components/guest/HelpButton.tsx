// Floating Help / FAQ button accessible from any guest screen.
import { useState } from "react";
import { HelpCircle, X } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: "How does Pixmagic find my photos?",
    a: "Our AI compares the face you scan with every guest in every photo from the event. It surfaces only the ones you appear in — usually within a couple of seconds.",
  },
  {
    q: "Do you store my face?",
    a: "We store a tiny mathematical signature of your face — never the picture itself. It's used only for this event and is auto-deleted after 90 days.",
  },
  {
    q: "Can I find my photos at another event?",
    a: "Yes! Open your gallery, tap your profile, and choose “Find me in another event”. We'll match you with any other Pixmagic event you attended.",
  },
  {
    q: "What if Pixmagic missed a photo?",
    a: "Tap “Re-scan” inside the gallery to try again. You can also share your gallery link with your photographer to manually attach a missed shot.",
  },
  {
    q: "Are my photos secure?",
    a: "Your gallery is private to you. Locked previews carry a watermark. Once you unlock them, they're yours forever — full HD, no watermark.",
  },
  {
    q: "How do payments work?",
    a: "Payments are processed by Cashfree using UPI, cards or net banking. Your photos unlock the second payment is confirmed.",
  },
];

export function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ bottom: "calc(8.5rem + env(safe-area-inset-bottom, 0px))" }}
        className="fixed right-4 z-[60] inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-elevated backdrop-blur transition-all hover:scale-105 hover:bg-card focus:outline-none focus:ring-2 focus:ring-saffron focus:ring-offset-2 focus:ring-offset-background"
        aria-label="Help and FAQ"
      >
        <HelpCircle className="h-5 w-5" />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl tracking-tight">
              Quick help
            </DialogTitle>
            <p className="text-sm text-muted-foreground">
              Most things you might be wondering about.
            </p>
          </DialogHeader>
          <Accordion type="single" collapsible className="mt-2">
            {FAQS.map((f, i) => (
              <AccordionItem key={i} value={`q-${i}`} className="border-border/70">
                <AccordionTrigger className="text-left text-sm font-medium hover:no-underline">
                  {f.q}
                </AccordionTrigger>
                <AccordionContent className="text-sm text-muted-foreground">
                  {f.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
          <div className="mt-4 rounded-2xl bg-saffron-soft/60 px-4 py-3 text-xs text-foreground">
            Still need a hand? Reply to your photographer's WhatsApp link — they'll get
            back to you fast.
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
