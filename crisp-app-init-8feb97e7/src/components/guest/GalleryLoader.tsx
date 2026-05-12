import { BrandedShell } from "@/components/guest/BrandedShell";

/**
 * Branded loading skeleton used while guest data resolves.
 * Renders the same shell + soft background as the loaded screen, so
 * navigation feels continuous instead of flashing a blank white frame.
 */
export function GalleryLoader({
  eventId,
  rows = 4,
}: {
  eventId: string;
  rows?: number;
}) {
  const placeholders = Array.from({ length: rows * 2 });
  return (
    <BrandedShell eventId={eventId} hideHelp>
      <div className="pt-2 animate-fade-in">
        {/* Header skeleton */}
        <div className="flex items-center gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-soft">
          <div className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-24 animate-pulse rounded-full bg-muted" />
            <div className="h-4 w-40 animate-pulse rounded-full bg-muted" />
            <div className="h-3 w-20 animate-pulse rounded-full bg-muted/70" />
          </div>
        </div>

        {/* Grid skeleton */}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-hidden>
          {placeholders.map((_, i) => (
            <div
              key={i}
              className="aspect-[3/4] w-full animate-pulse rounded-2xl bg-muted/80"
              style={{ animationDelay: `${(i % 6) * 80}ms` }}
            />
          ))}
        </div>
      </div>
    </BrandedShell>
  );
}
