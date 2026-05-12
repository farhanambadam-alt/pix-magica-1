import heroImg from "@/assets/hero-wedding.jpg";
import guest1 from "@/assets/guest-1.jpg";
import guest2 from "@/assets/guest-2.jpg";
import guest3 from "@/assets/guest-3.jpg";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ArrowRight, Sparkles } from "lucide-react";

export function Hero() {
  return (
    <section className="relative overflow-hidden pt-32 pb-24 md:pt-40 md:pb-32">
      {/* ambient glow */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-radial opacity-80" />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[40rem] w-[40rem] -translate-x-1/2 rounded-full bg-saffron/20 blur-3xl" />

      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-[1.1fr_1fr]">
        <div className="animate-fade-up">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-saffron" />
            AI photo delivery for Indian studios
          </span>

          <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.05] tracking-tight text-balance md:text-7xl">
            Their photos.{" "}
            <span className="text-gradient-warm">Magically</span> in their
            hands.
          </h1>

          <p className="mt-6 max-w-xl text-lg text-muted-foreground text-pretty">
            Pixmagic uses face recognition to deliver every guest only their own
            photos — instantly, beautifully, and without a single login. Built
            for the studios behind India's most unforgettable events.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              className="group rounded-full bg-gradient-warm text-ink shadow-glow hover:opacity-95"
            >
              Start free trial
              <ArrowRight className="ml-1 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="rounded-full border-border bg-card/60 backdrop-blur"
            >
              <Link to="/e/$eventId" params={{ eventId: "aarav-meera" }}>
                Try the guest demo
              </Link>
            </Button>
          </div>

          <div className="mt-10 flex items-center gap-4">
            <div className="flex -space-x-2">
              {[guest1, guest2, guest3].map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  className="h-9 w-9 rounded-full border-2 border-background object-cover"
                />
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">320+ studios</span>{" "}
              · 4.9★ from photographers across India
            </p>
          </div>
        </div>

        {/* Phone mockup */}
        <div className="relative mx-auto w-full max-w-sm">
          <div className="absolute -inset-8 rounded-[3rem] bg-gradient-warm opacity-25 blur-3xl" />
          <div className="relative animate-float">
            <div className="rounded-[2.5rem] border border-border/80 bg-card p-3 shadow-elevated">
              <div className="overflow-hidden rounded-[2rem]">
                <div className="relative">
                  <img
                    src={heroImg}
                    alt="Guest's matched photo from a wedding"
                    width={1080}
                    height={1920}
                    className="aspect-[9/16] w-full object-cover"
                  />
                  <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4">
                    <div className="rounded-full bg-background/80 px-3 py-1 text-[11px] font-medium backdrop-blur">
                      Priya's gallery
                    </div>
                    <div className="rounded-full bg-saffron px-2.5 py-1 text-[11px] font-semibold text-ink">
                      247 photos
                    </div>
                  </div>
                  <div className="absolute inset-x-0 bottom-0 p-4">
                    <div className="glass rounded-2xl border border-white/30 p-3 text-foreground shadow-soft">
                      <div className="flex items-center gap-3">
                        <div className="relative">
                          <div className="h-10 w-10 rounded-full bg-gradient-warm" />
                          <Sparkles className="absolute -right-1 -top-1 h-4 w-4 text-saffron" />
                        </div>
                        <div className="flex-1">
                          <p className="text-xs font-medium">Face matched · 0.4s</p>
                          <p className="text-[11px] text-muted-foreground">
                            Tap any photo to download in HD
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* floating chips */}
            <div className="absolute -left-6 top-16 hidden animate-fade-up rounded-2xl border border-border bg-card px-3 py-2 text-xs font-medium shadow-elevated md:block">
              ✨ Scanned in 1 tap
            </div>
            <div className="absolute -right-4 bottom-24 hidden animate-fade-up rounded-2xl border border-border bg-card px-3 py-2 text-xs font-medium shadow-elevated md:block">
              📲 Delivered via WhatsApp
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
