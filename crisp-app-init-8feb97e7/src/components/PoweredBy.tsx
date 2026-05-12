// "Powered by Pixmagic" footer — appears in guest flow.
import { Sparkles } from "lucide-react";

export function PoweredBy({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center pb-6 pt-10 ${className}`}>
      <a
        href="/"
        target="_blank"
        rel="noreferrer"
        className="group inline-flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 py-1.5 text-[11px] font-medium text-muted-foreground backdrop-blur transition-colors hover:text-foreground"
      >
        <Sparkles className="h-3 w-3 text-saffron transition-transform group-hover:rotate-12" />
        Powered by{" "}
        <span className="font-display font-semibold text-foreground">Pixmagic</span>
      </a>
    </div>
  );
}
