import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";

const tiers = [
  {
    name: "Starter",
    price: "₹2,499",
    unit: "/ event",
    desc: "For freelance photographers and small studios.",
    features: [
      "Up to 5,000 photos",
      "Up to 200 guests",
      "WhatsApp delivery",
      "7-day gallery access",
    ],
    cta: "Start free",
  },
  {
    name: "Studio",
    price: "₹6,999",
    unit: "/ event",
    desc: "For full-time studios running multiple events a month.",
    features: [
      "Up to 30,000 photos",
      "Unlimited guests",
      "Custom branding",
      "30-day gallery access",
      "Priority support",
    ],
    cta: "Try Studio",
    featured: true,
  },
  {
    name: "Atelier",
    price: "Custom",
    unit: "annual",
    desc: "For multi-city studios and destination wedding teams.",
    features: [
      "Unlimited events",
      "Dedicated success manager",
      "API & CRM integrations",
      "On-site assistance",
    ],
    cta: "Talk to sales",
  },
];

export function Pricing() {
  return (
    <section id="pricing" className="relative py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-saffron">
            Pricing
          </p>
          <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl text-balance">
            Honest pricing. No per-guest math.
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">
            Pay per event, not per face. GST inclusive. First event is on us.
          </p>
        </div>

        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {tiers.map((t) => (
            <div
              key={t.name}
              className={`relative flex flex-col rounded-3xl border p-7 transition-all duration-300 hover:-translate-y-1 ${
                t.featured
                  ? "border-saffron bg-card shadow-elevated"
                  : "border-border bg-card shadow-soft"
              }`}
            >
              {t.featured && (
                <span className="absolute -top-3 left-7 rounded-full bg-gradient-warm px-3 py-1 text-xs font-semibold text-ink">
                  Most loved
                </span>
              )}
              <p className="font-display text-xl font-semibold">{t.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t.desc}</p>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="font-display text-4xl font-semibold tracking-tight">
                  {t.price}
                </span>
                <span className="text-sm text-muted-foreground">{t.unit}</span>
              </div>
              <ul className="mt-6 space-y-3 text-sm">
                {t.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-saffron" strokeWidth={2.5} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Button
                className={`mt-8 rounded-full ${
                  t.featured
                    ? "bg-gradient-warm text-ink hover:opacity-95"
                    : "bg-foreground text-background hover:bg-foreground/90"
                }`}
              >
                {t.cta}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
