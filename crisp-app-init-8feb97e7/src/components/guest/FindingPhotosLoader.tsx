import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

const STAGES = [
  "Loading on-device AI…",
  "Matching your face…",
  "Crafting your gallery…",
];

export function FindingPhotosLoader({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const totalMs = 2400;
    const start = Date.now();
    const tick = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / totalMs);
      setProgress(p);
      setStage(p < 0.33 ? 0 : p < 0.7 ? 1 : 2);
      if (p >= 1) {
        clearInterval(tick);
        setTimeout(onDone, 250);
      }
    }, 60);
    return () => clearInterval(tick);
  }, [onDone]);

  return (
    <div className="flex flex-col items-center pt-10 text-center">
      <div className="relative h-56 w-56">
        <div className="absolute left-1/2 top-1/2 grid h-20 w-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-gradient-warm shadow-glow animate-pulse-glow">
          <Sparkles className="h-9 w-9 text-ink" />
        </div>
      </div>

      <h2 className="mt-10 font-display text-3xl font-semibold tracking-tight">
        Finding your photos
      </h2>
      <p
        key={stage}
        className="mt-2 animate-fade-in text-sm text-muted-foreground"
      >
        {STAGES[stage]}
      </p>

      <div className="mt-6 h-1.5 w-64 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-gradient-warm transition-[width] duration-150"
          style={{ width: `${progress * 100}%` }}
        />
      </div>
    </div>
  );
}
