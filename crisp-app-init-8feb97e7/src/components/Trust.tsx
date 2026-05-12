import { Lock, MapPin, Trash2, Award } from "lucide-react";

const items = [
  { icon: Lock, t: "Bank-grade encryption", d: "AES-256 at rest, TLS 1.3 in transit." },
  { icon: MapPin, t: "Hosted in India", d: "Mumbai & Bengaluru. Compliant with DPDP Act." },
  { icon: Trash2, t: "You own the data", d: "One-tap delete. Auto-purge after the event." },
  { icon: Award, t: "Studio-first pricing", d: "No surprise fees. Cancel any time." },
];

const studios = ["Studio Aurum", "Frame & Co.", "Sapphire Films", "Knot Stories", "Marigold Co.", "Sunlit Lens"];

export function Trust() {
  return (
    <section className="relative py-24 md:py-28">
      <div className="mx-auto max-w-6xl px-5">
        <div className="rounded-3xl border border-border bg-card p-8 shadow-soft md:p-12">
          <div className="grid gap-10 md:grid-cols-[1fr_1.2fr] md:items-center">
            <div>
              <h3 className="font-display text-3xl font-semibold tracking-tight md:text-4xl text-balance">
                Trusted with the most precious days.
              </h3>
              <p className="mt-3 text-muted-foreground">
                Faces and photos are sacred. We treat them that way — every
                pixel, every policy.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              {items.map((i) => (
                <div key={i.t} className="rounded-2xl bg-secondary/60 p-4">
                  <i.icon className="h-5 w-5 text-saffron" />
                  <p className="mt-3 text-sm font-semibold">{i.t}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{i.d}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-14">
          <p className="text-center text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Loved by studios across India
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
            {studios.map((s) => (
              <span
                key={s}
                className="font-display text-lg italic text-muted-foreground/70"
              >
                {s}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
