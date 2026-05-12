import { Button } from "@/components/ui/button";
import { Logo } from "./Logo";
import { ArrowRight } from "lucide-react";

export function CtaFooter() {
  return (
    <section className="relative px-5 pb-12 pt-12 md:pt-20">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] border border-border bg-foreground p-10 text-background shadow-elevated md:p-16">
        <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 rounded-full bg-gradient-warm opacity-40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-10 h-72 w-72 rounded-full bg-rose/40 blur-3xl" />

        <div className="relative max-w-2xl">
          <h2 className="font-display text-4xl font-semibold tracking-tight md:text-6xl text-balance">
            Make your next event{" "}
            <span className="text-gradient-warm">unforgettable.</span>
          </h2>
          <p className="mt-5 text-lg text-background/70">
            Set up your studio in 4 minutes. First event free, no card required.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              className="group rounded-full bg-gradient-warm text-ink hover:opacity-95"
            >
              Start free trial
              <ArrowRight className="ml-1 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Button>
            <Button
              size="lg"
              variant="ghost"
              className="rounded-full text-background hover:bg-background/10"
            >
              Book a 15-min demo
            </Button>
          </div>
        </div>
      </div>

      <footer className="mx-auto mt-12 max-w-6xl">
        <div className="flex flex-col items-start justify-between gap-6 border-t border-border pt-8 md:flex-row md:items-center">
          <Logo />
          <p className="text-sm text-muted-foreground">
            © {new Date().getFullYear()} Pixmagic. Made with ❤ in Bengaluru.
          </p>
          <div className="flex gap-6 text-sm text-muted-foreground">
            <a href="#" className="hover:text-foreground">Privacy</a>
            <a href="#" className="hover:text-foreground">Terms</a>
            <a href="#" className="hover:text-foreground">Contact</a>
          </div>
        </div>
      </footer>
    </section>
  );
}
