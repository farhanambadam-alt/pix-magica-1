import { Camera, ScanFace, Heart } from "lucide-react";

const steps = [
  {
    icon: Camera,
    title: "Studio uploads",
    desc: "Drag-and-drop the full event gallery. We index thousands of photos in minutes — RAW, JPG, anything.",
    chip: "For studios",
  },
  {
    icon: ScanFace,
    title: "Guest scans once",
    desc: "A single QR code on every table. Guests take one selfie — no app, no signup, no password. Done.",
    chip: "For guests",
  },
  {
    icon: Heart,
    title: "Magic happens",
    desc: "Each guest sees only photos with their face — beautifully sorted, ready to download or share on WhatsApp.",
    chip: "For everyone",
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="relative py-24 md:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-saffron">
            How it works
          </p>
          <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl">
            From shutter to smile in under a minute.
          </h2>
          <p className="mt-4 text-lg text-muted-foreground">
            No more "send me the photos." No more 8GB Google Drive folders. Just
            the right photos, to the right people, instantly.
          </p>
        </div>

        <div className="mt-16 grid gap-6 md:grid-cols-3">
          {steps.map((s, i) => (
            <div
              key={s.title}
              className="group relative overflow-hidden rounded-3xl border border-border bg-card p-7 shadow-soft transition-all duration-500 hover:-translate-y-1 hover:shadow-elevated"
              style={{ animationDelay: `${i * 80}ms` }}
            >
              <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-gradient-warm opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-30" />
              <div className="relative">
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-saffron-soft text-saffron">
                    <s.icon className="h-5 w-5" strokeWidth={2.2} />
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">
                    {s.chip}
                  </span>
                </div>
                <div className="mt-6 font-display text-2xl font-semibold">
                  <span className="text-muted-foreground">0{i + 1}.</span>{" "}
                  {s.title}
                </div>
                <p className="mt-3 text-muted-foreground">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
