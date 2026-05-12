import { useEffect, useState } from "react";
import { Camera, Lock, Check } from "lucide-react";
import { Button } from "@/components/ui/button";

const HINTS = [
  "Center your face in the circle",
  "A little closer…",
  "Lovely — hold still",
];

export function FaceScanCamera({ onCapture }: { onCapture: () => void }) {
  const [hintIndex, setHintIndex] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (capturing) return;
    const t = setInterval(
      () => setHintIndex((i) => (i + 1) % HINTS.length),
      2200,
    );
    return () => clearInterval(t);
  }, [capturing]);

  const capture = () => {
    setCapturing(true);
    setTimeout(() => {
      setDone(true);
      setTimeout(onCapture, 700);
    }, 1600);
  };

  return (
    <div className="flex flex-col items-center">
      {/* Camera viewport */}
      <div className="relative aspect-square w-full max-w-sm overflow-hidden rounded-[2rem] bg-ink shadow-elevated">
        {/* simulated camera feed — soft gradient + grain */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 30% 30%, oklch(0.45 0.05 60), oklch(0.16 0.02 280) 70%)",
          }}
        />
        <div className="absolute inset-0 mix-blend-overlay opacity-40 [background-image:radial-gradient(oklch(1_0_0/0.3)_1px,transparent_1px)] [background-size:3px_3px]" />

        {/* face oval mask */}
        <div className="absolute inset-0 grid place-items-center">
          <div
            className={`relative h-[78%] w-[64%] rounded-[50%] ring-2 ring-saffron/80 transition-all duration-500 ${
              capturing ? "animate-pulse-glow" : ""
            } ${done ? "ring-saffron" : ""}`}
            style={{ boxShadow: "0 0 0 9999px oklch(0 0 0 / 0.55)" }}
          >
            {done && (
              <div className="absolute inset-0 grid place-items-center">
                <div className="grid h-16 w-16 place-items-center rounded-full bg-saffron text-ink animate-scale-in">
                  <Check className="h-8 w-8" strokeWidth={3} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* corner indicators */}
        <div className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-background/20 px-2.5 py-1 text-[11px] font-medium text-background backdrop-blur">
          <Camera className="h-3 w-3" />
          Front camera
        </div>

        {/* hint */}
        <div className="absolute inset-x-0 bottom-4 flex justify-center">
          <div
            key={hintIndex}
            className="animate-fade-in rounded-full bg-background/20 px-4 py-1.5 text-sm font-medium text-background backdrop-blur"
          >
            {capturing ? "Matching your face…" : done ? "Got it!" : HINTS[hintIndex]}
          </div>
        </div>
      </div>

      {/* Privacy note */}
      <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur">
        <Lock className="h-3.5 w-3.5 text-saffron" />
        Faces never leave India · Auto-deleted in 90 days
      </div>

      <Button
        onClick={capture}
        disabled={capturing || done}
        size="lg"
        className="mt-6 h-14 w-full max-w-xs rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:opacity-70"
      >
        {done ? "Matched" : capturing ? "Scanning…" : "Scan my face"}
      </Button>
    </div>
  );
}
