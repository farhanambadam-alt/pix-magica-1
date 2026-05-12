// Shared, expressive empty/error/loading states with a consistent Pixmagic feel.
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function StateShell({
  icon,
  title,
  description,
  action,
  className,
  tone = "neutral",
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  tone?: "neutral" | "warm" | "danger";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-secondary/50 text-foreground",
    warm: "bg-saffron-soft/60 text-foreground",
    danger: "bg-destructive/10 text-foreground",
  };
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-3xl border border-dashed border-border/70 bg-card/60 px-6 py-12 text-center animate-fade-up",
        className,
      )}
    >
      <div className={cn("grid h-14 w-14 place-items-center rounded-2xl shadow-soft", tones[tone])}>
        {icon}
      </div>
      <h3 className="mt-4 font-display text-xl tracking-tight text-balance">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm text-muted-foreground text-pretty">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something didn't go through",
  description = "Check your connection and try again.",
  onRetry,
  retryLabel = "Try again",
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <StateShell
      tone="danger"
      icon={
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4" />
          <path d="M12 16h.01" />
        </svg>
      }
      title={title}
      description={description}
      action={
        onRetry && (
          <Button onClick={onRetry} className="rounded-full">
            {retryLabel}
          </Button>
        )
      }
    />
  );
}

export function ShimmerLine({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-full bg-muted",
        "before:absolute before:inset-0 before:-translate-x-full before:animate-[shimmer_2s_linear_infinite] before:bg-gradient-to-r before:from-transparent before:via-foreground/10 before:to-transparent",
        className,
      )}
      style={{ backgroundSize: "200% 100%" }}
    />
  );
}
