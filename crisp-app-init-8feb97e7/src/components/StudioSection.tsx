import { Check, BarChart3, Upload, MessageCircle, Shield } from "lucide-react";

const features = [
  { icon: Upload, title: "Bulk upload", desc: "RAW, JPG, HEIC. Up to 100k photos per event." },
  { icon: MessageCircle, title: "WhatsApp delivery", desc: "Branded messages from your studio number." },
  { icon: BarChart3, title: "Live analytics", desc: "See who downloaded, when, and what." },
  { icon: Shield, title: "Private by default", desc: "Faces never leave India. Auto-deleted in 90 days." },
];

const bullets = [
  "Your branding on every guest screen",
  "Unlimited events on annual plans",
  "Manual review for VIP photos",
  "Guest favourites delivered as albums",
];

export function StudioSection() {
  return (
    <section id="studios" className="relative py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <div className="grid items-center gap-14 lg:grid-cols-2">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-saffron">
              Built for studios
            </p>
            <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl text-balance">
              You shoot the moments. We deliver the wow.
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Pixmagic plugs into how Indian studios already work. No new
              workflow, no clunky software — just delighted couples and 5-star
              reviews on autopilot.
            </p>
            <ul className="mt-8 space-y-3">
              {bullets.map((b) => (
                <li key={b} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-saffron text-ink">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="text-foreground/90">{b}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="relative">
            <div className="absolute -inset-8 rounded-[3rem] bg-gradient-warm opacity-15 blur-3xl" />
            <div className="relative rounded-3xl border border-border bg-card p-2 shadow-elevated">
              {/* mock dashboard */}
              <div className="rounded-2xl bg-secondary/60 p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">Event</p>
                    <p className="font-display text-lg font-semibold">
                      Aarav × Meera · Udaipur
                    </p>
                  </div>
                  <span className="rounded-full bg-saffron/20 px-3 py-1 text-xs font-medium text-saffron">
                    Live
                  </span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-3">
                  {[
                    { l: "Photos", v: "12,480" },
                    { l: "Guests matched", v: "612" },
                    { l: "Downloads", v: "8.2k" },
                  ].map((s) => (
                    <div key={s.l} className="rounded-xl bg-card p-3">
                      <p className="text-[11px] text-muted-foreground">{s.l}</p>
                      <p className="mt-1 font-display text-xl font-semibold">
                        {s.v}
                      </p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  {features.map((f) => (
                    <div
                      key={f.title}
                      className="flex items-start gap-3 rounded-xl bg-card p-3"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-saffron-soft text-saffron">
                        <f.icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-medium">{f.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {f.desc}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
